import { describe, expect, it } from 'vitest';
import { isLoopbackHost, pgConnectionConfig } from '../src/lib/db.js';

const url = 'postgresql://u:pw@host.pooler.supabase.com:5432/postgres';

describe('pgConnectionConfig', () => {
  it('always verifies the server certificate', () => {
    expect(pgConnectionConfig(url).ssl).toMatchObject({ rejectUnauthorized: true });
  });

  it('drops sslmode so the URL cannot weaken verification', () => {
    const config = pgConnectionConfig(`${url}?sslmode=disable&sslaccept=accept_invalid_certs`);
    expect(config.connectionString).not.toMatch(/ssl/);
    expect(config.ssl).toMatchObject({ rejectUnauthorized: true });
  });

  describe('plain connections to this machine', () => {
    const local = 'postgresql://u:pw@localhost:5432/test';

    it('stay verified unless a test asks otherwise', () => {
      expect(pgConnectionConfig(local).ssl).toMatchObject({ rejectUnauthorized: true });
    });

    it('can skip TLS for a loopback host, on request', () => {
      for (const host of ['localhost', '127.0.0.1', '[::1]']) {
        const config = pgConnectionConfig(`postgresql://u:pw@${host}:5432/t`, undefined, {
          allowPlaintextLoopback: true,
        });
        expect(config.ssl, host).toBe(false);
      }
    });

    it('never skips TLS for any other host, whatever is asked', () => {
      for (const host of [
        'host.pooler.supabase.com',
        'db.abc.supabase.co',
        '192.168.1.5',
        '10.0.0.2',
        'localhost.evil.example',
        'example.com',
      ]) {
        const config = pgConnectionConfig(`postgresql://u:pw@${host}:5432/t`, undefined, {
          allowPlaintextLoopback: true,
        });
        expect(config.ssl, host).toMatchObject({ rejectUnauthorized: true });
      }
    });

    it('recognises only the loopback names', () => {
      expect(isLoopbackHost('postgres://u:p@localhost/x')).toBe(true);
      expect(isLoopbackHost('postgres://u:p@localhost.evil.example/x')).toBe(false);
      expect(isLoopbackHost('not a url')).toBe(false);
    });
  });
});
