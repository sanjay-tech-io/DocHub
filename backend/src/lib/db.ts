import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';

export interface Database {
  /** The Prisma client. Only repositories use it. */
  readonly prisma: PrismaClient;
  /** Resolves if the database answers a trivial query. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/** True only for a server on this same machine, whose traffic never leaves it. */
export function isLoopbackHost(connectionString: string): boolean {
  if (!URL.canParse(connectionString)) return false;
  const host = new URL(connectionString).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export interface PgConnectionOptions {
  /**
   * For a throw-away test database on this machine only: skip TLS, which a local server rarely
   * offers. Ignored for every other host, where certificate verification stays mandatory. The
   * application itself never sets it.
   */
  allowPlaintextLoopback?: boolean;
}

/**
 * Connection settings with TLS verification always on, except as PgConnectionOptions allows. node-postgres lets the URL's
 * sslmode override an explicit `ssl` option, so those parameters are removed here and
 * the certificate check is set explicitly.
 */
export function pgConnectionConfig(
  connectionString: string,
  caPath?: string,
  options: PgConnectionOptions = {},
): PoolConfig {
  const url = new URL(connectionString);
  for (const key of [
    'sslmode',
    'sslrootcert',
    'sslcert',
    'sslkey',
    'sslaccept',
    'uselibpqcompat',
  ]) {
    url.searchParams.delete(key);
  }
  if (options.allowPlaintextLoopback && isLoopbackHost(connectionString)) {
    return { connectionString: url.toString(), ssl: false };
  }
  return {
    connectionString: url.toString(),
    ssl: {
      rejectUnauthorized: true,
      ...(caPath ? { ca: readFileSync(resolve(repoRoot, caPath), 'utf8') } : {}),
    },
  };
}

export function createPrismaClient(
  connectionString: string,
  caPath?: string,
  options: PgConnectionOptions = {},
): PrismaClient {
  const adapter = new PrismaPg({
    ...pgConnectionConfig(connectionString, caPath, options),
    max: 5,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    query_timeout: 10_000,
  });
  return new PrismaClient({ adapter });
}

export function createDatabase(connectionString: string, caPath?: string): Database {
  const prisma = createPrismaClient(connectionString, caPath);
  return {
    prisma,
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
    async close() {
      await prisma.$disconnect();
    },
  };
}
