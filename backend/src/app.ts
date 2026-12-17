import { randomUUID } from 'node:crypto';
import { fastify, LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import type { Env } from './config/env.js';
import type { Database } from './lib/db.js';
import { registerAdminRoutes } from './modules/admin/admin.routes.js';
import { registerDocumentRoutes } from './modules/documents/documents.routes.js';
import { registerDevPaymentStub } from './modules/orders/dev.routes.js';
import { registerSessionRoutes } from './modules/sessions/sessions.routes.js';
import type { AppServices } from './services.js';
import { createHealthRepository } from './modules/health/health.repository.js';
import { registerHealthRoutes } from './modules/health/health.routes.js';
import { createHealthService } from './modules/health/health.service.js';
import { registerErrorHandling } from './plugins/error-handler.js';
import { registerSecurity } from './plugins/security.js';

export interface AppDependencies {
  env: Pick<Env, 'FRONTEND_ORIGIN' | 'TRUST_PROXY'> &
    Partial<Pick<Env, 'NODE_ENV' | 'ADMIN_IP_HOPS' | 'PUBLIC_IP_HOPS' | 'DEV_PAYMENT_STUB'>>;
  db: Database;
  logger: FastifyBaseLogger;
  readinessTimeoutMs?: number;
  /** Left out in tests that only need the health endpoints. */
  services?: AppServices;
}

export async function buildApp({
  env,
  db,
  logger,
  readinessTimeoutMs = 2_000,
  services,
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

  await registerSecurity(app, {
    FRONTEND_ORIGIN: env.FRONTEND_ORIGIN,
    TRUST_PROXY: env.TRUST_PROXY,
    ADMIN_IP_HOPS: env.ADMIN_IP_HOPS ?? 2,
    PUBLIC_IP_HOPS: env.PUBLIC_IP_HOPS ?? 1,
  });
  registerErrorHandling(app);
  registerHealthRoutes(app, createHealthService(createHealthRepository(db), readinessTimeoutMs));

  if (services) {
    registerDocumentRoutes(app, services.documents);
    registerSessionRoutes(app, { slots: services.slots, bookings: services.bookings });
    const stubOn = env.DEV_PAYMENT_STUB === true;
    if (stubOn) {
      registerDevPaymentStub(app, {
        prisma: db.prisma,
        logger,
        production: env.NODE_ENV === 'production',
        onRoomWork: () => {
          services.roomWorker.wake();
        },
      });
    }
    registerAdminRoutes(app, {
      slots: services.slots,
      bookings: services.bookings,
      ...(stubOn ? { devStub: { prisma: db.prisma } } : {}),
      auth: services.auth,
      documents: services.documents,
      uploads: services.uploads,
      frontendOrigin: env.FRONTEND_ORIGIN,
      production: env.NODE_ENV === 'production',
      trustProxy: env.TRUST_PROXY !== '',
      adminIpHops: env.ADMIN_IP_HOPS ?? 2,
    });
    app.addHook('onClose', async () => {
      await services.previewWorker.stop();
      await services.roomWorker.stop();
    });
  }

  return app;
}
