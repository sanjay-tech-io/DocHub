/**
 * Checks the Neon and R2 setup described in README.md: `npm run check:services`.
 * Prints no secrets. Writes one tiny object to the bucket and deletes it again.
 */
import { randomUUID } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import pg from 'pg';
import { loadDotEnv } from '../src/config/dotenv.js';
import { loadEnv } from '../src/config/env.js';
import { createR2Client } from '../src/lib/r2.js';
import { scrub } from '../src/lib/scrub.js';

loadDotEnv();
const env = loadEnv(process.env);

async function check(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    console.log(`PASS  ${name}`);
  } catch (error) {
    process.exitCode = 1;
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.log(`FAIL  ${name}\n      ${scrub(reason)}`);
  }
}

async function queryOnce(connectionString: string, sql: string): Promise<unknown[]> {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 15_000 });
  await client.connect();
  try {
    return (await client.query<Record<string, unknown>>(sql)).rows;
  } finally {
    await client.end();
  }
}

await check('Neon: pooled connection (DATABASE_URL)', async () => {
  if (!new URL(env.DATABASE_URL).hostname.includes('-pooler')) {
    throw new Error('DATABASE_URL should be the pooled string (host containing "-pooler")');
  }
  await queryOnce(env.DATABASE_URL, 'SELECT 1');
});

await check('Neon: direct connection (DIRECT_URL)', async () => {
  const url = process.env.DIRECT_URL;
  if (!url) throw new Error('DIRECT_URL is not set');
  if (new URL(url).hostname.includes('-pooler')) {
    throw new Error('DIRECT_URL should be the direct string (no "-pooler")');
  }
  await queryOnce(url, 'SELECT 1');
});

await check('Neon: migration applied', async () => {
  const rows = await queryOnce(
    env.DATABASE_URL,
    "SELECT 1 WHERE to_regclass('public.documents') IS NOT NULL",
  );
  if (rows.length === 0) throw new Error('tables are missing: run `npm run db:migrate`');
});

const r2 = createR2Client(env);
const key = `healthcheck/${randomUUID()}`;
const object = { Bucket: env.R2_BUCKET, Key: key };

await check('R2: write, read and delete', async () => {
  await r2.send(new PutObjectCommand({ ...object, Body: 'ok' }));
  try {
    const result = await r2.send(new GetObjectCommand(object));
    if ((await result.Body?.transformToString()) !== 'ok') throw new Error('content differs');
  } finally {
    await r2.send(new DeleteObjectCommand(object));
  }
});

await check('R2: unsigned request to the S3 endpoint is refused', async () => {
  const url = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET}/${key}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (response.ok) throw new Error('the bucket answered an unsigned request');
});

r2.destroy();
console.log(
  '\nNot checkable from here: confirm in the Cloudflare dashboard that the public\n' +
    'development URL is disabled and no custom domain is attached to the bucket.',
);
