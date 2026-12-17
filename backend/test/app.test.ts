import { Writable } from 'node:stream';
import { errorResponseSchema } from '@docstore/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../src/app.js';
import type { Database } from '../src/lib/db.js';
import { AppError } from '../src/lib/errors.js';
import { createLogger } from '../src/lib/logger.js';

const env = { FRONTEND_ORIGIN: 'http://localhost:5173', TRUST_PROXY: '' };
const apps: { close(): Promise<void> }[] = [];

async function setup(overrides: Partial<Database> = {}, trustProxy = env.TRUST_PROXY) {
  let logs = '';
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logs += chunk.toString();
      callback();
    },
  });
  const ping = vi.fn(() => Promise.resolve());
  const close = vi.fn(() => Promise.resolve());
  const db = { ping, close, ...overrides } as Database;
  const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'test' }, destination);
  const app = await buildApp({
    env: { ...env, TRUST_PROXY: trustProxy },
    db,
    logger,
    readinessTimeoutMs: 50,
  });
  apps.push(app);
  return { app, ping, close, logs: () => logs };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('health endpoints', () => {
  it('GET /health answers without touching the database', async () => {
    const { app, ping } = await setup();
    const response = await app.inject('/health');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(ping).not.toHaveBeenCalled();
  });

  it('GET /ready is 200 when the database answers', async () => {
    const { app } = await setup();
    const response = await app.inject('/ready');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready', checks: { database: 'ok' } });
  });

  it.each([
    ['fails', () => Promise.reject(new Error('refused: postgres://u:hunter2@db/x'))],
    ['hangs', () => new Promise<void>(() => undefined)],
  ])('GET /ready is 503 when the database %s', async (_name, ping) => {
    const { app, logs } = await setup({ ping });
    const response = await app.inject('/ready');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable', checks: { database: 'failed' } });
    expect(response.body).not.toContain('hunter2');
    expect(logs()).toContain('readiness check failed');
    expect(logs()).not.toContain('hunter2');
  });
});

describe('errors', () => {
  it('uses the standard shape for unknown routes', async () => {
    const { app } = await setup();
    const response = await app.inject('/nope');
    expect(response.statusCode).toBe(404);
    const { error } = errorResponseSchema.parse(response.json());
    expect(error.code).toBe('NOT_FOUND');
    expect(error.requestId).toBe(response.headers['x-request-id']);
  });

  it('hides details of unexpected errors and logs them', async () => {
    const { app, logs } = await setup();
    app.get('/boom', () => {
      throw new Error('secret internals for buyer@example.com');
    });
    const response = await app.inject('/boom');
    expect(response.statusCode).toBe(500);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('INTERNAL_ERROR');
    expect(response.body).not.toContain('internals');
    expect(response.body).not.toContain('at ');
    expect(logs()).toContain('b***@example.com');
    expect(logs()).not.toContain('buyer@example.com');
  });

  it('returns expected errors and validation errors', async () => {
    const { app } = await setup();
    app.get('/conflict', () => {
      throw new AppError(409, 'CONFLICT', 'Already done.');
    });
    app.get('/invalid', () => z.object({ id: z.uuid() }).parse({ id: 'x' }));

    const conflict = await app.inject('/conflict');
    expect(conflict.statusCode).toBe(409);
    expect(errorResponseSchema.parse(conflict.json()).error.message).toBe('Already done.');

    const invalid = await app.inject('/invalid');
    expect(invalid.statusCode).toBe(400);
    expect(errorResponseSchema.parse(invalid.json()).error.details?.[0]?.path).toBe('id');
  });

  it('handles a malformed JSON body as a client error', async () => {
    const { app } = await setup();
    app.post('/echo', (request) => request.body);
    const response = await app.inject({
      method: 'POST',
      url: '/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{broken',
    });
    expect(response.statusCode).toBe(400);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('BAD_REQUEST');
  });
});

describe('security', () => {
  it('sets security headers', async () => {
    const { app } = await setup();
    const { headers } = await app.inject('/health');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['content-security-policy']).toBeDefined();
    expect(headers['strict-transport-security']).toBeDefined();
  });

  it('allows only the configured frontend origin', async () => {
    const { app } = await setup();
    const response = await app.inject({
      url: '/health',
      headers: { origin: 'https://evil.example' },
    });
    expect(response.headers['access-control-allow-origin']).toBe(env.FRONTEND_ORIGIN);
  });

  it('ignores a request id sent by the client', async () => {
    const { app } = await setup();
    const response = await app.inject({ url: '/health', headers: { 'request-id': 'mine' } });
    expect(response.headers['x-request-id']).not.toBe('mine');
  });

  it('rate limits public endpoints but not /health', async () => {
    const { app } = await setup();
    for (let i = 0; i < 100; i += 1) await app.inject('/ready');
    const limited = await app.inject('/ready');
    expect(limited.statusCode).toBe(429);
    expect(errorResponseSchema.parse(limited.json()).error.code).toBe('RATE_LIMITED');
    expect((await app.inject('/health')).statusCode).toBe(200);
  });

  it.each([
    ['', '127.0.0.1'],
    ['loopback', '203.0.113.7'],
  ])('with TRUST_PROXY="%s" sees the client as %s', async (trustProxy, expected) => {
    const { app } = await setup({}, trustProxy);
    app.get('/ip', (request) => ({ ip: request.ip }));
    const response = await app.inject({
      url: '/ip',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    expect(response.json()).toEqual({ ip: expected });
  });

  it('does not log query strings', async () => {
    const { app, logs } = await setup();
    await app.inject('/health?token=abc123secret');
    expect(logs()).toContain('/health');
    expect(logs()).not.toContain('abc123secret');
  });
});

describe('shutdown', () => {
  it('closes the database when the app closes', async () => {
    const { app, close } = await setup();
    await app.ready();
    await app.close();
    expect(close).toHaveBeenCalledOnce();
  });
});
