import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

const valid = {
  NODE_ENV: 'test',
  FRONTEND_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://postgres.abc:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres',
  SUPABASE_S3_ENDPOINT: 'https://abc.storage.supabase.co/storage/v1/s3',
  SUPABASE_S3_REGION: 'ap-south-1',
  SUPABASE_S3_ACCESS_KEY_ID: 'key-id',
  SUPABASE_S3_SECRET_ACCESS_KEY: 'very-secret-value',
  STORAGE_BUCKET: 'docstore-private',
  APP_ENVIRONMENT: 'development',
  ADMIN_PASSWORD_HASH: 'scrypt$16384$8$1$c2FsdHNhbHQ$aGFzaGhhc2g',
  SESSION_SECRET: 'a-long-random-secret-of-at-least-32-characters',
};

describe('loadEnv', () => {
  it('accepts a complete environment and applies defaults', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.TRUST_PROXY).toBe('');
    expect(env.MAX_UPLOAD_BYTES).toBe(50 * 1024 * 1024);
    expect(env.ADMIN_IP_HOPS).toBe(2);
    expect(env.PUBLIC_IP_HOPS).toBe(1);
  });

  it('rejects a weak session secret and a password that is not a hash', () => {
    expect(() => loadEnv({ ...valid, SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
    expect(() => loadEnv({ ...valid, ADMIN_PASSWORD_HASH: 'hunter2' })).toThrow(
      /ADMIN_PASSWORD_HASH/,
    );
    expect(() => loadEnv({ ...valid, APP_ENVIRONMENT: 'staging' })).toThrow(/APP_ENVIRONMENT/);
  });

  it('names every missing variable', () => {
    expect(() => loadEnv({})).toThrow(/NODE_ENV[\s\S]*DATABASE_URL[\s\S]*STORAGE_BUCKET/);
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

  it('refuses an upload limit above 50 MB', () => {
    expect(() => loadEnv({ ...valid, MAX_UPLOAD_BYTES: '52428801' })).toThrow(/MAX_UPLOAD_BYTES/);
  });

  it('refuses a non-https storage endpoint', () => {
    expect(() => loadEnv({ ...valid, SUPABASE_S3_ENDPOINT: 'http://x.example.com/s3' })).toThrow(
      /SUPABASE_S3_ENDPOINT/,
    );
  });
});
