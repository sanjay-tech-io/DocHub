import type { FastifyBaseLogger } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { scrub } from '../../lib/scrub.js';
import { raiseAlert } from '../orders/fulfil.js';
import { VideoProviderError, type VideoProvider } from '../video/provider.js';

export const MAX_ROOM_ATTEMPTS = 12;
/** Wait before attempt n+1, in seconds. The last value repeats. */
export const BACKOFF_SECONDS = [10, 30, 60, 120, 300];
/** A claimed job is hidden this long; if the worker dies, the job comes back by itself. */
const LEASE_SECONDS = 60;
const POLL_MS = 15_000;
const ROOM_SIZE = 2;

export const backoffSeconds = (attempt: number): number =>
  BACKOFF_SECONDS[Math.min(Math.max(attempt, 1), BACKOFF_SECONDS.length) - 1] as number;

export type RoomOutcome = 'idle' | 'created' | 'deleted' | 'retry' | 'failed' | 'skipped';

export interface RoomWorkerDeps {
  prisma: PrismaClient;
  video: VideoProvider;
  logger: FastifyBaseLogger;
  joinEarlyMinutes: number;
  pollMs?: number;
}

interface Job {
  id: string;
  order_id: string;
  room_name: string;
  status: 'PENDING' | 'DELETE_PENDING';
  attempts: number;
  expires_at: Date;
}

interface Context {
  order_status: string;
  slot_status: string;
  starts_at: Date;
  ends_at: Date;
  now: Date;
}

/**
 * Makes and removes video rooms outside any payment transaction. A failure only delays the room:
 * the booking is already paid. Jobs are claimed with SKIP LOCKED and a lease, so two instances
 * never do the same job and a crashed one is covered by the lease running out.
 */
export function createRoomWorker(deps: RoomWorkerDeps) {
  const { prisma, video, logger } = deps;
  let running = false;
  // Read through a function: inside the loop TypeScript would otherwise treat `running` as constant.
  const isRunning = (): boolean => running;
  let timer: NodeJS.Timeout | undefined;
  // A holder object, so the closures below are not narrowed to "never set".
  const sleeper: { wake?: () => void } = {};
  let loopDone: Promise<void> = Promise.resolve();

  async function maintenance(): Promise<void> {
    // Holds that ran out: free the slot. (Order creation also does this lazily, per slot.)
    await prisma.$executeRaw`
      UPDATE orders SET status = 'EXPIRED', expired_at = now(), updated_at = now()
      WHERE slot_id IS NOT NULL AND status = 'CREATED' AND hold_expires_at <= now()`;
    // Rooms past their end go away. The provider also drops them; this keeps our rows honest.
    await prisma.$executeRaw`
      UPDATE video_rooms SET status = 'DELETE_PENDING', attempts = 0, next_attempt_at = now(), updated_at = now()
      WHERE status = 'READY' AND expires_at <= now()`;
    // A paid session is about to start and there is still no room: tell the seller, once.
    const late = await prisma.$executeRaw`
      INSERT INTO seller_alerts (kind, entity_type, entity_id, message)
      SELECT 'ROOM_NOT_READY', 'order', o.id,
             'A paid session starts soon and its video room is not ready. Check the booking.'
      FROM video_rooms r
      JOIN orders o ON o.id = r.order_id
      JOIN session_slots s ON s.id = o.slot_id
      WHERE r.status IN ('PENDING', 'FAILED') AND o.status = 'PAID' AND s.status = 'OPEN'
        AND s.starts_at - make_interval(mins => ${deps.joinEarlyMinutes}) <= now()
        AND s.ends_at > now()
      ON CONFLICT (kind, entity_id) DO NOTHING`;
    if (late > 0) logger.error({ count: late }, 'paid session without a ready video room');
  }

  async function claim(): Promise<Job | undefined> {
    const rows = await prisma.$queryRaw<Job[]>`
      WITH next AS (
        SELECT id FROM video_rooms
        WHERE status IN ('PENDING', 'DELETE_PENDING') AND next_attempt_at <= now()
        ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE video_rooms r SET attempts = r.attempts + 1,
        next_attempt_at = now() + make_interval(secs => ${LEASE_SECONDS}), updated_at = now()
      FROM next WHERE r.id = next.id
      RETURNING r.id, r.order_id, r.room_name, r.status::text AS status, r.attempts, r.expires_at`;
    return rows[0];
  }

  async function context(orderId: string): Promise<Context | undefined> {
    const rows = await prisma.$queryRaw<Context[]>`
      SELECT o.status::text AS order_status, s.status::text AS slot_status, s.starts_at, s.ends_at, now() AS now
      FROM orders o JOIN session_slots s ON s.id = o.slot_id WHERE o.id = ${orderId}::uuid`;
    return rows[0];
  }

  function reasonOf(error: unknown): { text: string; retryable: boolean } {
    const text = scrub(error instanceof Error ? error.message : String(error)).slice(0, 300);
    return { text, retryable: error instanceof VideoProviderError ? error.retryable : true };
  }

  async function failCreate(job: Job, error: unknown): Promise<RoomOutcome> {
    const { text, retryable } = reasonOf(error);
    if (!retryable || job.attempts >= MAX_ROOM_ATTEMPTS) {
      await prisma.$transaction(async (tx) => {
        const changed = await tx.$executeRaw`
          UPDATE video_rooms SET status = 'FAILED', last_error = ${text}, updated_at = now()
          WHERE id = ${job.id}::uuid AND status = 'PENDING'`;
        if (changed > 0) {
          await raiseAlert(
            tx,
            'ROOM_CREATION_FAILED',
            'order',
            job.order_id,
            'The video room for a paid session could not be created. Retry it from the booking.',
          );
        }
      });
      logger.error(
        { orderId: job.order_id, attempts: job.attempts },
        'video room creation gave up',
      );
      return 'failed';
    }
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE video_rooms SET last_error = ${text}, updated_at = now(),
          next_attempt_at = now() + make_interval(secs => ${backoffSeconds(job.attempts)})
        WHERE id = ${job.id}::uuid AND status = 'PENDING'`;
      if (job.attempts === 5) {
        await raiseAlert(
          tx,
          'ROOM_CREATION_FAILING',
          'order',
          job.order_id,
          'Creating a video room keeps failing. It will keep retrying.',
        );
      }
    });
    logger.warn(
      { orderId: job.order_id, attempts: job.attempts },
      'video room creation failed, will retry',
    );
    return 'retry';
  }

  async function create(job: Job): Promise<RoomOutcome> {
    const ctx = await context(job.order_id);
    if (!ctx || ctx.order_status !== 'PAID' || ctx.slot_status !== 'OPEN') {
      // Refunded or cancelled in the meantime: no room is needed.
      await prisma.$executeRaw`
        UPDATE video_rooms SET status = 'DELETED', updated_at = now() WHERE id = ${job.id}::uuid AND status = 'PENDING'`;
      return 'skipped';
    }
    if (ctx.now >= ctx.ends_at) {
      return failCreate(
        { ...job, attempts: MAX_ROOM_ATTEMPTS },
        new VideoProviderError('the session ended before a room could be made', false),
      );
    }
    try {
      const room = await video.createRoom({
        name: job.room_name,
        notBefore: new Date(ctx.starts_at.getTime() - deps.joinEarlyMinutes * 60_000),
        expiresAt: job.expires_at,
        maxParticipants: ROOM_SIZE,
      });
      const marked = await prisma.$executeRaw`
        UPDATE video_rooms SET status = 'READY', room_url = ${room.url}, last_error = NULL,
          next_attempt_at = now(), updated_at = now()
        WHERE id = ${job.id}::uuid AND status = 'PENDING'`;
      if (marked === 0) {
        // A refund or cancellation arrived while the provider was working. Remove what we made.
        await video.deleteRoom(job.room_name);
        await prisma.$executeRaw`
          UPDATE video_rooms SET status = 'DELETED', updated_at = now()
          WHERE id = ${job.id}::uuid AND status = 'DELETE_PENDING'`;
        return 'deleted';
      }
      return 'created';
    } catch (error) {
      return failCreate(job, error);
    }
  }

  async function remove(job: Job): Promise<RoomOutcome> {
    try {
      await video.deleteRoom(job.room_name);
      await prisma.$executeRaw`
        UPDATE video_rooms SET status = 'DELETED', room_url = NULL, last_error = NULL, updated_at = now()
        WHERE id = ${job.id}::uuid AND status = 'DELETE_PENDING'`;
      return 'deleted';
    } catch (error) {
      const { text } = reasonOf(error);
      // After the room's own expiry the provider has dropped it, so there is nothing left to do.
      if (job.expires_at.getTime() < Date.now() - 60 * 60_000) {
        await prisma.$executeRaw`
          UPDATE video_rooms SET status = 'DELETED', last_error = ${text}, updated_at = now()
          WHERE id = ${job.id}::uuid AND status = 'DELETE_PENDING'`;
        return 'deleted';
      }
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          UPDATE video_rooms SET last_error = ${text}, updated_at = now(),
            next_attempt_at = now() + make_interval(secs => ${backoffSeconds(job.attempts)})
          WHERE id = ${job.id}::uuid AND status = 'DELETE_PENDING'`;
        if (job.attempts === 8) {
          await raiseAlert(
            tx,
            'ROOM_DELETE_FAILING',
            'order',
            job.order_id,
            'A refunded or cancelled session still has a video room that could not be removed. It keeps retrying.',
          );
        }
      });
      return 'retry';
    }
  }

  async function runOnce(): Promise<RoomOutcome> {
    await maintenance();
    const job = await claim();
    if (!job) return 'idle';
    return job.status === 'PENDING' ? create(job) : remove(job);
  }

  async function loop(): Promise<void> {
    while (isRunning()) {
      try {
        let outcome: RoomOutcome;
        do {
          outcome = await runOnce();
        } while (isRunning() && outcome !== 'idle');
      } catch (error) {
        logger.error({ err: error }, 'room worker tick failed');
      }
      if (!isRunning()) break;
      await new Promise<void>((resolve) => {
        sleeper.wake = resolve;
        timer = setTimeout(resolve, deps.pollMs ?? POLL_MS);
      });
      delete sleeper.wake;
    }
  }

  return {
    runOnce,
    start(): void {
      if (running) return;
      running = true;
      loopDone = loop();
    },
    wake(): void {
      if (running && sleeper.wake) {
        if (timer) clearTimeout(timer);
        sleeper.wake();
      }
    },
    async stop(): Promise<void> {
      running = false;
      if (timer) clearTimeout(timer);
      sleeper.wake?.();
      await loopDone;
    },
  };
}

export type RoomWorker = ReturnType<typeof createRoomWorker>;
