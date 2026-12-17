import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabase, sameDatabase } from './helpers/test-database.js';

const pooler = (ref: string, db = 'postgres') =>
  `postgresql://postgres.${ref}:pw@aws-0-ap-south-1.pooler.supabase.com:5432/${db}`;

describe('test database guard', () => {
  it('sees the pooler and the direct URL of one project as the same database', () => {
    expect(sameDatabase(pooler('abc123'), pooler('abc123'))).toBe(true);
    expect(
      sameDatabase(
        pooler('abc123'),
        'postgresql://postgres:pw@db.abc123.supabase.co:5432/postgres',
      ),
    ).toBe(true);
  });

  it('tells two projects apart', () => {
    expect(sameDatabase(pooler('abc123'), pooler('xyz789'))).toBe(false);
  });

  it('tells two databases on one plain server apart', () => {
    expect(
      sameDatabase('postgres://u:p@localhost:5432/app', 'postgres://u:p@localhost:5432/test'),
    ).toBe(false);
    expect(sameDatabase('postgres://u:p@localhost:5432/app', 'postgres://x:y@localhost/app')).toBe(
      true,
    );
  });

  it('refuses a test database that matches DATABASE_URL or DIRECT_URL', () => {
    expect(() => {
      assertSafeTestDatabase(pooler('abc123'), [pooler('xyz789'), pooler('abc123')]);
    }).toThrow(/same database/);
    expect(() => {
      assertSafeTestDatabase(pooler('abc123'), [undefined, pooler('xyz789')]);
    }).not.toThrow();
  });
});
