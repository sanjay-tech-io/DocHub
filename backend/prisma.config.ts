import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const envFile = resolve(repoRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

/**
 * Prisma's migration engine does not read the same TLS parameters as the app. Ask it to
 * verify the server certificate (`sslaccept=strict`) and give it the CA file if one is set.
 */
function migrationUrl(raw: string): string {
  const url = new URL(raw);
  for (const key of ['sslmode', 'sslaccept', 'sslcert', 'sslrootcert'])
    url.searchParams.delete(key);
  // A throw-away database on this machine (tests) has no TLS. Every other host is verified.
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    url.searchParams.set('sslmode', 'disable');
    return url.toString();
  }
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslaccept', 'strict');
  if (process.env.DATABASE_CA_PATH) {
    url.searchParams.set('sslcert', resolve(repoRoot, process.env.DATABASE_CA_PATH));
  }
  return url.toString();
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Migrations use DIRECT_URL (Supabase session pooler, port 5432). `prisma generate`
  // needs no database at all, so the URL is left out when it is not set.
  ...(process.env.DIRECT_URL ? { datasource: { url: migrationUrl(process.env.DIRECT_URL) } } : {}),
});
