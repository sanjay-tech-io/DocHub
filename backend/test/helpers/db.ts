import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';

const migrations = new URL('../../prisma/migrations/', import.meta.url);

export interface TestDatabase {
  prisma: PrismaClient;
  pg: PGlite;
  close(): Promise<void>;
}

/** Real Postgres (PGlite) with every migration applied, reached by Prisma over a socket. */
export async function startTestDatabase(): Promise<TestDatabase> {
  const pg = new PGlite();
  await pg.exec(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;`);
  const names = (await readdir(migrations, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const name of names) {
    await pg.exec(await readFile(new URL(`${name}/migration.sql`, migrations), 'utf8'));
  }
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const server = new PGLiteSocketServer({ db: pg, port, host: '127.0.0.1' });
  await server.start();
  // PGlite has one connection, so the pool has one too.
  const adapter = new PrismaPg({
    connectionString: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    max: 1,
    ssl: false,
  });
  const prisma = new PrismaClient({ adapter });
  return {
    prisma,
    pg,
    async close() {
      await prisma.$disconnect();
      await server.stop();
      await pg.close();
    },
  };
}
