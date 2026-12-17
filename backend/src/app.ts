import { randomUUID } from 'node:crypto';
import { fastify, LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import type { Env } from './config/env.js';
import type { Database } from './lib/db.js';
import { createHealthRepository } from './modules/health/health.repository.js';
import { registerHealthRoutes } from './modules/health/health.routes.js';
import { createHealthService } from './modules/health/health.service.js';
import { registerErrorHandling } from './plugins/error-handler.js';
import { registerSecurity } from './plugins/security.js';

export interface AppDependencies {
  env: Pick<Env, 'FRONTEND_ORIGIN' | 'TRUST_PROXY'>;
  db: Database;
  logger: FastifyBaseLogger;
  readinessTimeoutMs?: number;
}

export async function buildApp({
  env,
  db,
  logger,
  readinessTimeoutMs = 2_000,
}: AppDependencies): Promise<FastifyInstance> {
  const app = fastify({
    loggerInstance: logger,
    trustProxy: env.TRUST_PROXY === '' ? false : env.TRUST_PROXY,
    // Never accept a request id from the client.
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    requestTimeout: 30_000,
  });

  app.addHook('onRequest', (request, reply, done) => {
    void reply.header('x-request-id', request.id);
    done();
  });
  app.addHook('onClose', async () => {
    await db.close();
  });

  await registerSecurity(app, env);
  registerErrorHandling(app);
  registerHealthRoutes(app, createHealthService(createHealthRepository(db), readinessTimeoutMs));

  return app;
}
