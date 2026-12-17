/**
 * Checks the Supabase setup described in README.md: `npm run check:services`.
 * Prints no secrets. Writes one tiny object to the bucket and deletes it again.
 */
import { randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import pg from 'pg';
import { loadDotEnv } from '../src/config/dotenv.js';
import { loadEnv } from '../src/config/env.js';
import { pgConnectionConfig } from '../src/lib/db.js';
import { scrub } from '../src/lib/scrub.js';
import { createObjectStorage } from '../src/lib/object-storage.js';
import { createStorageClient } from '../src/lib/storage.js';
import { previewSigning } from '../src/modules/documents/preview-url.js';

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
  // Same TLS rules as the app: the certificate is always verified.
  const client = new pg.Client({
    ...pgConnectionConfig(connectionString, env.DATABASE_CA_PATH),
    connectionTimeoutMillis: 15_000,
  });
  await client.connect();
  try {
    return (await client.query<Record<string, unknown>>(sql)).rows;
  } finally {
    await client.end();
  }
}

function requireSessionPooler(name: string, value: string): void {
  const url = new URL(value);
  if (!url.hostname.endsWith('.pooler.supabase.com')) {
    throw new Error(
      `${name} should be the Supabase session pooler (host ending .pooler.supabase.com)`,
    );
  }
  if (url.port !== '5432') throw new Error(`${name} should use port 5432 (session mode)`);
}

await check('Database: session pooler (DATABASE_URL), TLS verified', async () => {
  requireSessionPooler('DATABASE_URL', env.DATABASE_URL);
  await queryOnce(env.DATABASE_URL, 'SELECT 1');
});

await check('Database: migration connection (DIRECT_URL), TLS verified', async () => {
  const url = process.env.DIRECT_URL;
  if (!url) throw new Error('DIRECT_URL is not set');
  requireSessionPooler('DIRECT_URL', url);
  await queryOnce(url, 'SELECT 1');
});

await check('Database: migrations applied', async () => {
  const rows = await queryOnce(
    env.DATABASE_URL,
    "SELECT 1 WHERE to_regclass('public.documents') IS NOT NULL",
  );
  if (rows.length === 0) throw new Error('tables are missing: run `npm run db:migrate`');
});

await check('Database: row level security on every table', async () => {
  const rows = await queryOnce(
    env.DATABASE_URL,
    `SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`,
  );
  if (rows.length > 0) {
    const names = rows.map((row) => (row as { relname: string }).relname).join(', ');
    throw new Error(`RLS is off for: ${names}`);
  }
});

const storage = createStorageClient(env);
const key = `healthcheck/${randomUUID()}`;
const object = { Bucket: env.STORAGE_BUCKET, Key: key };

await check(`Storage: bucket ${env.STORAGE_BUCKET} exists`, async () => {
  await storage.send(new HeadBucketCommand({ Bucket: env.STORAGE_BUCKET }));
});

await check('Storage: write, read and delete', async () => {
  await storage.send(new PutObjectCommand({ ...object, Body: 'ok' }));
  try {
    const result = await storage.send(new GetObjectCommand(object));
    if ((await result.Body?.transformToString()) !== 'ok') throw new Error('content differs');
  } finally {
    await storage.send(new DeleteObjectCommand(object));
  }
});

await check('Storage: signed URL downloads straight from storage', async () => {
  await storage.send(new PutObjectCommand({ ...object, Body: 'ok' }));
  try {
    const signed = await getSignedUrl(storage, new GetObjectCommand(object), { expiresIn: 60 });
    const response = await fetch(signed, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok || (await response.text()) !== 'ok') {
      throw new Error(`signed URL returned HTTP ${response.status}`);
    }
  } finally {
    await storage.send(new DeleteObjectCommand(object));
  }
});

await check('Storage: unsigned and public-path requests are refused', async () => {
  const base = new URL(env.SUPABASE_S3_ENDPOINT).origin;
  const urls = [
    `${env.SUPABASE_S3_ENDPOINT}/${env.STORAGE_BUCKET}/${key}`,
    `${base}/storage/v1/object/public/${env.STORAGE_BUCKET}/${key}`,
  ];
  for (const url of urls) {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (response.ok) throw new Error('storage answered a request with no signature');
  }
});

const objectStorage = createObjectStorage(storage, env.STORAGE_BUCKET);
const uploadKey = `healthcheck/upload-${randomUUID()}`;
const origin = env.FRONTEND_ORIGIN;

await check('Storage: copy, size lookup and ranged read (used to accept an upload)', async () => {
  const from = `healthcheck/from-${randomUUID()}`;
  const to = `healthcheck/to-${randomUUID()}`;
  try {
    await objectStorage.put(from, Buffer.from('0123456789'), 'application/octet-stream');
    await objectStorage.copy(from, to);
    if ((await objectStorage.head(to))?.size !== 10) throw new Error('the copy has the wrong size');
    if ((await objectStorage.readRange(to, 2, 4)).toString() !== '234')
      throw new Error('ranged read is wrong');
    if ((await objectStorage.head(`healthcheck/missing-${randomUUID()}`)) !== null)
      throw new Error('a missing object was reported present');
    const chunks: Buffer[] = [];
    for await (const chunk of await objectStorage.read(to))
      chunks.push(Buffer.from(chunk as Uint8Array));
    if (Buffer.concat(chunks).toString() !== '0123456789') throw new Error('streamed read differs');
  } finally {
    await objectStorage.delete(from);
    await objectStorage.delete(to);
  }
});

await check('Signed upload: PUT with the signed size and type is accepted', async () => {
  const body = Buffer.from('signed-upload-ok');
  try {
    const signed = await objectStorage.presignUpload(uploadKey, {
      size: body.length,
      expiresInSeconds: 120,
    });
    const response = await fetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body,
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`PUT returned HTTP ${response.status}`);
    const stored = await objectStorage.head(uploadKey);
    if (stored?.size !== body.length)
      throw new Error('the object did not arrive with the right size');
  } finally {
    await objectStorage.delete(uploadKey);
  }
});

await check('Signed upload: a different size than the one signed is refused', async () => {
  try {
    const signed = await objectStorage.presignUpload(uploadKey, { size: 5, expiresInSeconds: 120 });
    const response = await fetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: Buffer.alloc(500),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) throw new Error('storage accepted 500 bytes for a URL signed for 5');
  } finally {
    await objectStorage.delete(uploadKey);
  }
});

await check(`Signed upload: browser CORS preflight allows PUT from ${origin}`, async () => {
  const signed = await objectStorage.presignUpload(uploadKey, { size: 5, expiresInSeconds: 120 });
  const preflight = await fetch(signed.url, {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'PUT',
      'access-control-request-headers': 'content-type',
    },
    signal: AbortSignal.timeout(15_000),
  });
  const allowedOrigin = preflight.headers.get('access-control-allow-origin');
  const allowedMethods = preflight.headers.get('access-control-allow-methods') ?? '';
  if (
    !preflight.ok ||
    (allowedOrigin !== '*' && allowedOrigin !== origin) ||
    !/PUT|\*/i.test(allowedMethods)
  ) {
    throw new Error(
      `the preflight answered HTTP ${preflight.status}, allow-origin "${allowedOrigin ?? 'none'}", allow-methods "${allowedMethods || 'none'}". ` +
        'Browser uploads will fail. Look for a CORS setting on the Supabase bucket or project; if there is none, ' +
        'the upload must go through the backend instead (tell me).',
    );
  }
});

await check('Signed upload: the real PUT response carries CORS headers', async () => {
  const body = Buffer.from('cors');
  try {
    const signed = await objectStorage.presignUpload(uploadKey, {
      size: body.length,
      expiresInSeconds: 120,
    });
    const response = await fetch(signed.url, {
      method: 'PUT',
      headers: { ...signed.headers, origin },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const allowed = response.headers.get('access-control-allow-origin');
    if (allowed !== '*' && allowed !== origin) {
      throw new Error(
        `no access-control-allow-origin for ${origin} (got "${allowed ?? 'none'}"); the browser would hide the result`,
      );
    }
  } finally {
    await objectStorage.delete(uploadKey);
  }
});

await check(
  'Signed preview URL: signed at the start of the hour, valid for two hours',
  async () => {
    await storage.send(new PutObjectCommand({ ...object, Body: 'ok' }));
    try {
      const { signingDate, expiresInSeconds } = previewSigning(new Date());
      const url = await objectStorage.presignDownload(key, { expiresInSeconds, signingDate });
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok)
        throw new Error(`HTTP ${response.status}: storage rejects a URL signed in the past`);
    } finally {
      await storage.send(new DeleteObjectCommand(object));
    }
  },
);

await check('Signed upload targets under tmp/ cannot be read without a signature', async () => {
  const url = `${env.SUPABASE_S3_ENDPOINT}/${env.STORAGE_BUCKET}/tmp/${randomUUID()}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (response.ok) throw new Error('storage answered an unsigned request');
});

storage.destroy();
console.log(
  '\nNot checkable from here: in the Supabase dashboard confirm the bucket is Private and its\n' +
    'file size limit is 50 MB, and that the Data API is switched off.',
);
