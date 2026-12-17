import closeWithGrace from 'close-with-grace';
import { buildApp } from './app.js';
import { loadDotEnv } from './config/dotenv.js';
import { loadEnv, type Env } from './config/env.js';
import { createDatabase } from './lib/db.js';
import { createLogger } from './lib/logger.js';

loadDotEnv();

let env: Env;
try {
  env = loadEnv(process.env);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

const logger = createLogger(env);
const app = await buildApp({
  env,
  db: createDatabase(env.DATABASE_URL, env.DATABASE_CA_PATH),
  logger,
});

// On SIGTERM/SIGINT or a crash: stop accepting requests, finish the ones in flight,
// close the database pool, then exit.
closeWithGrace({ delay: 10_000 }, async ({ signal, err }) => {
  if (err) logger.fatal({ err }, 'shutting down after an unhandled error');
  else logger.info({ signal }, 'shutting down');
  await app.close();
  logger.info('shutdown complete');
});

await app.listen({ host: env.HOST, port: env.PORT });
