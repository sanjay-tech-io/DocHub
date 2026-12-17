import closeWithGrace from 'close-with-grace';
import { buildApp } from './app.js';
import { loadDotEnv } from './config/dotenv.js';
import { loadEnv, type Env } from './config/env.js';
import { createDatabase } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { assertBucketEnvironment, createObjectStorage } from './lib/object-storage.js';
import { createStorageClient } from './lib/storage.js';
import { createServices } from './services.js';

loadDotEnv();

let env: Env;
try {
  env = loadEnv(process.env);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

const logger = createLogger(env);
const db = createDatabase(env.DATABASE_URL, env.DATABASE_CA_PATH);
const storage = createObjectStorage(createStorageClient(env), env.STORAGE_BUCKET);
// Refuse to run against another environment's bucket.
try {
  await assertBucketEnvironment(storage, env.APP_ENVIRONMENT);
} catch (error) {
  logger.fatal({ err: error }, 'storage bucket check failed');
  process.exit(1);
}
const services = createServices({ prisma: db.prisma, storage, logger, env });
const app = await buildApp({ env, db, logger, services });

// On SIGTERM/SIGINT or a crash: stop accepting requests, finish the ones in flight,
// close the database pool, then exit.
closeWithGrace({ delay: 10_000 }, async ({ signal, err }) => {
  if (err) logger.fatal({ err }, 'shutting down after an unhandled error');
  else logger.info({ signal }, 'shutting down');
  await app.close();
  logger.info('shutdown complete');
});

await app.listen({ host: env.HOST, port: env.PORT });

services.previewWorker.start();
services.roomWorker.start();
// Remove abandoned uploads and expired sessions. Only objects this server recorded are touched.
const sweeper = setInterval(() => {
  services.uploads.sweep().catch((error: unknown) => {
    logger.error({ err: error }, 'sweep failed');
  });
}, 10 * 60_000);
sweeper.unref();
