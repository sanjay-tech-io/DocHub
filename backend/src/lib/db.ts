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

/**
 * Connection settings with TLS verification always on. node-postgres lets the URL's
 * sslmode override an explicit `ssl` option, so those parameters are removed here and
 * the certificate check is set explicitly.
 */
export function pgConnectionConfig(connectionString: string, caPath?: string): PoolConfig {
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
  return {
    connectionString: url.toString(),
    ssl: {
      rejectUnauthorized: true,
      ...(caPath ? { ca: readFileSync(resolve(repoRoot, caPath), 'utf8') } : {}),
    },
  };
}

export function createPrismaClient(connectionString: string, caPath?: string): PrismaClient {
  const adapter = new PrismaPg({
    ...pgConnectionConfig(connectionString, caPath),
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
