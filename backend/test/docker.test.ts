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

describe('Deployment files', () => {
  const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

  it('runs the image as a non-root user with a health check', () => {
    expect(dockerfile).toMatch(/^USER node$/m);
    expect(dockerfile).toMatch(/^HEALTHCHECK /m);
  });

  it('keeps every secret out of render.yaml', () => {
    const blueprint = read('render.yaml').replaceAll('\r\n', '\n');
    for (const key of [
      'DATABASE_URL',
      'DIRECT_URL',
      'SUPABASE_S3_ACCESS_KEY_ID',
      'SUPABASE_S3_SECRET_ACCESS_KEY',
      'ADMIN_PASSWORD_HASH',
      'SESSION_SECRET',
      'ORDER_TOKEN_SECRET',
      'DAILY_API_KEY',
    ]) {
      expect(blueprint).toMatch(new RegExp(`- key: ${key}( #[^\\n]*)?\\n +sync: false`));
    }
    expect(blueprint).toMatch(/- key: DEV_PAYMENT_STUB\n +value: ['"]false['"]/);
  });

  // Vercel installs only the frontend workspace, but npm would still run the root postinstall,
  // which needs the backend's prisma and fails there.
  it('installs on Vercel without running the backend postinstall', () => {
    const config = JSON.parse(read('frontend/vercel.json')) as { installCommand: string };
    expect(config.installCommand).toBe('npm install --ignore-scripts');
  });

  it('forwards only /api from Vercel: the hash router needs no path fallback', () => {
    const config = JSON.parse(read('frontend/vercel.json')) as { rewrites: { source: string }[] };
    expect(config.rewrites.map((rewrite) => rewrite.source)).toEqual(['/api/:path*']);
  });
});
