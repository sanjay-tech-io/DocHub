import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export interface Database {
  /** Resolves if the database answers a trivial query. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function createPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({
    connectionString,
    max: 5,
    // Neon can take a few seconds to wake from idle.
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    query_timeout: 10_000,
  });
  return new PrismaClient({ adapter });
}

export function createDatabase(connectionString: string): Database {
  const prisma = createPrismaClient(connectionString);
  return {
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
    async close() {
      await prisma.$disconnect();
    },
  };
}
