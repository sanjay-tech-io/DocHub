import { createSessionOrderSchema, idempotencyKeySchema } from '@docstore/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import type { BookingsService } from './bookings.service.js';
import type { SlotsService } from './slots.service.js';

const idParams = z.object({ id: z.uuid() });
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(200).optional(),
});

/** Open slots may be cached briefly: booking re-checks everything, so a stale list is harmless. */
const SLOTS_CACHE = 'public, max-age=10, stale-while-revalidate=20';
export const ORDER_TOKEN_HEADER = 'x-order-token';

/** The token travels in a header only: never in a URL, where it would reach logs and history. */
export function orderTokenOf(request: FastifyRequest): string | undefined {
  const value = request.headers[ORDER_TOKEN_HEADER];
  return typeof value === 'string' ? value : undefined;
}

export function registerSessionRoutes(
  app: FastifyInstance,
  deps: { slots: SlotsService; bookings: BookingsService },
): void {
  app.register(
    (sessions, _options, done) => {
      sessions.get('/slots', async (request, reply) => {
        const { limit, cursor } = listQuery.parse(request.query);
        void reply.header('cache-control', SLOTS_CACHE);
        return deps.slots.listPublic(limit, cursor);
      });

      sessions.get('/slots/:id', async (request, reply) => {
        const { id } = idParams.parse(request.params);
        void reply.header('cache-control', SLOTS_CACHE);
        return deps.slots.getPublic(id);
      });

      // Everything about an order is private to its buyer and never cached.
      sessions.register((orders, _o, ordersDone) => {
        orders.addHook('onRequest', (_request, reply, hookDone) => {
          void reply.header('cache-control', 'no-store');
          hookDone();
        });

        orders.post(
          '/orders',
          { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
          async (request) => {
            const header = request.headers['idempotency-key'];
            const key = idempotencyKeySchema.safeParse(header);
            if (!key.success) {
              throw new AppError(
                400,
                'IDEMPOTENCY_KEY_REQUIRED',
                'Send an Idempotency-Key header holding a random UUID.',
              );
            }
            const body = createSessionOrderSchema.parse(request.body);
            return deps.bookings.createOrder({
              slotId: body.slotId,
              email: body.email,
              idempotencyKey: key.data,
            });
          },
        );

        orders.get('/orders/:id', async (request) =>
          deps.bookings.status(idParams.parse(request.params).id, orderTokenOf(request)),
        );

        orders.post(
          '/orders/:id/join',
          { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
          async (request) =>
            deps.bookings.joinAsBuyer(idParams.parse(request.params).id, orderTokenOf(request)),
        );
        ordersDone();
      });
      done();
    },
    { prefix: '/sessions' },
  );
}
