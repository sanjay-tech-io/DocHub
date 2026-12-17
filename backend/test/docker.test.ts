import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../', import.meta.url);
const dockerfile = readFileSync(new URL('backend/Dockerfile', root), 'utf8');

describe('Docker image', () => {
  it('ships the database CA certificate and points DATABASE_CA_PATH at it', () => {
    expect(dockerfile).toMatch(/COPY backend\/certs backend\/certs/);
    expect(dockerfile).toMatch(/ENV DATABASE_CA_PATH=backend\/certs\/supabase-ca\.crt/);
    expect(existsSync(new URL('backend/certs/supabase-ca.crt', root))).toBe(true);
  });

  it('does not exclude the certificate from the build context', () => {
    const ignore = readFileSync(new URL('.dockerignore', root), 'utf8');
    expect(ignore).not.toMatch(/certs|\.crt/);
  });
});
