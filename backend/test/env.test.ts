import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

const valid = {
  NODE_ENV: 'test',
  FRONTEND_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://user:pw@ep-test-pooler.example.neon.tech/neondb',
  R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  R2_ACCESS_KEY_ID: 'key-id',
  R2_SECRET_ACCESS_KEY: 'very-secret-value',
  R2_BUCKET: 'docstore-private',
};

describe('loadEnv', () => {
  it('accepts a complete environment and applies defaults', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.TRUST_PROXY).toBe('');
  });

  it('names every missing variable', () => {
    expect(() => loadEnv({})).toThrow(/NODE_ENV[\s\S]*DATABASE_URL[\s\S]*R2_BUCKET/);
  });

  it('never includes values in the error', () => {
    const bad = { ...valid, DATABASE_URL: 'mysql://user:hunter2@host/db', PORT: 'abc' };
    let message = '';
    try {
      loadEnv(bad);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('hunter2');
    expect(message).not.toContain('very-secret-value');
  });

  it.each(['http://localhost:5173/', 'https://shop.example.com/app', '*'])(
    'rejects FRONTEND_ORIGIN %s',
    (value) => {
      expect(() => loadEnv({ ...valid, FRONTEND_ORIGIN: value })).toThrow(/FRONTEND_ORIGIN/);
    },
  );
});
