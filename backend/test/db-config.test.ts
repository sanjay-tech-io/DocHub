import { describe, expect, it } from 'vitest';
import { pgConnectionConfig } from '../src/lib/db.js';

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
});
