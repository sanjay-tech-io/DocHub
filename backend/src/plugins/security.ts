import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { Env } from '../config/env.js';
import { resolveClientAddress } from '../lib/client-ip.js';

export async function registerSecurity(
  app: FastifyInstance,
  env: Pick<Env, 'FRONTEND_ORIGIN' | 'TRUST_PROXY' | 'ADMIN_IP_HOPS' | 'PUBLIC_IP_HOPS'>,
): Promise<void> {
  await app.register(helmet);
  await app.register(cookie);
  // Public endpoints only. Admin calls come through the site's own proxy, so they need no CORS.
  await app.register(cors, {
    origin: env.FRONTEND_ORIGIN,
    // POST is for the public booking calls. Admin calls never rely on CORS (same-origin proxy),
    // send no credentials, and check Origin and a CSRF token themselves.
    methods: ['GET', 'HEAD', 'POST'],
    allowedHeaders: ['content-type', 'idempotency-key', 'x-order-token'],
    maxAge: 600,
  });
  // In memory, so limits are per instance. Enough for a single instance (v1).
  await app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
    // The caller's address as our own proxies saw it, never a value the caller chose.
    keyGenerator: (request) =>
      resolveClientAddress(request, {
        behindProxy: env.TRUST_PROXY !== '',
        hops: request.url.startsWith('/admin') ? env.ADMIN_IP_HOPS : env.PUBLIC_IP_HOPS,
      }).client,
  });
}
