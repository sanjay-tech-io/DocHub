import { createHash, randomUUID } from 'node:crypto';
import type {
  AdminBooking,
  Booking,
  BookingState,
  CreatedSessionOrder,
  JoinResponse,
  RefundDue,
  SellerAlert,
} from '@docstore/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { scrub } from '../../lib/scrub.js';
import { deriveOrderToken, hashOrderToken, orderTokenMatches } from '../../lib/order-token.js';
import { VideoProviderError, type VideoProvider } from '../video/provider.js';
import { decodeCursor, encodeCursor, isUniqueViolation } from './common.js';

export const MAX_ACTIVE_HOLDS_PER_EMAIL = 2;

export interface BookingsServiceDeps {
  prisma: PrismaClient;
  logger: FastifyBaseLogger;
  video: VideoProvider;
  orderTokenSecret: string;
  holdMinutes: number;
  minLeadMinutes: number;
  joinEarlyMinutes: number;
  /** Wakes the room worker when something needs doing now. */
  onRoomWork?: () => void;
}

interface BookingRow {
  id: string;
  access_token_hash: string | null;
  amount_paise: number;
  hold_expires_at: Date | null;
  slot_id: string;
  title: string;
  starts_at: Date;
  ends_at: Date;
  duration_minutes: number;
  slot_status: 'OPEN' | 'CANCELLED';
  state: BookingState;
  room_status: string | null;
  room_name: string | null;
  now: Date;
}

export function createBookingsService(deps: BookingsServiceDeps) {
  const { prisma } = deps;
  const early = deps.joinEarlyMinutes * 60_000;

  /** One query for everything a booking view needs: order, slot and room together. */
  async function loadBooking(client: Pick<PrismaClient, '$queryRaw'>, orderId: string) {
    const rows = await client.$queryRaw<BookingRow[]>`
      SELECT o.id, o.access_token_hash, o.amount_paise, o.hold_expires_at,
             s.id AS slot_id, s.title, s.starts_at, s.ends_at, s.duration_minutes,
             s.status::text AS slot_status,
             CASE
               WHEN o.status = 'PAID' AND s.status = 'CANCELLED' THEN 'CANCELLED'
               WHEN o.status = 'PAID' THEN 'CONFIRMED'
               WHEN o.status = 'REFUNDED' THEN 'REFUNDED'
               WHEN o.status = 'EXPIRED' AND EXISTS (
                 SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.needs_refund) THEN 'REFUND_DUE'
               WHEN o.status = 'CREATED' AND o.hold_expires_at > now() THEN 'HELD'
               ELSE 'EXPIRED'
             END AS state,
             r.status::text AS room_status, r.room_name, now() AS now
      FROM orders o
      JOIN session_slots s ON s.id = o.slot_id
      LEFT JOIN video_rooms r ON r.order_id = o.id
      WHERE o.id = ${orderId}::uuid`;
    return rows[0];
  }

  function toBooking(row: BookingRow): Booking {
    const opens = new Date(row.starts_at.getTime() - early);
    const inWindow = row.now >= opens && row.now <= row.ends_at;
    return {
      orderId: row.id,
      state: row.state,
      amountPaise: row.amount_paise,
      holdExpiresAt: row.state === 'HELD' ? (row.hold_expires_at?.toISOString() ?? null) : null,
      slot: {
        id: row.slot_id,
        title: row.title,
        startsAt: row.starts_at.toISOString(),
        endsAt: row.ends_at.toISOString(),
        durationMinutes: row.duration_minutes,
      },
      roomReady: row.room_status === 'READY',
      joinOpensAt: opens.toISOString(),
      canJoinNow: row.state === 'CONFIRMED' && row.room_status === 'READY' && inWindow,
    };
  }

  async function replay(key: string, requestHash: string): Promise<CreatedSessionOrder | null> {
    const found = await prisma.$queryRaw<{ id: string; request_hash: string }[]>`
      SELECT id, request_hash FROM orders WHERE idempotency_key = ${key}::uuid`;
    const order = found[0];
    if (!order) return null;
    if (order.request_hash !== requestHash) {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'That key was already used for a different request. Start the booking again.',
      );
    }
    const row = await loadBooking(prisma, order.id);
    if (!row) return null;
    return { ...toBooking(row), accessToken: deriveOrderToken(deps.orderTokenSecret, order.id) };
  }

  /** Checks the token without revealing whether the order exists. */
  async function authorise(orderId: string, token: unknown): Promise<BookingRow> {
    const row = await loadBooking(prisma, orderId);
    if (!row || !orderTokenMatches(token, row.access_token_hash)) {
      throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
    }
    return row;
  }

  async function issueJoin(row: BookingRow, role: 'buyer' | 'seller'): Promise<JoinResponse> {
    if (row.state === 'REFUNDED') {
      throw new AppError(403, 'BOOKING_REFUNDED', 'This booking was refunded.');
    }
    if (row.state === 'CANCELLED') {
      throw new AppError(409, 'SESSION_CANCELLED', 'This session was cancelled.');
    }
    if (row.state !== 'CONFIRMED') {
      throw new AppError(403, 'NOT_PAID', 'This booking is not paid.');
    }
    const opens = new Date(row.starts_at.getTime() - early);
    if (row.now < opens) {
      throw new AppError(403, 'TOO_EARLY', `The session opens at ${opens.toISOString()}.`);
    }
    if (row.now > row.ends_at) {
      throw new AppError(403, 'SESSION_ENDED', 'This session has ended.');
    }
    if (row.room_status !== 'READY' || !row.room_name) {
      deps.onRoomWork?.();
      throw new AppError(
        503,
        'ROOM_NOT_READY',
        'The video room is not ready yet. Try again in a moment.',
      );
    }
    try {
      const token = await deps.video.createMeetingToken({
        roomName: row.room_name,
        role,
        notBefore: opens,
        expiresAt: row.ends_at,
      });
      const room = await prisma.$queryRaw<{ room_url: string }[]>`
        SELECT room_url FROM video_rooms WHERE room_name = ${row.room_name} AND status = 'READY'`;
      const roomUrl = room[0]?.room_url;
      if (!roomUrl) {
        throw new AppError(
          503,
          'ROOM_NOT_READY',
          'The video room is not ready yet. Try again in a moment.',
        );
      }
      return { roomUrl, token, expiresAt: row.ends_at.toISOString() };
    } catch (error) {
      if (error instanceof AppError) throw error;
      deps.logger.error(
        { err: error instanceof VideoProviderError ? new Error(scrub(error.message)) : error },
        'meeting token failed',
      );
      throw new AppError(
        502,
        'VIDEO_UNAVAILABLE',
        'The video service is unavailable. Try again shortly.',
      );
    }
  }

  return {
    /**
     * Holds a slot for a buyer. The slot row is locked first, so two buyers are served one after
     * the other; the unique index on orders is the backstop if anything ever skips the lock.
     */
    async createOrder(input: {
      slotId: string;
      email: string;
      idempotencyKey: string;
    }): Promise<CreatedSessionOrder> {
      const email = input.email.trim().toLowerCase();
      const requestHash = createHash('sha256')
        .update(JSON.stringify({ slotId: input.slotId, email }))
        .digest('hex');

      const again = await replay(input.idempotencyKey, requestHash);
      if (again) return again;

      const orderId = randomUUID();
      const token = deriveOrderToken(deps.orderTokenSecret, orderId);
      try {
        await prisma.$transaction(
          async (tx) => {
            const slots = await tx.$queryRaw<
              { status: string; starts_at: Date; price_paise: number; too_soon: boolean }[]
            >`
              SELECT status::text AS status, starts_at, price_paise,
                     starts_at <= now() + make_interval(mins => ${deps.minLeadMinutes}) AS too_soon
              FROM session_slots WHERE id = ${input.slotId}::uuid FOR UPDATE`;
            const slot = slots[0];
            if (!slot || slot.status !== 'OPEN') {
              throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
            }

            // Another request with the same key may have finished while we waited for the lock.
            const dup = await tx.$queryRaw<{ one: number }[]>`
              SELECT 1 AS one FROM orders WHERE idempotency_key = ${input.idempotencyKey}::uuid`;
            if (dup[0]) throw new AppError(409, 'RETRY', 'Repeat the request.');

            if (slot.too_soon) {
              throw new AppError(
                409,
                'SLOT_TOO_SOON',
                'This slot starts too soon to be booked, or has already started.',
              );
            }
            // Holds that ran out free the slot right here, without waiting for the sweeper.
            await tx.$executeRaw`
              UPDATE orders SET status = 'EXPIRED', expired_at = now(), updated_at = now()
              WHERE slot_id = ${input.slotId}::uuid AND status = 'CREATED' AND hold_expires_at <= now()`;
            const taken = await tx.$queryRaw<{ one: number }[]>`
              SELECT 1 AS one FROM orders WHERE slot_id = ${input.slotId}::uuid
                AND status IN ('CREATED', 'PAID') LIMIT 1`;
            if (taken[0]) {
              throw new AppError(
                409,
                'SLOT_TAKEN',
                'Someone else has just booked or is booking this slot.',
              );
            }
            const holds = await tx.$queryRaw<{ count: bigint }[]>`
              SELECT count(*) AS count FROM orders
              WHERE buyer_email = ${email} AND slot_id IS NOT NULL
                AND status = 'CREATED' AND hold_expires_at > now()`;
            if (Number(holds[0]?.count ?? 0) >= MAX_ACTIVE_HOLDS_PER_EMAIL) {
              throw new AppError(
                429,
                'TOO_MANY_HOLDS',
                'You already hold the maximum number of slots. Pay for one or wait for a hold to end.',
              );
            }
            // The price is the slot's, read here. Nothing from the client sets it.
            await tx.$executeRaw`
              INSERT INTO orders (id, slot_id, slot_starts_at, hold_expires_at, access_token_hash,
                                  buyer_email, amount_paise, idempotency_key, request_hash)
              VALUES (${orderId}::uuid, ${input.slotId}::uuid, ${slot.starts_at},
                      LEAST(now() + make_interval(mins => ${deps.holdMinutes}), ${slot.starts_at}::timestamptz),
                      ${hashOrderToken(token)}, ${email}, ${slot.price_paise},
                      ${input.idempotencyKey}::uuid, ${requestHash})`;
          },
          { timeout: 15_000, maxWait: 10_000 },
        );
      } catch (error) {
        if (error instanceof AppError && error.code === 'RETRY') {
          const replayed = await replay(input.idempotencyKey, requestHash);
          if (replayed) return replayed;
        }
        if (isUniqueViolation(error, 'idempotency_key')) {
          const replayed = await replay(input.idempotencyKey, requestHash);
          if (replayed) return replayed;
        }
        if (isUniqueViolation(error, 'orders_one_active_per_slot_idx')) {
          throw new AppError(
            409,
            'SLOT_TAKEN',
            'Someone else has just booked or is booking this slot.',
          );
        }
        throw error;
      }
      const row = await loadBooking(prisma, orderId);
      if (!row) throw new Error('order vanished after creation');
      return { ...toBooking(row), accessToken: token };
    },

    async status(orderId: string, token: unknown): Promise<Booking> {
      return toBooking(await authorise(orderId, token));
    },

    async joinAsBuyer(orderId: string, token: unknown): Promise<JoinResponse> {
      return issueJoin(await authorise(orderId, token), 'buyer');
    },

    async joinAsSeller(orderId: string): Promise<JoinResponse> {
      const row = await loadBooking(prisma, orderId);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      return issueJoin(row, 'seller');
    },

    /** Seller's list. Buyer emails are shown here only, behind the admin login. */
    async listBookings(
      when: 'upcoming' | 'past',
      limit: number,
      cursor?: string,
    ): Promise<{ items: AdminBooking[]; nextCursor: string | null }> {
      const after = decodeCursor(cursor);
      const upcoming = when === 'upcoming';
      const rows = await prisma.$queryRaw<
        (BookingRow & { buyer_email: string; paid_at: Date | null })[]
      >`
        SELECT o.id, o.buyer_email, o.amount_paise, o.paid_at, o.hold_expires_at,
               s.id AS slot_id, s.title, s.starts_at, s.ends_at, s.duration_minutes,
               s.status::text AS slot_status,
               CASE WHEN o.status = 'REFUNDED' THEN 'REFUNDED'
                    WHEN s.status = 'CANCELLED' THEN 'CANCELLED' ELSE 'CONFIRMED' END AS state,
               r.status::text AS room_status, r.room_name, o.access_token_hash, now() AS now
        FROM orders o
        JOIN session_slots s ON s.id = o.slot_id
        LEFT JOIN video_rooms r ON r.order_id = o.id
        WHERE o.status IN ('PAID', 'REFUNDED')
          AND (CASE WHEN ${upcoming} THEN s.ends_at > now() ELSE s.ends_at <= now() END)
          AND (${after?.at ?? null}::timestamptz IS NULL
               OR (CASE WHEN ${upcoming}
                        THEN (s.starts_at, o.id) > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid)
                        ELSE (s.starts_at, o.id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid) END))
        ORDER BY
          CASE WHEN ${upcoming} THEN s.starts_at END ASC, CASE WHEN ${upcoming} THEN o.id END ASC,
          CASE WHEN NOT ${upcoming} THEN s.starts_at END DESC, CASE WHEN NOT ${upcoming} THEN o.id END DESC
        LIMIT ${limit + 1}`;
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page.map((row) => ({
          orderId: row.id,
          state: row.state,
          buyerEmail: row.buyer_email,
          amountPaise: row.amount_paise,
          paidAt: row.paid_at?.toISOString() ?? null,
          roomStatus: row.room_status as AdminBooking['roomStatus'],
          slot: toBooking(row).slot,
        })),
        nextCursor: rows.length > limit && last ? encodeCursor(last.starts_at, last.id) : null,
      };
    },

    /** Every captured payment the seller still has to refund. Gone once the refund is recorded. */
    async refundsDue(): Promise<{ items: RefundDue[]; totalPaise: number }> {
      const rows = await prisma.$queryRaw<
        {
          payment_id: string;
          order_id: string;
          buyer_email: string;
          remaining: number;
          refund_reason: string;
          title: string | null;
          starts_at: Date | null;
          created_at: Date;
        }[]
      >`
        SELECT p.id AS payment_id, p.order_id, o.buyer_email,
               p.amount_paise - p.amount_refunded_paise AS remaining,
               COALESCE(p.refund_reason, 'UNKNOWN') AS refund_reason,
               s.title, s.starts_at, p.created_at
        FROM payments p
        JOIN orders o ON o.id = p.order_id
        LEFT JOIN session_slots s ON s.id = o.slot_id
        WHERE p.needs_refund AND p.status = 'CAPTURED'
        ORDER BY p.created_at
        LIMIT 500`;
      const items = rows.map((row) => ({
        paymentId: row.payment_id,
        orderId: row.order_id,
        buyerEmail: row.buyer_email,
        amountPaise: row.remaining,
        reason: row.refund_reason,
        slotTitle: row.title,
        slotStartsAt: row.starts_at?.toISOString() ?? null,
        since: row.created_at.toISOString(),
      }));
      return { items, totalPaise: items.reduce((sum, item) => sum + item.amountPaise, 0) };
    },

    async alerts(): Promise<SellerAlert[]> {
      const rows = await prisma.$queryRaw<
        {
          id: string;
          kind: string;
          entity_type: string;
          entity_id: string;
          message: string;
          created_at: Date;
        }[]
      >`
        SELECT id, kind, entity_type, entity_id, message, created_at FROM seller_alerts
        WHERE acknowledged_at IS NULL ORDER BY created_at DESC LIMIT 100`;
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        entityType: row.entity_type,
        entityId: row.entity_id,
        message: row.message,
        createdAt: row.created_at.toISOString(),
      }));
    },

    async acknowledgeAlert(id: string): Promise<void> {
      const changed = await prisma.$executeRaw`
        UPDATE seller_alerts SET acknowledged_at = now() WHERE id = ${id}::uuid AND acknowledged_at IS NULL`;
      if (changed === 0) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
    },

    /** Puts a failed room back in the queue. */
    async retryRoom(orderId: string): Promise<void> {
      const changed = await prisma.$executeRaw`
        UPDATE video_rooms SET status = 'PENDING', attempts = 0, next_attempt_at = now(),
               last_error = NULL, updated_at = now()
        WHERE order_id = ${orderId}::uuid AND status = 'FAILED'
          AND EXISTS (SELECT 1 FROM orders o JOIN session_slots s ON s.id = o.slot_id
                      WHERE o.id = ${orderId}::uuid AND o.status = 'PAID' AND s.status = 'OPEN'
                        AND s.ends_at > now())`;
      if (changed === 0) {
        throw new AppError(
          409,
          'NOT_RETRYABLE',
          'This booking has no failed room that can be retried.',
        );
      }
      deps.onRoomWork?.();
    },
  };
}

export type BookingsService = ReturnType<typeof createBookingsService>;
