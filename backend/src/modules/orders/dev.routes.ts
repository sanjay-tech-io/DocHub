import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { orderTokenMatches } from '../../lib/order-token.js';
import { orderTokenOf } from '../sessions/sessions.routes.js';
import { fulfilOrder } from './fulfil.js';

/**
 * TEST ONLY. Marks an order paid without any payment, standing in for Razorpay until Phase 3.
 * It is registered only when DEV_PAYMENT_STUB=true, which env validation refuses in production;
 * this function refuses again, as a second lock.
 */
export function registerDevPaymentStub(
  app: FastifyInstance,
  deps: {
    prisma: PrismaClient;
    logger: FastifyBaseLogger;
    production: boolean;
    onRoomWork: () => void;
  },
): void {
  if (deps.production) throw new Error('the payment stub must never be registered in production');
  deps.logger.warn('DEV_PAYMENT_STUB is on: orders can be marked paid without payment');

  app.post('/dev/orders/:id/mark-paid', async (request, reply) => {
    void reply.header('cache-control', 'no-store');
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const rows = await deps.prisma.$queryRaw<
      { access_token_hash: string | null; amount_paise: number; currency: string }[]
    >`SELECT access_token_hash, amount_paise, currency FROM orders WHERE id = ${id}::uuid`;
    const order = rows[0];
    if (!order || !orderTokenMatches(orderTokenOf(request), order.access_token_hash)) {
      throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
    }
    const outcome = await fulfilOrder(
      deps,
      id,
      {
        providerPaymentId: `stub_pay_${randomUUID().replaceAll('-', '')}`,
        amountPaise: order.amount_paise,
        currency: order.currency,
        capturedAt: new Date(),
        method: 'stub',
      },
      'SYSTEM',
    );
    deps.onRoomWork();
    return outcome;
  });
}
