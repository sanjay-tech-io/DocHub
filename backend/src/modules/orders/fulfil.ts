import type { FastifyBaseLogger } from 'fastify';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type Actor = 'WEBHOOK' | 'RECONCILER' | 'BUYER' | 'SYSTEM' | 'ADMIN';

/** Room stays usable this long after the session ends, then the provider drops it. */
export const ROOM_GRACE_MINUTES = 15;

/** A payment the caller has already verified with the payment provider. */
export interface VerifiedPayment {
  providerPaymentId: string;
  amountPaise: number;
  currency: string;
  capturedAt: Date;
  method?: string | null;
}

export type RefundReason =
  | 'DUPLICATE_PAYMENT'
  | 'AMOUNT_MISMATCH'
  | 'SLOT_CANCELLED'
  | 'SLOT_TAKEN'
  | 'SLOT_CHANGED'
  | 'SESSION_STARTED'
  | 'SLOT_CANCELLED_AFTER_PAYMENT';

export type FulfilOutcome =
  | { result: 'PAID'; target: 'DOCUMENT' | 'SESSION' }
  | { result: 'ALREADY_PAID' }
  | { result: 'NEEDS_REFUND'; reason: RefundReason };

interface OrderRow {
  id: string;
  status: 'CREATED' | 'PAID' | 'REFUNDED' | 'EXPIRED';
  document_id: string | null;
  slot_id: string | null;
  slot_starts_at: Date | null;
  amount_paise: number;
  currency: string;
  paid_payment_id: string | null;
}

interface PaymentRow {
  id: string;
  order_id: string;
  status: 'CREATED' | 'FAILED' | 'AUTHORIZED' | 'CAPTURED' | 'REFUNDED';
}

const REFUND_ALERT_TEXT: Record<RefundReason, string> = {
  DUPLICATE_PAYMENT: 'A second payment arrived for an order that was already paid. Refund it.',
  AMOUNT_MISMATCH: 'A payment did not match the order amount. Refund it.',
  SLOT_CANCELLED: 'A buyer paid for a session that was cancelled. Refund it.',
  SLOT_TAKEN: 'A buyer paid after the hold ended and the slot went to someone else. Refund it.',
  SLOT_CHANGED: 'A buyer paid late for a slot that was changed. Refund it.',
  SESSION_STARTED:
    'A buyer paid after the hold ended and the session has already started. Refund it.',
  SLOT_CANCELLED_AFTER_PAYMENT: 'You cancelled a paid session. Refund the buyer.',
};

export async function raiseAlert(
  tx: Tx,
  kind: string,
  entityType: string,
  entityId: string,
  message: string,
): Promise<void> {
  // The unique (kind, entity) index makes a repeat a no-op.
  await tx.$executeRaw`
    INSERT INTO seller_alerts (kind, entity_type, entity_id, message)
    VALUES (${kind}, ${entityType}, ${entityId}::uuid, ${message})
    ON CONFLICT (kind, entity_id) DO NOTHING`;
}

export async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO audit_log (actor_type, action, entity_type, entity_id, metadata)
    VALUES (${actor}::actor_type, ${action}, ${entityType}, ${entityId}::uuid, ${JSON.stringify(metadata)}::jsonb)`;
}

/** Flags the payment for a refund and tells the seller. Safe to repeat. */
export async function flagRefund(
  tx: Tx,
  paymentId: string,
  orderId: string,
  reason: RefundReason,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE payments SET needs_refund = true, refund_reason = ${reason}, updated_at = now()
    WHERE id = ${paymentId}::uuid AND status = 'CAPTURED' AND NOT needs_refund`;
  await raiseAlert(tx, `REFUND_${reason}`, 'order', orderId, REFUND_ALERT_TEXT[reason]);
}

/**
 * The one place an order becomes PAID. The checkout callback, the webhook and the reconciliation
 * job all call it with a payment they have verified; none of them changes an order itself.
 *
 * Safe to call any number of times, from any number of processes, for the same payment. Lock order
 * is always slot, then order, then payment, so two calls cannot deadlock.
 * Nothing slow happens in here: the video room is only queued, and made later by the worker.
 */
export async function fulfilOrder(
  deps: { prisma: PrismaClient; logger: FastifyBaseLogger },
  orderId: string,
  payment: VerifiedPayment,
  source: Actor,
): Promise<FulfilOutcome> {
  const outcome = await deps.prisma.$transaction(
    async (tx): Promise<FulfilOutcome> => {
      const peek = await tx.$queryRaw<{ slot_id: string | null }[]>`
        SELECT slot_id FROM orders WHERE id = ${orderId}::uuid`;
      if (!peek[0]) throw new Error('order not found');
      const slotId = peek[0].slot_id;

      let slot: { status: string; starts_at: Date; ends_at: Date; price_paise: number } | undefined;
      if (slotId) {
        const rows = await tx.$queryRaw<
          { status: string; starts_at: Date; ends_at: Date; price_paise: number }[]
        >`
          SELECT status::text AS status, starts_at, ends_at, price_paise FROM session_slots
          WHERE id = ${slotId}::uuid FOR UPDATE`;
        slot = rows[0];
      }

      const orders = await tx.$queryRaw<OrderRow[]>`
        SELECT id, status::text AS status, document_id, slot_id, slot_starts_at, amount_paise,
               currency, paid_payment_id
        FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      const order = orders[0];
      if (!order) throw new Error('order not found');

      // The payment row. A provider payment id belongs to one order, forever.
      await tx.$executeRaw`
        INSERT INTO payments (order_id, razorpay_payment_id, status, amount_paise, currency, method, captured_at)
        VALUES (${orderId}::uuid, ${payment.providerPaymentId}, 'CAPTURED', ${payment.amountPaise},
                ${payment.currency}, ${payment.method ?? null}, ${payment.capturedAt})
        ON CONFLICT (razorpay_payment_id) DO NOTHING`;
      const payments = await tx.$queryRaw<PaymentRow[]>`
        SELECT id, order_id, status::text AS status FROM payments
        WHERE razorpay_payment_id = ${payment.providerPaymentId} FOR UPDATE`;
      const row = payments[0];
      if (!row) throw new Error('payment row missing');
      if (row.order_id !== orderId) throw new Error('payment belongs to another order');
      if (row.status !== 'CAPTURED' && row.status !== 'REFUNDED') {
        // Seen earlier as created, failed or authorised; now it is captured.
        await tx.$executeRaw`
          UPDATE payments SET status = 'CAPTURED', captured_at = ${payment.capturedAt}, updated_at = now()
          WHERE id = ${row.id}::uuid`;
      }

      if (order.status === 'PAID' || order.status === 'REFUNDED') {
        if (order.paid_payment_id === row.id) return { result: 'ALREADY_PAID' };
        await flagRefund(tx, row.id, orderId, 'DUPLICATE_PAYMENT');
        await audit(tx, source, 'payment.duplicate', 'order', orderId);
        return { result: 'NEEDS_REFUND', reason: 'DUPLICATE_PAYMENT' };
      }

      // Rule 11: the amount and currency must match what we asked for.
      if (payment.amountPaise !== order.amount_paise || payment.currency !== order.currency) {
        await flagRefund(tx, row.id, orderId, 'AMOUNT_MISMATCH');
        await audit(tx, source, 'payment.amount_mismatch', 'order', orderId);
        return { result: 'NEEDS_REFUND', reason: 'AMOUNT_MISMATCH' };
      }

      if (slotId && slot) {
        const refuse = async (reason: RefundReason): Promise<FulfilOutcome> => {
          await flagRefund(tx, row.id, orderId, reason);
          await audit(tx, source, 'payment.slot_unavailable', 'order', orderId, { reason });
          return { result: 'NEEDS_REFUND', reason };
        };
        if (slot.status !== 'OPEN') return refuse('SLOT_CANCELLED');
        if (
          slot.price_paise !== order.amount_paise ||
          slot.starts_at.getTime() !== order.slot_starts_at?.getTime()
        ) {
          return refuse('SLOT_CHANGED');
        }
        if (order.status === 'EXPIRED') {
          // A late payment gets the slot only if it is still free and has not started.
          const clock = await tx.$queryRaw<{ started: boolean; taken: boolean }[]>`
            SELECT ${order.slot_starts_at}::timestamptz <= now() AS started,
                   EXISTS (SELECT 1 FROM orders WHERE slot_id = ${slotId}::uuid AND id <> ${orderId}::uuid
                           AND status IN ('CREATED', 'PAID')) AS taken`;
          if (clock[0]?.taken) return refuse('SLOT_TAKEN');
          if (clock[0]?.started) return refuse('SESSION_STARTED');
        }
      }

      await tx.$executeRaw`
        UPDATE orders SET status = 'PAID', paid_payment_id = ${row.id}::uuid, paid_at = now(), updated_at = now()
        WHERE id = ${orderId}::uuid`;

      if (slotId && slot) {
        // Queue the room in the same transaction, so a paid booking always has a job. The
        // provider is called later, outside this transaction.
        const roomExpiresAt = new Date(slot.ends_at.getTime() + ROOM_GRACE_MINUTES * 60_000);
        await tx.$executeRaw`
          INSERT INTO video_rooms (order_id, expires_at)
          VALUES (${orderId}::uuid, ${roomExpiresAt})
          ON CONFLICT (order_id) DO NOTHING`;
      }
      await audit(tx, source, 'order.paid', 'order', orderId, {
        target: slotId ? 'SESSION' : 'DOCUMENT',
      });
      return { result: 'PAID', target: slotId ? 'SESSION' : 'DOCUMENT' };
    },
    { timeout: 15_000, maxWait: 10_000 },
  );

  if (outcome.result === 'NEEDS_REFUND') {
    deps.logger.error({ orderId, reason: outcome.reason }, 'payment needs a refund');
  }
  return outcome;
}

/**
 * Applies a refund the payment provider reports. A full refund of the paying payment makes the order
 * REFUNDED and queues the video room for removal. A partial refund is only recorded.
 * Phase 3 calls this from the refund webhook; the test stub calls it today.
 */
export async function recordRefund(
  deps: { prisma: PrismaClient },
  paymentId: string,
  totalRefundedPaise: number,
  source: Actor,
): Promise<{ orderRefunded: boolean }> {
  return deps.prisma.$transaction(
    async (tx) => {
      const found = await tx.$queryRaw<{ order_id: string; slot_id: string | null }[]>`
        SELECT p.order_id, o.slot_id FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE p.id = ${paymentId}::uuid`;
      if (!found[0]) throw new Error('payment not found');
      const { order_id: orderId, slot_id: slotId } = found[0];
      if (slotId)
        await tx.$queryRaw`SELECT 1 FROM session_slots WHERE id = ${slotId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT 1 FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      const payments = await tx.$queryRaw<
        { amount_paise: number; amount_refunded_paise: number }[]
      >`
        SELECT amount_paise, amount_refunded_paise FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = payments[0];
      if (!payment) throw new Error('payment not found');

      const refunded = Math.min(
        payment.amount_paise,
        Math.max(totalRefundedPaise, payment.amount_refunded_paise),
      );
      const full = refunded === payment.amount_paise;
      await tx.$executeRaw`
        UPDATE payments SET amount_refunded_paise = ${refunded},
          status = ${full ? 'REFUNDED' : 'CAPTURED'}::payment_status,
          needs_refund = CASE WHEN ${full} THEN false ELSE needs_refund END,
          refund_reason = CASE WHEN ${full} THEN NULL ELSE refund_reason END,
          updated_at = now()
        WHERE id = ${paymentId}::uuid`;

      let orderRefunded = false;
      if (full) {
        const changed = await tx.$executeRaw`
          UPDATE orders SET status = 'REFUNDED', refunded_at = now(), updated_at = now()
          WHERE id = ${orderId}::uuid AND status = 'PAID' AND paid_payment_id = ${paymentId}::uuid`;
        orderRefunded = changed > 0;
        if (orderRefunded && slotId) {
          await tx.$executeRaw`
            UPDATE video_rooms SET status = 'DELETE_PENDING', attempts = 0, next_attempt_at = now(), updated_at = now()
            WHERE order_id = ${orderId}::uuid AND status IN ('PENDING', 'READY', 'FAILED')`;
        }
      }
      await audit(tx, source, 'payment.refund_recorded', 'order', orderId, { full });
      return { orderRefunded };
    },
    { timeout: 15_000, maxWait: 10_000 },
  );
}
