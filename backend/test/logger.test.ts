import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/lib/logger.js';
import { scrub } from '../src/lib/scrub.js';

describe('logging', () => {
  it('redacts secrets and emails in structured fields', () => {
    let output = '';
    const destination = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        output += chunk.toString();
        callback();
      },
    });
    const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'test' }, destination);
    logger.info({ email: 'buyer@example.com', order: { token: 'tok-123' } }, 'test');
    expect(output).not.toContain('buyer@example.com');
    expect(output).not.toContain('tok-123');
    expect(output).toContain('[redacted]');
  });

  it('scrubs credentials and emails from text', () => {
    expect(scrub('postgresql://app:pa55@host/db failed for john.doe@mail.co.in')).toBe(
      'postgresql://[redacted]@host/db failed for j***@mail.co.in',
    );
  });
});

describe('logger transport', () => {
  const capture = () => {
    const lines: string[] = [];
    const destination = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    return { lines, destination };
  };
  const streamOf = (logger: object) =>
    (logger as Record<symbol, object>)[pino.symbols.streamSym]?.constructor.name;
  const missing = () => {
    throw new Error("Cannot find module 'pino-pretty'");
  };

  it.each([
    { NODE_ENV: 'production', APP_ENVIRONMENT: 'production' },
    { NODE_ENV: 'production', APP_ENVIRONMENT: 'development' },
    { NODE_ENV: 'development', APP_ENVIRONMENT: 'production' },
  ] as const)('never looks for pino-pretty in production: %o', (env) => {
    const resolvePretty = vi.fn(() => 'pino-pretty');
    const logger = createLogger({ LOG_LEVEL: 'info', ...env }, undefined, resolvePretty);
    expect(resolvePretty).not.toHaveBeenCalled();
    expect(streamOf(logger)).toBe('SonicBoom'); // plain stdout, no worker thread

    const { lines, destination } = capture();
    createLogger({ LOG_LEVEL: 'info', ...env }, destination).info('hello');
    expect(JSON.parse(lines.join(''))).toMatchObject({ level: 30, msg: 'hello' });
  });

  it('falls back to JSON in development when pino-pretty is missing', () => {
    const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'development' }, undefined, missing);
    expect(streamOf(logger)).toBe('SonicBoom');
  });

  it('pretty prints in development when pino-pretty is installed', () => {
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'development' });
    expect(streamOf(logger)).toBe('ThreadStream');
  });

  it('redacts storage keys, database URLs and set-cookie', () => {
    const { lines, destination } = capture();
    createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'production' }, destination).info({
      DATABASE_URL: 'value-1',
      config: { secretAccessKey: 'value-2', apiKey: 'value-3' },
      headers: { 'set-cookie': 'value-4' },
    });
    expect(lines.join('')).not.toMatch(/value-\d/);
  });
});
