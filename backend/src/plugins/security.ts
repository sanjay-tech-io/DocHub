import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { Env } from '../config/env.js';

export async function registerSecurity(
  app: FastifyInstance,
  env: Pick<Env, 'FRONTEND_ORIGIN'>,
): Promise<void> {
  await app.register(helmet);
  await app.register(cors, {
    origin: env.FRONTEND_ORIGIN,
    methods: ['GET', 'HEAD', 'POST'],
  });
  // In memory, so limits are per instance. Enough for a single instance (v1).
  await app.register(rateLimit, { max: 100, timeWindow: '1 minute' });
}
