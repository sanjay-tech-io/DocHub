/**
 * Guard for tests that need a real Postgres with several connections (row locks, parallel
 * bookings). They run on TEST_DATABASE_URL, a separate database that holds nothing worth keeping,
 * and are refused if it is the same database as DATABASE_URL or DIRECT_URL.
 */

/** Supabase project reference from a pooler or direct URL, or the host for any other server. */
function identity(connectionString: string): { server: string; database: string } {
  const url = new URL(connectionString);
  const user = decodeURIComponent(url.username);
  const fromUser = /^postgres\.([a-z0-9]+)$/.exec(user)?.[1];
  const fromHost = /^db\.([a-z0-9]+)\.supabase\.co$/.exec(url.hostname)?.[1];
  const server = fromUser ?? fromHost ?? `${url.hostname}:${url.port || '5432'}`;
  return { server, database: url.pathname.replace(/^\//, '') || 'postgres' };
}

export function sameDatabase(a: string, b: string): boolean {
  const x = identity(a);
  const y = identity(b);
  return x.server === y.server && x.database === y.database;
}

/** Throws unless the URL is safe to run destructive tests on. */
export function assertSafeTestDatabase(
  testUrl: string,
  protectedUrls: (string | undefined)[],
): void {
  for (const other of protectedUrls) {
    if (other && sameDatabase(testUrl, other)) {
      throw new Error(
        'TEST_DATABASE_URL points at the same database as DATABASE_URL or DIRECT_URL. ' +
          'Refusing to run: these tests empty tables. Use a separate Supabase project.',
      );
    }
  }
}
