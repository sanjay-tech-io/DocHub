import type { AdminSlot, PublicSlot, SlotDetails, SlotUpdate } from '@docstore/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { audit, flagRefund, raiseAlert } from '../orders/fulfil.js';
import { decodeCursor, encodeCursor, isLockedSlot, isOverlap } from './common.js';

interface SlotRow {
  id: string;
  title: string;
  description: string;
  starts_at: Date;
  ends_at: Date;
  duration_minutes: number;
  price_paise: number;
  status: 'OPEN' | 'CANCELLED';
  cancel_reason: string | null;
  booking?: 'HELD' | 'BOOKED' | null;
}

const toPublic = (row: SlotRow): PublicSlot => ({
  id: row.id,
  title: row.title,
  description: row.description,
  startsAt: row.starts_at.toISOString(),
  endsAt: row.ends_at.toISOString(),
  durationMinutes: row.duration_minutes,
  pricePaise: row.price_paise,
  currency: 'INR',
});

const toAdmin = (row: SlotRow): AdminSlot => ({
  ...toPublic(row),
  status: row.status,
  cancelReason: row.cancel_reason,
  booking: row.booking ?? null,
});

export interface SlotsServiceDeps {
  prisma: PrismaClient;
  logger: FastifyBaseLogger;
  minLeadMinutes: number;
  /** Called after a change that gives the room worker something to do. */
  onRoomWork?: () => void;
}

export function createSlotsService(deps: SlotsServiceDeps) {
  const { prisma } = deps;

  return {
    /** Open future slots that nobody holds or has paid for, soonest first. */
    async listPublic(
      limit: number,
      cursor?: string,
    ): Promise<{ items: PublicSlot[]; nextCursor: string | null }> {
      const after = decodeCursor(cursor);
      const rows = await prisma.$queryRaw<SlotRow[]>`
        SELECT s.id, s.title, s.description, s.starts_at, s.ends_at, s.duration_minutes,
               s.price_paise, s.status::text AS status, s.cancel_reason
        FROM session_slots s
        WHERE s.status = 'OPEN'
          AND s.starts_at > now() + make_interval(mins => ${deps.minLeadMinutes})
          AND (${after?.at ?? null}::timestamptz IS NULL
               OR (s.starts_at, s.id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
          AND NOT EXISTS (
            SELECT 1 FROM orders o
            WHERE o.slot_id = s.id
              AND (o.status = 'PAID' OR (o.status = 'CREATED' AND o.hold_expires_at > now())))
        ORDER BY s.starts_at, s.id
        LIMIT ${limit + 1}`;
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page.map(toPublic),
        nextCursor: rows.length > limit && last ? encodeCursor(last.starts_at, last.id) : null,
      };
    },

    async getPublic(id: string): Promise<PublicSlot> {
      const rows = await prisma.$queryRaw<SlotRow[]>`
        SELECT id, title, description, starts_at, ends_at, duration_minutes, price_paise,
               status::text AS status, cancel_reason
        FROM session_slots WHERE id = ${id}::uuid AND status = 'OPEN' AND starts_at > now()`;
      if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      return toPublic(rows[0]);
    },

    async listAdmin(
      limit: number,
      cursor?: string,
    ): Promise<{ items: AdminSlot[]; nextCursor: string | null }> {
      const after = decodeCursor(cursor);
      // Newest first. One query: the booking state is a sub-select on the partial index.
      const rows = await prisma.$queryRaw<SlotRow[]>`
        SELECT s.id, s.title, s.description, s.starts_at, s.ends_at, s.duration_minutes,
               s.price_paise, s.status::text AS status, s.cancel_reason,
               (SELECT CASE WHEN o.status = 'PAID' THEN 'BOOKED' ELSE 'HELD' END
                FROM orders o
                WHERE o.slot_id = s.id
                  AND (o.status = 'PAID' OR (o.status = 'CREATED' AND o.hold_expires_at > now()))
                LIMIT 1) AS booking
        FROM session_slots s
        WHERE (${after?.at ?? null}::timestamptz IS NULL
               OR (s.starts_at, s.id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
        ORDER BY s.starts_at DESC, s.id DESC
        LIMIT ${limit + 1}`;
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page.map(toAdmin),
        nextCursor: rows.length > limit && last ? encodeCursor(last.starts_at, last.id) : null,
      };
    },

    async create(details: SlotDetails): Promise<AdminSlot> {
      const startsAt = new Date(details.startsAt);
      const endsAt = new Date(startsAt.getTime() + details.durationMinutes * 60_000);
      try {
        const rows = await prisma.$queryRaw<SlotRow[]>`
          INSERT INTO session_slots (title, description, starts_at, ends_at, duration_minutes, price_paise)
          SELECT ${details.title}, ${details.description}, ${startsAt}, ${endsAt},
                 ${details.durationMinutes}, ${details.pricePaise}
          WHERE ${startsAt}::timestamptz > now()
          RETURNING id, title, description, starts_at, ends_at, duration_minutes, price_paise,
                    status::text AS status, cancel_reason`;
        if (!rows[0]) throw new AppError(400, 'SLOT_IN_PAST', 'A slot must start in the future.');
        return toAdmin(rows[0]);
      } catch (error) {
        if (isOverlap(error)) {
          throw new AppError(
            409,
            'SLOT_OVERLAP',
            'Another open slot already covers part of that time.',
          );
        }
        throw error;
      }
    },

    /** Only a slot with no hold and no payment can be edited. */
    async update(id: string, changes: SlotUpdate): Promise<AdminSlot> {
      try {
        return await prisma.$transaction(async (tx) => {
          const found = await tx.$queryRaw<SlotRow[]>`
            SELECT id, title, description, starts_at, ends_at, duration_minutes, price_paise,
                   status::text AS status, cancel_reason
            FROM session_slots WHERE id = ${id}::uuid FOR UPDATE`;
          const current = found[0];
          if (!current) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
          if (current.status === 'CANCELLED') {
            throw new AppError(409, 'SLOT_CANCELLED', 'A cancelled slot cannot be edited.');
          }
          // A hold that has run out must not block the edit.
          await tx.$executeRaw`
            UPDATE orders SET status = 'EXPIRED', expired_at = now(), updated_at = now()
            WHERE slot_id = ${id}::uuid AND status = 'CREATED' AND hold_expires_at <= now()`;

          // The whole slot is frozen while someone holds or has paid for it (not only time and price).
          const busy = await tx.$queryRaw<{ one: number }[]>`
            SELECT 1 AS one FROM orders WHERE slot_id = ${id}::uuid AND status IN ('CREATED', 'PAID') LIMIT 1`;
          if (busy[0]) {
            throw new AppError(
              409,
              'SLOT_LOCKED',
              'A slot with a hold or a booking cannot be edited. Cancel it instead.',
            );
          }

          const startsAt = changes.startsAt ? new Date(changes.startsAt) : current.starts_at;
          const minutes = changes.durationMinutes ?? current.duration_minutes;
          const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
          const rows = await tx.$queryRaw<SlotRow[]>`
            UPDATE session_slots SET
              title = ${changes.title ?? current.title},
              description = ${changes.description ?? current.description},
              starts_at = ${startsAt}, ends_at = ${endsAt}, duration_minutes = ${minutes},
              price_paise = ${changes.pricePaise ?? current.price_paise}, updated_at = now()
            WHERE id = ${id}::uuid AND ${startsAt}::timestamptz > now()
            RETURNING id, title, description, starts_at, ends_at, duration_minutes, price_paise,
                      status::text AS status, cancel_reason`;
          if (!rows[0]) throw new AppError(400, 'SLOT_IN_PAST', 'A slot must start in the future.');
          await audit(tx, 'ADMIN', 'slot.updated', 'session_slot', id);
          return toAdmin(rows[0]);
        });
      } catch (error) {
        if (isOverlap(error)) {
          throw new AppError(
            409,
            'SLOT_OVERLAP',
            'Another open slot already covers part of that time.',
          );
        }
        if (isLockedSlot(error)) {
          throw new AppError(
            409,
            'SLOT_LOCKED',
            'A slot with a hold or a booking cannot be edited. Cancel it instead.',
          );
        }
        throw error;
      }
    },

    /**
     * Cancels a slot. Unpaid holds end. A paid booking stays PAID, its payment is flagged for a
     * refund (listed under refunds due until the refund is recorded) and its room is removed.
     */
    async cancel(id: string, reason: string): Promise<AdminSlot & { refundsDue: number }> {
      const result = await prisma.$transaction(async (tx) => {
        const found = await tx.$queryRaw<SlotRow[]>`
          SELECT id, title, description, starts_at, ends_at, duration_minutes, price_paise,
                 status::text AS status, cancel_reason
          FROM session_slots WHERE id = ${id}::uuid FOR UPDATE`;
        const slot = found[0];
        if (!slot) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
        if (slot.status === 'CANCELLED') return { slot: toAdmin(slot), refunds: 0 };

        const cancelled = await tx.$queryRaw<SlotRow[]>`
          UPDATE session_slots SET status = 'CANCELLED', cancelled_at = now(),
            cancel_reason = ${reason === '' ? null : reason}, updated_at = now()
          WHERE id = ${id}::uuid
          RETURNING id, title, description, starts_at, ends_at, duration_minutes, price_paise,
                    status::text AS status, cancel_reason`;
        await tx.$executeRaw`
          UPDATE orders SET status = 'EXPIRED', expired_at = now(), updated_at = now()
          WHERE slot_id = ${id}::uuid AND status = 'CREATED'`;
        const paid = await tx.$queryRaw<{ order_id: string; payment_id: string }[]>`
          SELECT id AS order_id, paid_payment_id AS payment_id FROM orders
          WHERE slot_id = ${id}::uuid AND status = 'PAID'`;
        for (const order of paid) {
          await flagRefund(tx, order.payment_id, order.order_id, 'SLOT_CANCELLED_AFTER_PAYMENT');
        }
        await tx.$executeRaw`
          UPDATE video_rooms SET status = 'DELETE_PENDING', attempts = 0, next_attempt_at = now(), updated_at = now()
          WHERE status IN ('PENDING', 'READY', 'FAILED')
            AND order_id IN (SELECT id FROM orders WHERE slot_id = ${id}::uuid)`;
        await audit(tx, 'ADMIN', 'slot.cancelled', 'session_slot', id, {
          paidBookings: paid.length,
        });
        if (paid.length > 0) {
          await raiseAlert(
            tx,
            'SLOT_CANCELLED_REFUNDS_DUE',
            'session_slot',
            id,
            `You cancelled a slot with ${String(paid.length)} paid booking(s). Refund them (see refunds due).`,
          );
        }
        return { slot: toAdmin(cancelled[0] as SlotRow), refunds: paid.length };
      });
      if (result.refunds > 0) {
        deps.logger.warn(
          { slotId: id, refunds: result.refunds },
          'slot cancelled with refunds due',
        );
      }
      deps.onRoomWork?.();
      return { ...result.slot, refundsDue: result.refunds };
    },
  };
}

export type SlotsService = ReturnType<typeof createSlotsService>;
