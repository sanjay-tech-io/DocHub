/**
 * Parallel booking and payment tests on a REAL Postgres with several connections.
 *
 * PGlite has one connection, so it cannot interleave two requests. These tests can: they run on
 * TEST_DATABASE_URL, a separate Supabase project that holds nothing worth keeping (they empty its
 * tables). They are skipped when it is not set, and refuse to run when it points at the same
 * database as DATABASE_URL or DIRECT_URL.
 *
 * One-off setup: apply the migrations to the test database,
 *   DIRECT_URL=<TEST_DATABASE_URL> npm run db:migrate
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadDotEnv } from '../src/config/dotenv.js';
import { createPrismaClient } from '../src/lib/db.js';
import { AppError } from '../src/lib/errors.js';
import { createLogger } from '../src/lib/logger.js';
import { createServices, type AppServices } from '../src/services.js';
import { createFakeStorage } from './helpers/storage.js';
import { assertSafeTestDatabase } from './helpers/test-database.js';

loadDotEnv();
const testUrl = process.env['TEST_DATABASE_URL'];
const suite = testUrl ? describe : describe.skip;

suite('parallel bookings on a real database', () => {
  let prisma: ReturnType<typeof createPrismaClient>;
  let services: AppServices;

  beforeAll(async () => {
    const url = testUrl as string;
    // Throws, and so fails the whole suite, if this would touch a database we must keep.
    assertSafeTestDatabase(url, [process.env['DATABASE_URL'], process.env['DIRECT_URL']]);
    // A local server (no TLS) is allowed here and nowhere else; remote hosts stay verified.
    prisma = createPrismaClient(url, process.env['DATABASE_CA_PATH'], {
      allowPlaintextLoopback: true,
    });
    const present = await prisma.$queryRaw<{ t: string | null }[]>`
      SELECT to_regclass('public.session_slots')::text AS t`;
    if (!present[0]?.t) {
      throw new Error(
        'The test database has no session_slots table. Run: DIRECT_URL=<TEST_DATABASE_URL> npm run db:migrate',
      );
    }
    services = createServices({
      prisma,
      storage: createFakeStorage(),
      logger: createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' }),
      env: {
        ADMIN_PASSWORD_HASH: 'unused',
        SESSION_SECRET: 's'.repeat(40),
        MAX_UPLOAD_BYTES: 1024,
        SOFFICE_PATH: 'soffice',
        ORDER_TOKEN_SECRET: 'o'.repeat(40),
        SESSION_MIN_LEAD_MINUTES: 30,
        SESSION_HOLD_MINUTES: 10,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE session_slots, documents, seller_alerts CASCADE`;
  });

  async function newSlot(): Promise<string> {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO session_slots (title, starts_at, ends_at, duration_minutes, price_paise)
      VALUES ('Parallel', now() + interval '2 days', now() + interval '2 days 30 minutes', 30, 50000)
      RETURNING id`;
    return (rows[0] as { id: string }).id;
  }

  const attempt = (slotId: string, email: string, key = randomUUID()) =>
    services.bookings.createOrder({ slotId, email, idempotencyKey: key }).then(
      (order) => ({ ok: true as const, order }),
      (error: unknown) => ({
        ok: false as const,
        code: error instanceof AppError ? error.code : String(error),
      }),
    );

  const pay = (orderId: string, paymentId: string) =>
    services.orders.fulfil(
      orderId,
      {
        providerPaymentId: paymentId,
        amountPaise: 50_000,
        currency: 'INR',
        capturedAt: new Date(),
      },
      'SYSTEM',
    );

  const active = async (slotId: string): Promise<number> =>
    Number(
      (
        await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM orders WHERE slot_id = ${slotId}::uuid AND status IN ('CREATED', 'PAID')`
      )[0]?.n,
    );

  it('gives one slot to exactly one of ten buyers who click at the same moment', async () => {
    const slotId = await newSlot();
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => attempt(slotId, `buyer${String(i)}@example.com`)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const refused = results.flatMap((r) => (r.ok ? [] : [r.code]));
    expect(refused.every((code) => code === 'SLOT_TAKEN')).toBe(true);
    expect(await active(slotId)).toBe(1);
  });

  it('turns parallel double clicks with one key into one order', async () => {
    const slotId = await newSlot();
    const key = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => attempt(slotId, 'same@example.com', key)),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    const ids = new Set(results.map((r) => (r.ok ? r.order.orderId : '')));
    expect(ids.size).toBe(1);
    expect(await active(slotId)).toBe(1);
  });

  it('pays an order once however many confirmations arrive together', async () => {
    const slotId = await newSlot();
    const first = await attempt(slotId, 'a@example.com');
    if (!first.ok) throw new Error('booking failed');
    const outcomes = await Promise.all(
      Array.from({ length: 6 }, () => pay(first.order.orderId, 'pay_same')),
    );
    expect(outcomes.filter((o) => o.result === 'PAID')).toHaveLength(1);
    expect(outcomes.filter((o) => o.result === 'ALREADY_PAID')).toHaveLength(5);
    expect(await prisma.$queryRaw`SELECT 1 FROM payments`).toHaveLength(1);
    expect(await prisma.$queryRaw`SELECT 1 FROM video_rooms`).toHaveLength(1);
  });

  it('keeps one payment and flags the other when two different payments race for one order', async () => {
    const slotId = await newSlot();
    const first = await attempt(slotId, 'a@example.com');
    if (!first.ok) throw new Error('booking failed');
    const outcomes = await Promise.all([
      pay(first.order.orderId, 'pay_one'),
      pay(first.order.orderId, 'pay_two'),
    ]);
    expect(outcomes.map((o) => o.result).sort()).toEqual(['NEEDS_REFUND', 'PAID']);
    const flagged = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM payments WHERE needs_refund`;
    expect(Number(flagged[0]?.n)).toBe(1);
  });

  it('never gives a slot to both a late payer and a new buyer', async () => {
    for (let round = 0; round < 5; round++) {
      const slotId = await newSlot();
      const late = await attempt(slotId, `late${String(round)}@example.com`);
      if (!late.ok) throw new Error('booking failed');
      await prisma.$executeRaw`ALTER TABLE orders DISABLE TRIGGER orders_guard`;
      await prisma.$executeRaw`
        UPDATE orders SET hold_expires_at = now() - interval '1 minute' WHERE id = ${late.order.orderId}::uuid`;
      await prisma.$executeRaw`ALTER TABLE orders ENABLE TRIGGER orders_guard`;

      const [payment, buyer] = await Promise.all([
        pay(late.order.orderId, `pay_late_${String(round)}`),
        attempt(slotId, `new${String(round)}@example.com`),
      ]);
      // Whichever got there first holds the slot; the other is refused, never both.
      expect(await active(slotId)).toBe(1);
      if (payment.result === 'PAID') expect(buyer.ok).toBe(false);
      else expect(payment).toMatchObject({ result: 'NEEDS_REFUND', reason: 'SLOT_TAKEN' });
      await prisma.$executeRaw`TRUNCATE session_slots, documents, seller_alerts CASCADE`;
    }
  });
});
