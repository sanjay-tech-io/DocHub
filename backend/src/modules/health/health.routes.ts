import type { HealthResponse } from '@docstore/shared';
import type { FastifyInstance } from 'fastify';
import type { HealthService } from './health.service.js';

export function registerHealthRoutes(app: FastifyInstance, service: HealthService): void {
  // Liveness: no dependencies, so the platform does not restart us during a database outage.
  // Exempt from rate limiting because the platform polls it.
  app.get('/health', { config: { rateLimit: false } }, (_request, reply) => {
    void reply.header('cache-control', 'no-store');
    return { status: 'ok' } satisfies HealthResponse;
  });

  app.get('/ready', async (request, reply) => {
    const { response, error } = await service.checkReadiness();
    if (error) request.log.warn({ err: error }, 'readiness check failed');
    void reply.header('cache-control', 'no-store');
    return reply.code(response.status === 'ready' ? 200 : 503).send(response);
  });
}
