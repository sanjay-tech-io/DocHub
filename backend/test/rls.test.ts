/** Checks the row level security migration in PGlite, with Supabase's API roles faked. */
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8');

const tables = [
  'documents',
  'document_files',
  'orders',
  'payments',
  'webhook_events',
  'download_grants',
  'audit_log',
  'admin_sessions',
  'uploads',
  'session_slots',
  'video_rooms',
  'seller_alerts',
];
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  // Supabase creates these roles and grants them access to new tables in "public".
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  `);
  await db.exec(await read('20261216000000_init'));
  await db.exec(await read('20261217000000_enable_rls'));
  await db.exec(await read('20261218000000_documents_phase2'));
  await db.exec(await read('20261219000000_sessions'));
});
afterAll(async () => {
  await db.close();
});

describe('row level security', () => {
  it('is enabled on every table', async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT relname, relrowsecurity FROM pg_class
       WHERE relname = ANY($1) AND relkind = 'r'`,
      [tables],
    );
    expect(result.rows).toHaveLength(tables.length);
    for (const row of result.rows) expect(row.relrowsecurity, row.relname).toBe(true);
  });

  it('has no policies, so only a role that bypasses RLS can read', async () => {
    const result = await db.query(`SELECT 1 FROM pg_policies WHERE schemaname = 'public'`);
    expect(result.rows).toHaveLength(0);
  });

  it.each(['anon', 'authenticated'])('leaves %s with no table privileges', async (role) => {
    for (const table of tables) {
      const result = await db.query<{ ok: boolean }>(
        `SELECT has_table_privilege($1, $2, 'SELECT, INSERT, UPDATE, DELETE') AS ok`,
        [role, table],
      );
      expect(result.rows[0]?.ok, `${role} on ${table}`).toBe(false);
    }
  });
});
