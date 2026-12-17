import { randomUUID } from 'node:crypto';
import type {
  AdminSlot,
  Booking,
  CreatedSessionOrder,
  JoinResponse,
  RefundDueList,
} from '@docstore/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerDevPaymentStub } from '../src/modules/orders/dev.routes.js';
import { MAX_ROOM_ATTEMPTS } from '../src/modules/sessions/rooms.worker.js';
import { startTestDatabase, type TestDatabase } from './helpers/db.js';
import { createHarness, type Harness, type Session } from './helpers/harness.js';

let db: TestDatabase;
let h: Harness;
let admin: Session;

beforeAll(async () => {
  db = await startTestDatabase();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.pg.exec(
    'TRUNCATE session_slots, documents, uploads, admin_sessions, seller_alerts CASCADE',
  );
  h = await createHarness(db, { stub: true });
  admin = await h.login();
});

// --- helpers ---------------------------------------------------------------------------

const inMinutes = (minutes: number): string =>
  new Date(Date.now() + minutes * 60_000).toISOString();
let counter = 0;

async function newSlot(
  startInMinutes = 120,
  extra: { durationMinutes?: number; pricePaise?: number; title?: string } = {},
): Promise<AdminSlot> {
  // Each call lands in its own 4 hour window, so slots never overlap by accident.
  const response = await h.admin(admin, 'POST', '/admin/slots', {
    title: extra.title ?? 'Career call',
    description: 'One to one',
    startsAt: inMinutes(startInMinutes + counter++ * 240),
    durationMinutes: extra.durationMinutes ?? 30,
    pricePaise: extra.pricePaise ?? 50_000,
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<AdminSlot>();
}

function book(
  slotId: string,
  email = 'buyer@example.com',
  key: string | null = randomUUID(),
  extra: object = {},
) {
  return h.app.inject({
    method: 'POST',
    url: '/sessions/orders',
    headers: key === null ? {} : { 'idempotency-key': key },
    payload: { slotId, email, ...extra },
  });
}

async function bookOk(slotId: string, email = 'buyer@example.com'): Promise<CreatedSessionOrder> {
  const response = await book(slotId, email);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<CreatedSessionOrder>();
}

const asBuyer = (
  order: { orderId: string; accessToken: string },
  method: 'GET' | 'POST',
  suffix = '',
) =>
  h.app.inject({
    method,
    url: `/sessions/orders/${order.orderId}${suffix}`,
    headers: { 'x-order-token': order.accessToken },
  });

const pay = (orderId: string, amountPaise = 50_000, paymentId = `pay_${randomUUID()}`) =>
  h.services.orders.fulfil(
    orderId,
    { providerPaymentId: paymentId, amountPaise, currency: 'INR', capturedAt: new Date() },
    'SYSTEM',
  );

async function sql<T = Record<string, unknown>>(
  query: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await db.pg.query<T>(query, params)).rows;
}

/** Runs a statement with the immutability triggers off, to arrange a state the API cannot reach. */
async function withoutGuards(run: () => Promise<unknown>): Promise<void> {
  await db.pg.exec('ALTER TABLE orders DISABLE TRIGGER orders_guard');
  await db.pg.exec('ALTER TABLE session_slots DISABLE TRIGGER session_slots_guard');
  try {
    await run();
  } finally {
    await db.pg.exec('ALTER TABLE orders ENABLE TRIGGER orders_guard');
    await db.pg.exec('ALTER TABLE session_slots ENABLE TRIGGER session_slots_guard');
  }
}

/** Moves a slot (and the copy on its orders) to a new start, as if time had passed. */
const moveSlot = (slotId: string, startsInMinutes: number) =>
  withoutGuards(async () => {
    const start = inMinutes(startsInMinutes);
    await sql(
      `UPDATE session_slots SET starts_at = $1::timestamptz,
         ends_at = $1::timestamptz + duration_minutes * interval '1 minute' WHERE id = $2`,
      [start, slotId],
    );
    await sql('UPDATE orders SET slot_starts_at = $1::timestamptz WHERE slot_id = $2', [
      start,
      slotId,
    ]);
  });

const expireHold = (orderId: string) =>
  withoutGuards(async () => {
    await sql(`UPDATE orders SET hold_expires_at = now() - interval '1 minute' WHERE id = $1`, [
      orderId,
    ]);
  });

const orderStatus = async (orderId: string): Promise<string> =>
  (
    await sql<{ status: string }>('SELECT status::text AS status FROM orders WHERE id = $1', [
      orderId,
    ])
  )[0]?.status ?? 'missing';

const alertKinds = async (): Promise<string[]> =>
  (await sql<{ kind: string }>('SELECT kind FROM seller_alerts ORDER BY kind')).map(
    (row) => row.kind,
  );

const errorCode = (response: { json: () => unknown }): string =>
  (response.json() as { error: { code: string } }).error.code;

/** A paid booking whose room exists, with the session starting in `startsIn` minutes. */
async function paidWithRoom(startsIn = 5, email = 'buyer@example.com') {
  const slot = await newSlot();
  const order = await bookOk(slot.id, email);
  expect((await pay(order.orderId)).result).toBe('PAID');
  expect(await h.services.roomWorker.runOnce()).toBe('created');
  await moveSlot(slot.id, startsIn);
  return { slot, order };
}

// --- slots -----------------------------------------------------------------------------

describe('seller slots', () => {
  it('creates, lists and validates slots', async () => {
    const slot = await newSlot();
    expect(slot).toMatchObject({
      status: 'OPEN',
      durationMinutes: 30,
      pricePaise: 50_000,
      booking: null,
    });
    const list = (await h.admin(admin, 'GET', '/admin/slots')).json<{ items: AdminSlot[] }>();
    expect(list.items.map((item) => item.id)).toEqual([slot.id]);

    const bad = async (payload: object) =>
      (
        await h.admin(admin, 'POST', '/admin/slots', {
          title: 't',
          description: '',
          startsAt: inMinutes(600),
          durationMinutes: 30,
          pricePaise: 5000,
          ...payload,
        })
      ).statusCode;
    expect(await bad({ startsAt: inMinutes(-60) })).toBe(400);
    expect(await bad({ pricePaise: 99 })).toBe(400);
    expect(await bad({ durationMinutes: 5 })).toBe(400);
    expect(await bad({ durationMinutes: 500 })).toBe(400);
    expect(await bad({ title: '  ' })).toBe(400);
    expect(await bad({ startsAt: 'tomorrow' })).toBe(400);
  });

  it('refuses overlapping slots, allows back to back, and frees a cancelled slot’s time', async () => {
    const start = new Date(Date.now() + 5 * 3_600_000);
    const make = (offsetMin: number) =>
      h.admin(admin, 'POST', '/admin/slots', {
        title: 'x',
        startsAt: new Date(start.getTime() + offsetMin * 60_000).toISOString(),
        durationMinutes: 30,
        pricePaise: 5000,
      });
    const first = await make(0);
    expect(first.statusCode).toBe(200);
    const overlap = await make(15);
    expect(overlap.statusCode).toBe(409);
    expect(errorCode(overlap)).toBe('SLOT_OVERLAP');
    // PGlite's socket server drops the connection after any failed statement (real Postgres does
    // not); one throw-away query lets the pool reconnect before the next request.
    await db.prisma.$queryRaw`SELECT 1`.catch(() => undefined);
    const adjacent = await make(30);
    expect(adjacent.statusCode, adjacent.body).toBe(200);

    await h.admin(admin, 'POST', `/admin/slots/${first.json<AdminSlot>().id}/cancel`, {
      reason: 'ill',
    });
    expect((await make(0)).statusCode).toBe(200); // the cancelled slot's time is free again
  });

  it('is enforced by the database, not only by the service', async () => {
    await newSlot(600);
    await expect(
      sql(`INSERT INTO session_slots (title, starts_at, ends_at, duration_minutes, price_paise)
           SELECT 'rogue', starts_at + interval '5 minutes', ends_at + interval '5 minutes', 30, 5000
           FROM session_slots LIMIT 1`),
    ).rejects.toThrow(/no_overlap/);
  });

  it('edits a free slot, keeps fields not sent, and refuses a held or paid slot', async () => {
    const slot = await newSlot();
    const edited = await h.admin(admin, 'POST', `/admin/slots/${slot.id}`, { pricePaise: 60_000 });
    expect(edited.json<AdminSlot>()).toMatchObject({
      pricePaise: 60_000,
      description: 'One to one',
    });

    const order = await bookOk(slot.id);
    const held = await h.admin(admin, 'POST', `/admin/slots/${slot.id}`, { title: 'new' });
    expect(held.statusCode).toBe(409);
    expect(errorCode(held)).toBe('SLOT_LOCKED');

    await pay(order.orderId, 60_000);
    expect(
      (await h.admin(admin, 'POST', `/admin/slots/${slot.id}`, { title: 'new' })).statusCode,
    ).toBe(409);
    // The database refuses too, whatever the service does.
    await expect(
      sql('UPDATE session_slots SET price_paise = 1000 WHERE id = $1', [slot.id]),
    ).rejects.toThrow(/cannot be edited/);
  });

  it('needs a seller login and a CSRF token', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/admin/slots' })).statusCode).toBe(401);
    const noCsrf = await h.app.inject({
      method: 'POST',
      url: '/admin/slots',
      headers: { cookie: admin.cookie, origin: 'http://localhost:5173' },
      payload: {},
    });
    expect(noCsrf.statusCode).toBe(403);
    for (const url of ['/admin/bookings', '/admin/refunds-due', '/admin/alerts']) {
      expect((await h.app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
    }
  });
});

// --- public list and booking -----------------------------------------------------------

describe('browsing and booking', () => {
  it('lists only open, future, unheld slots, in pages, with a short cache', async () => {
    const a = await newSlot();
    const b = await newSlot();
    const c = await newSlot();
    const cancelled = await newSlot();
    await h.admin(admin, 'POST', `/admin/slots/${cancelled.id}/cancel`, {});
    await bookOk(b.id);

    const first = await h.app.inject('/sessions/slots?limit=1');
    expect(first.headers['cache-control']).toContain('max-age=10');
    const page1 = first.json<{ items: { id: string }[]; nextCursor: string }>();
    expect(page1.items.map((item) => item.id)).toEqual([a.id]);
    const page2 = (await h.app.inject(`/sessions/slots?limit=5&cursor=${page1.nextCursor}`)).json<{
      items: { id: string }[];
      nextCursor: string | null;
    }>();
    expect(page2.items.map((item) => item.id)).toEqual([c.id]);
    expect(page2.nextCursor).toBeNull();
    expect((await h.app.inject('/sessions/slots?cursor=garbage')).statusCode).toBe(400);
    expect(JSON.stringify(page2)).not.toMatch(/email|@/);
    expect((await h.app.inject(`/sessions/slots/${cancelled.id}`)).statusCode).toBe(404);
  });

  it('takes the price from the slot and ignores anything the client sends', async () => {
    const slot = await newSlot(120, { pricePaise: 75_000 });
    const order = (
      await book(slot.id, 'buyer@example.com', randomUUID(), { pricePaise: 100, amountPaise: 100 })
    ).json<CreatedSessionOrder>();
    expect(order.amountPaise).toBe(75_000);
    expect(order.state).toBe('HELD');
    const hold = new Date(order.holdExpiresAt as string).getTime() - Date.now();
    expect(hold).toBeGreaterThan(9 * 60_000);
    expect(hold).toBeLessThanOrEqual(10 * 60_000);
  });

  it('validates the request and demands a UUID idempotency key', async () => {
    const slot = await newSlot();
    expect((await book(slot.id, 'buyer@example.com', null)).statusCode).toBe(400);
    expect((await book(slot.id, 'buyer@example.com', 'not-a-uuid')).statusCode).toBe(400);
    expect((await book(slot.id, 'not-an-email')).statusCode).toBe(400);
    expect((await book('nope')).statusCode).toBe(400);
    expect((await book(randomUUID())).statusCode).toBe(404);
  });

  it('replays an idempotency key with the same order and token, and refuses a changed request', async () => {
    const slot = await newSlot();
    const key = randomUUID();
    const first = (await book(slot.id, 'buyer@example.com', key)).json<CreatedSessionOrder>();
    const second = (await book(slot.id, '  Buyer@Example.com ', key)).json<CreatedSessionOrder>();
    expect(second.orderId).toBe(first.orderId);
    expect(second.accessToken).toBe(first.accessToken);

    const other = await newSlot();
    const conflict = await book(other.id, 'buyer@example.com', key);
    expect(conflict.statusCode).toBe(409);
    expect(errorCode(conflict)).toBe('IDEMPOTENCY_CONFLICT');
    expect(await sql('SELECT 1 FROM orders')).toHaveLength(1);
  });

  it('turns a double click into one order', async () => {
    const slot = await newSlot();
    const key = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => book(slot.id, 'buyer@example.com', key)));
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    expect(new Set(results.map((r) => r.json<CreatedSessionOrder>().orderId)).size).toBe(1);
    expect(await sql('SELECT 1 FROM orders')).toHaveLength(1);
  });

  it('gives the slot to one of two buyers; the other is told it is taken', async () => {
    const slot = await newSlot();
    const results = await Promise.all([
      book(slot.id, 'one@example.com'),
      book(slot.id, 'two@example.com'),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const loser = results.find((r) => r.statusCode === 409);
    expect(loser && errorCode(loser)).toBe('SLOT_TAKEN');
    expect(await sql(`SELECT 1 FROM orders WHERE status = 'CREATED'`)).toHaveLength(1);
  });

  it('backs that up in the database: a second active order for a slot is impossible', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await expect(
      sql(
        `INSERT INTO orders (slot_id, slot_starts_at, hold_expires_at, buyer_email, amount_paise, idempotency_key, request_hash)
         SELECT slot_id, slot_starts_at, hold_expires_at, 'x@example.com', amount_paise, gen_random_uuid(), repeat('a', 64)
         FROM orders WHERE id = $1`,
        [order.orderId],
      ),
    ).rejects.toThrow(/orders_one_active_per_slot_idx/);
  });

  it('refuses past slots and slots starting too soon, and hides them', async () => {
    const soon = await newSlot();
    await moveSlot(soon.id, 10);
    const past = await newSlot();
    await moveSlot(past.id, -60);
    for (const slot of [soon, past]) {
      const response = await book(slot.id);
      expect(response.statusCode).toBe(409);
      expect(errorCode(response)).toBe('SLOT_TOO_SOON');
    }
    expect((await h.app.inject('/sessions/slots')).json<{ items: unknown[] }>().items).toHaveLength(
      0,
    );
  });

  it('limits how many slots one email can hold at once, and rate limits order creation', async () => {
    const slots = [await newSlot(), await newSlot(), await newSlot()];
    await bookOk((slots[0] as AdminSlot).id);
    await bookOk((slots[1] as AdminSlot).id);
    const third = await book((slots[2] as AdminSlot).id);
    expect(third.statusCode).toBe(429);
    expect(errorCode(third)).toBe('TOO_MANY_HOLDS');

    // 5 per minute per address: by the 6th attempt in this test the limiter answers.
    const codes: number[] = [];
    for (const who of ['x', 'y', 'z']) {
      codes.push((await book((slots[2] as AdminSlot).id, `${who}@example.com`)).statusCode);
    }
    expect(codes).toContain(429);
  });

  it('answers a browser preflight for the booking calls', async () => {
    const response = await h.app.inject({
      method: 'OPTIONS',
      url: '/sessions/orders',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,idempotency-key,x-order-token',
      },
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(String(response.headers['access-control-allow-headers'])).toContain('idempotency-key');
    expect(String(response.headers['access-control-allow-headers'])).toContain('x-order-token');
  });
});

// --- access token ----------------------------------------------------------------------

describe('order access token', () => {
  it('is required, never accepted from a query string, and does not reveal whether an order exists', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    const ok = await asBuyer(order, 'GET');
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.json<Booking>().state).toBe('HELD');

    const missing = await h.app.inject(`/sessions/orders/${order.orderId}`);
    const inQuery = await h.app.inject(
      `/sessions/orders/${order.orderId}?token=${order.accessToken}`,
    );
    const wrong = await h.app.inject({
      url: `/sessions/orders/${order.orderId}`,
      headers: { 'x-order-token': 'a'.repeat(43) },
    });
    const unknown = await h.app.inject({
      url: `/sessions/orders/${randomUUID()}`,
      headers: { 'x-order-token': order.accessToken },
    });
    for (const response of [missing, inQuery, wrong, unknown]) {
      expect(response.statusCode).toBe(404);
      expect(errorCode(response)).toBe('NOT_FOUND');
    }
  });

  it('is stored only as a hash and never reaches the logs', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id, 'private.person@example.com');
    await asBuyer(order, 'GET');
    await asBuyer(order, 'POST', '/join');
    const [row] = await sql<{ access_token_hash: string }>('SELECT access_token_hash FROM orders');
    expect(row?.access_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.access_token_hash).not.toBe(order.accessToken);
    expect(JSON.stringify(await sql('SELECT * FROM orders'))).not.toContain(order.accessToken);
    expect(h.logs()).not.toContain(order.accessToken);
    expect(h.logs()).not.toContain('private.person@example.com');
  });
});

// --- holds, late payment ---------------------------------------------------------------

describe('holds and late payment', () => {
  it('frees the slot when a hold runs out, for the next buyer and for the list', async () => {
    const slot = await newSlot();
    const first = await bookOk(slot.id, 'one@example.com');
    await expireHold(first.orderId);
    expect((await h.app.inject('/sessions/slots')).json<{ items: unknown[] }>().items).toHaveLength(
      1,
    );
    expect((await asBuyer(first, 'GET')).json<Booking>().state).toBe('EXPIRED');

    const second = await bookOk(slot.id, 'two@example.com');
    expect(second.orderId).not.toBe(first.orderId);
    expect(await orderStatus(first.orderId)).toBe('EXPIRED');
  });

  it('is also swept by the background worker', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await expireHold(order.orderId);
    await h.services.roomWorker.runOnce();
    expect(await orderStatus(order.orderId)).toBe('EXPIRED');
  });

  it('gives a late payment the slot when it is still free', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await expireHold(order.orderId);
    await h.services.roomWorker.runOnce();
    expect(await orderStatus(order.orderId)).toBe('EXPIRED');

    expect(await pay(order.orderId)).toEqual({ result: 'PAID', target: 'SESSION' });
    expect(await orderStatus(order.orderId)).toBe('PAID');
    expect((await asBuyer(order, 'GET')).json<Booking>().state).toBe('CONFIRMED');
    expect(await sql('SELECT 1 FROM video_rooms')).toHaveLength(1);
  });

  it('keeps a late payment for refund when someone else took the slot, and alerts the seller', async () => {
    const slot = await newSlot();
    const late = await bookOk(slot.id, 'late@example.com');
    await expireHold(late.orderId);
    const winner = await bookOk(slot.id, 'winner@example.com');

    expect(await pay(late.orderId)).toEqual({ result: 'NEEDS_REFUND', reason: 'SLOT_TAKEN' });
    expect(await orderStatus(late.orderId)).toBe('EXPIRED');
    expect((await asBuyer(late, 'GET')).json<Booking>().state).toBe('REFUND_DUE');
    expect(await alertKinds()).toEqual(['REFUND_SLOT_TAKEN']);

    const due = (await h.admin(admin, 'GET', '/admin/refunds-due')).json<RefundDueList>();
    expect(due.items).toHaveLength(1);
    expect(due.items[0]).toMatchObject({
      buyerEmail: 'late@example.com',
      amountPaise: 50_000,
      reason: 'SLOT_TAKEN',
    });
    expect(due.totalPaise).toBe(50_000);

    // The winner is unaffected and can still pay.
    expect((await pay(winner.orderId)).result).toBe('PAID');
  });

  it('keeps a late payment for refund when the slot was cancelled or has started', async () => {
    const cancelled = await newSlot();
    const a = await bookOk(cancelled.id, 'a@example.com');
    await h.admin(admin, 'POST', `/admin/slots/${cancelled.id}/cancel`, {});
    expect(await orderStatus(a.orderId)).toBe('EXPIRED');
    expect(await pay(a.orderId)).toEqual({ result: 'NEEDS_REFUND', reason: 'SLOT_CANCELLED' });

    const started = await newSlot();
    const b = await bookOk(started.id, 'b@example.com');
    await expireHold(b.orderId);
    await h.services.roomWorker.runOnce();
    await moveSlot(started.id, -5);
    expect(await pay(b.orderId)).toEqual({ result: 'NEEDS_REFUND', reason: 'SESSION_STARTED' });
  });

  it('keeps a payment of the wrong amount for refund', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    expect(await pay(order.orderId, 49_999)).toEqual({
      result: 'NEEDS_REFUND',
      reason: 'AMOUNT_MISMATCH',
    });
    expect(await orderStatus(order.orderId)).toBe('CREATED');
    expect(await sql('SELECT 1 FROM video_rooms')).toHaveLength(0);
  });
});

// --- one fulfilment path ---------------------------------------------------------------

describe('fulfilOrder', () => {
  it('is idempotent for the same payment, also when called at the same moment', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    const paymentId = `pay_${randomUUID()}`;
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => pay(order.orderId, 50_000, paymentId)),
    );
    expect(results.map((r) => r.result).sort()).toEqual([
      'ALREADY_PAID',
      'ALREADY_PAID',
      'ALREADY_PAID',
      'PAID',
    ]);
    expect(await sql('SELECT 1 FROM payments')).toHaveLength(1);
    expect(await sql('SELECT 1 FROM video_rooms')).toHaveLength(1);
    expect(
      await sql(`SELECT 1 FROM audit_log WHERE action = 'order.paid' AND entity_id = $1`, [
        order.orderId,
      ]),
    ).toHaveLength(1);
  });

  it('records a second captured payment, flags it for refund and leaves the order alone', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId, 50_000, 'pay_first');
    expect(await pay(order.orderId, 50_000, 'pay_second')).toEqual({
      result: 'NEEDS_REFUND',
      reason: 'DUPLICATE_PAYMENT',
    });
    const rows = await sql<{ razorpay_payment_id: string; needs_refund: boolean }>(
      'SELECT razorpay_payment_id, needs_refund FROM payments ORDER BY razorpay_payment_id',
    );
    expect(rows).toEqual([
      { razorpay_payment_id: 'pay_first', needs_refund: false },
      { razorpay_payment_id: 'pay_second', needs_refund: true },
    ]);
    expect(await alertKinds()).toEqual(['REFUND_DUPLICATE_PAYMENT']);
    expect(await sql('SELECT 1 FROM video_rooms')).toHaveLength(1);
  });

  it('still marks a document order paid, and the database keeps the one-target rule', async () => {
    const [document] = await sql<{ id: string }>(
      `INSERT INTO documents (title, kind, price_paise) VALUES ('Guide', 'PDF', 4900) RETURNING id`,
    );
    const insert = (documentId: string | null, slotId: string | null) =>
      sql<{ id: string }>(
        `INSERT INTO orders (document_id, slot_id, slot_starts_at, hold_expires_at, buyer_email, amount_paise, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4, 'a@example.com', 4900, gen_random_uuid(), repeat('a', 64)) RETURNING id`,
        [documentId, slotId, slotId ? new Date() : null, slotId ? new Date() : null],
      );
    await expect(insert(null, null)).rejects.toThrow(/orders_target_check/);
    const slot = await newSlot();
    await expect(insert(document?.id as string, slot.id)).rejects.toThrow(
      /orders_target_check|must match an open slot/,
    );

    const [order] = await insert(document?.id as string, null);
    const outcome = await pay(order?.id as string, 4900);
    expect(outcome).toEqual({ result: 'PAID', target: 'DOCUMENT' });
    expect(await sql('SELECT 1 FROM video_rooms')).toHaveLength(0);
    await expect(
      sql('UPDATE orders SET document_id = NULL WHERE id = $1', [order?.id]),
    ).rejects.toThrow(/immutable|orders_target_check/);
  });
});

// --- video rooms -----------------------------------------------------------------------

describe('video rooms', () => {
  it('are created after payment, once, private to two people', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    expect(h.video.calls.createRoom).toBe(0);
    await pay(order.orderId);
    expect(h.video.calls.createRoom).toBe(0); // payment never waits for the provider

    expect(await h.services.roomWorker.runOnce()).toBe('created');
    expect(await h.services.roomWorker.runOnce()).toBe('idle');
    expect(h.video.calls.createRoom).toBe(1);
    const [room] = [...h.video.rooms.values()];
    expect(room?.maxParticipants).toBe(2);
    expect(new Date(room?.expiresAt ?? 0).getTime()).toBeGreaterThan(
      new Date(slot.endsAt).getTime(),
    );
    expect((await asBuyer(order, 'GET')).json<Booking>().roomReady).toBe(true);
  });

  it('can never be made twice for one booking', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    await expect(
      sql('INSERT INTO video_rooms (order_id, expires_at) VALUES ($1, now())', [order.orderId]),
    ).rejects.toThrow(/video_rooms_order_id_key/);
    await h.services.roomWorker.runOnce();
    // A crash after the provider answered but before we saved: the same name is used again.
    await sql(
      `UPDATE video_rooms SET status = 'PENDING', room_url = NULL, next_attempt_at = now()`,
    );
    await h.services.roomWorker.runOnce();
    expect(h.video.rooms.size).toBe(1);
  });

  it('survive a provider outage: booking stays paid, retries back off, then recover', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    h.video.down = true;

    expect(await h.services.roomWorker.runOnce()).toBe('retry');
    const waitQuery = `SELECT attempts, status::text AS status,
      extract(epoch FROM next_attempt_at - now())::float AS wait FROM video_rooms`;
    let [room] = await sql<{ attempts: number; status: string; wait: number }>(waitQuery);
    expect(room).toMatchObject({ attempts: 1, status: 'PENDING' });
    expect(room?.wait).toBeGreaterThan(5);
    expect(await orderStatus(order.orderId)).toBe('PAID');
    expect(await h.services.roomWorker.runOnce()).toBe('idle'); // not due yet

    await sql('UPDATE video_rooms SET next_attempt_at = now()');
    await h.services.roomWorker.runOnce();
    [room] = await sql(waitQuery);
    expect(room?.attempts).toBe(2);
    expect(room?.wait).toBeGreaterThan(20); // longer than after the first failure

    expect((await asBuyer(order, 'GET')).json<Booking>()).toMatchObject({
      state: 'CONFIRMED',
      roomReady: false,
    });

    h.video.down = false;
    await sql('UPDATE video_rooms SET next_attempt_at = now()');
    expect(await h.services.roomWorker.runOnce()).toBe('created');
    expect((await asBuyer(order, 'GET')).json<Booking>().roomReady).toBe(true);
  });

  it('alert the seller as failures pile up, give up, and can be retried by hand', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    h.video.down = true;

    await sql('UPDATE video_rooms SET attempts = 4');
    await h.services.roomWorker.runOnce();
    expect(await alertKinds()).toEqual(['ROOM_CREATION_FAILING']);

    await sql(
      `UPDATE video_rooms SET attempts = ${String(MAX_ROOM_ATTEMPTS - 1)}, next_attempt_at = now()`,
    );
    expect(await h.services.roomWorker.runOnce()).toBe('failed');
    expect(await alertKinds()).toEqual(['ROOM_CREATION_FAILED', 'ROOM_CREATION_FAILING']);
    expect(await orderStatus(order.orderId)).toBe('PAID');
    const [failed] = await sql<{ status: string; last_error: string }>(
      'SELECT status::text AS status, last_error FROM video_rooms',
    );
    expect(failed?.status).toBe('FAILED');
    expect(failed?.last_error).toBeTruthy();

    h.video.down = false;
    const retry = await h.admin(admin, 'POST', `/admin/bookings/${order.orderId}/retry-room`);
    expect(retry.statusCode).toBe(204);
    expect(await h.services.roomWorker.runOnce()).toBe('created');
    expect(
      (await h.admin(admin, 'POST', `/admin/bookings/${order.orderId}/retry-room`)).statusCode,
    ).toBe(409);
  });

  it('tells the seller when a paid session is about to start without a room', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    h.video.down = true;
    await moveSlot(slot.id, 5);
    await h.services.roomWorker.runOnce();
    expect(await alertKinds()).toContain('ROOM_NOT_READY');
    const alerts = (await h.admin(admin, 'GET', '/admin/alerts')).json<{
      items: { id: string; message: string }[];
    }>();
    expect(alerts.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(alerts)).not.toMatch(/@/);
    const id = alerts.items[0]?.id as string;
    expect((await h.admin(admin, 'POST', `/admin/alerts/${id}/ack`)).statusCode).toBe(204);
  });

  it('are removed after a refund or cancellation, and a failed removal is retried', async () => {
    const { order } = await paidWithRoom();
    const [payment] = await sql<{ id: string }>('SELECT id FROM payments');
    h.video.down = true;
    await h.services.orders.recordRefund(payment?.id as string, 50_000, 'SYSTEM');
    expect(await h.services.roomWorker.runOnce()).toBe('retry');
    expect(h.video.rooms.size).toBe(1);
    h.video.down = false;
    await sql('UPDATE video_rooms SET next_attempt_at = now()');
    expect(await h.services.roomWorker.runOnce()).toBe('deleted');
    expect(h.video.rooms.size).toBe(0);
    expect(await orderStatus(order.orderId)).toBe('REFUNDED');
  });

  it('a room finished after a refund arrived is removed again', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    const [payment] = await sql<{ id: string }>('SELECT id FROM payments');
    // The refund lands while the provider is still creating the room.
    const original = h.video.createRoom.bind(h.video);
    h.video.createRoom = async (input) => {
      const room = await original(input);
      await h.services.orders.recordRefund(payment?.id as string, 50_000, 'SYSTEM');
      return room;
    };
    expect(await h.services.roomWorker.runOnce()).toBe('deleted');
    expect(h.video.rooms.size).toBe(0);
  });
});

// --- joining ---------------------------------------------------------------------------

describe('joining a session', () => {
  it('lets the buyer and the seller in during the window, with short tokens for one room', async () => {
    const { slot, order } = await paidWithRoom(5);
    expect((await asBuyer(order, 'GET')).json<Booking>().canJoinNow).toBe(true);

    const buyer = await asBuyer(order, 'POST', '/join');
    expect(buyer.statusCode, buyer.body).toBe(200);
    expect(buyer.headers['cache-control']).toBe('no-store');
    const joined = buyer.json<JoinResponse>();
    expect(joined.roomUrl).toMatch(/^https:\/\/fake\.example\/s-[0-9a-f]{32}$/);
    expect(joined.token).toBe('fake-meeting-token-1');
    const [slotRow] = await sql<{ ends_at: Date }>(
      'SELECT ends_at FROM session_slots WHERE id = $1',
      [slot.id],
    );
    expect(new Date(joined.expiresAt).getTime()).toBe(slotRow?.ends_at.getTime());
    expect(h.video.tokens[0]).toMatchObject({ role: 'buyer' });
    expect(h.video.tokens[0]?.expiresAt.getTime()).toBe(slotRow?.ends_at.getTime());

    const seller = await h.admin(admin, 'POST', `/admin/bookings/${order.orderId}/join`);
    expect(seller.statusCode, seller.body).toBe(200);
    expect(h.video.tokens[1]).toMatchObject({ role: 'seller' });
    expect(JSON.stringify([buyer.json(), seller.json()])).not.toMatch(/api[_-]?key|secret/i);
  });

  it('refuses before the window opens and after the session ends', async () => {
    const { slot, order } = await paidWithRoom(120);
    const early = await asBuyer(order, 'POST', '/join');
    expect(early.statusCode).toBe(403);
    expect(errorCode(early)).toBe('TOO_EARLY');
    expect((await h.admin(admin, 'POST', `/admin/bookings/${order.orderId}/join`)).statusCode).toBe(
      403,
    );

    await moveSlot(slot.id, 11); // opens in a minute: still too early
    expect((await asBuyer(order, 'POST', '/join')).statusCode).toBe(403);
    await moveSlot(slot.id, 9); // inside the ten minute window
    expect((await asBuyer(order, 'POST', '/join')).statusCode).toBe(200);

    await moveSlot(slot.id, -31); // the 30 minute session is over
    const late = await asBuyer(order, 'POST', '/join');
    expect(late.statusCode).toBe(403);
    expect(errorCode(late)).toBe('SESSION_ENDED');
    expect(h.video.calls.createMeetingToken).toBe(1);
  });

  it('refuses an unpaid booking and any token that is not the booking’s own', async () => {
    const unpaidSlot = await newSlot();
    const unpaid = await bookOk(unpaidSlot.id, 'unpaid@example.com');
    const response = await asBuyer(unpaid, 'POST', '/join');
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('NOT_PAID');

    const { order: paid } = await paidWithRoom(5, 'paid@example.com');
    const stolen = await h.app.inject({
      method: 'POST',
      url: `/sessions/orders/${paid.orderId}/join`,
      headers: { 'x-order-token': unpaid.accessToken },
    });
    expect(stolen.statusCode).toBe(404);
    expect(
      (await h.app.inject({ method: 'POST', url: `/sessions/orders/${paid.orderId}/join` }))
        .statusCode,
    ).toBe(404);
    // Not signed in: refused before anything else (no Origin header, no session).
    expect(
      [401, 403].includes(
        (await h.app.inject({ method: 'POST', url: `/admin/bookings/${paid.orderId}/join` }))
          .statusCode,
      ),
    ).toBe(true);
    expect(h.video.calls.createMeetingToken).toBe(0);
  });

  it('is blocked at once by a refund, even before the room is removed', async () => {
    const { order } = await paidWithRoom(5);
    expect((await asBuyer(order, 'POST', '/join')).statusCode).toBe(200);
    const [payment] = await sql<{ id: string }>('SELECT id FROM payments');
    await h.services.orders.recordRefund(payment?.id as string, 50_000, 'SYSTEM');

    const response = await asBuyer(order, 'POST', '/join');
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('BOOKING_REFUNDED');
    expect((await h.admin(admin, 'POST', `/admin/bookings/${order.orderId}/join`)).statusCode).toBe(
      403,
    );
    expect(await h.services.roomWorker.runOnce()).toBe('deleted');
    expect(h.video.rooms.size).toBe(0);
    expect((await asBuyer(order, 'POST', '/join')).statusCode).toBe(403);
  });

  it('reports that the room is not ready, and a provider failure, without leaking details', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    await moveSlot(slot.id, 5);
    const notReady = await asBuyer(order, 'POST', '/join');
    expect(notReady.statusCode).toBe(503);
    expect(errorCode(notReady)).toBe('ROOM_NOT_READY');

    await h.services.roomWorker.runOnce();
    h.video.down = true;
    const failed = await asBuyer(order, 'POST', '/join');
    expect(failed.statusCode).toBe(502);
    expect(failed.body).not.toMatch(/provider is down/);
    // Nothing is left half done: the buyer can try again once the provider is back.
    h.video.down = false;
    expect((await asBuyer(order, 'POST', '/join')).statusCode).toBe(200);
  });

  it('is rate limited', async () => {
    const { order } = await paidWithRoom(5);
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await asBuyer(order, 'POST', '/join')).statusCode);
    expect(codes).toContain(429);
  });
});

// --- cancellation and refunds ----------------------------------------------------------

describe('cancelling a paid slot', () => {
  it('lists the refund due until it is recorded as refunded', async () => {
    const { slot, order } = await paidWithRoom(300, 'paid.buyer@example.com');
    const cancelled = await h.admin(admin, 'POST', `/admin/slots/${slot.id}/cancel`, {
      reason: 'unwell',
    });
    expect(cancelled.json<AdminSlot & { refundsDue: number }>()).toMatchObject({
      status: 'CANCELLED',
      refundsDue: 1,
    });
    expect(await orderStatus(order.orderId)).toBe('PAID');

    const due = (await h.admin(admin, 'GET', '/admin/refunds-due')).json<RefundDueList>();
    expect(due.items).toEqual([
      expect.objectContaining({
        buyerEmail: 'paid.buyer@example.com',
        amountPaise: 50_000,
        reason: 'SLOT_CANCELLED_AFTER_PAYMENT',
        slotTitle: 'Career call',
      }),
    ]);
    expect(due.totalPaise).toBe(50_000);
    expect(await alertKinds()).toContain('SLOT_CANCELLED_REFUNDS_DUE');
    expect((await asBuyer(order, 'GET')).json<Booking>().state).toBe('CANCELLED');

    await moveSlot(slot.id, 5); // even inside the window, a cancelled session cannot be joined
    const join = await asBuyer(order, 'POST', '/join');
    expect(join.statusCode).toBe(409);
    expect(errorCode(join)).toBe('SESSION_CANCELLED');
    expect(await h.services.roomWorker.runOnce()).toBe('deleted');
    expect(h.video.rooms.size).toBe(0);

    // Cancelling again changes nothing.
    expect((await h.admin(admin, 'POST', `/admin/slots/${slot.id}/cancel`, {})).statusCode).toBe(
      200,
    );
    expect(
      (await h.admin(admin, 'GET', '/admin/refunds-due')).json<RefundDueList>().items,
    ).toHaveLength(1);

    // Once the refund is recorded the entry is gone.
    const refund = await h.admin(
      admin,
      'POST',
      `/admin/dev/payments/${due.items[0]?.paymentId}/refund`,
    );
    expect(refund.statusCode, refund.body).toBe(200);
    expect((await h.admin(admin, 'GET', '/admin/refunds-due')).json<RefundDueList>()).toEqual({
      items: [],
      totalPaise: 0,
    });
    expect(await orderStatus(order.orderId)).toBe('REFUNDED');
  });

  it('reopens a refunded slot for sale while it is still outside the lead time', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    expect((await h.app.inject('/sessions/slots')).json<{ items: unknown[] }>().items).toHaveLength(
      0,
    );
    const [payment] = await sql<{ id: string }>('SELECT id FROM payments');
    await h.services.orders.recordRefund(payment?.id as string, 50_000, 'SYSTEM');
    expect((await h.app.inject('/sessions/slots')).json<{ items: unknown[] }>().items).toHaveLength(
      1,
    );
    expect((await book(slot.id, 'next@example.com')).statusCode).toBe(200);
  });

  it('does not reopen a refunded slot that is now too close to its start', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    await pay(order.orderId);
    const [payment] = await sql<{ id: string }>('SELECT id FROM payments');
    await h.services.orders.recordRefund(payment?.id as string, 50_000, 'SYSTEM');
    await moveSlot(slot.id, 10);
    expect((await h.app.inject('/sessions/slots')).json<{ items: unknown[] }>().items).toHaveLength(
      0,
    );
    expect((await book(slot.id, 'next@example.com')).statusCode).toBe(409);
  });

  it('keeps a partial refund as a record only', async () => {
    const { order } = await paidWithRoom(5);
    const [payment] = await sql<{ id: string }>('SELECT id FROM payments');
    expect(await h.services.orders.recordRefund(payment?.id as string, 10_000, 'SYSTEM')).toEqual({
      orderRefunded: false,
    });
    expect(await orderStatus(order.orderId)).toBe('PAID');
    expect((await asBuyer(order, 'POST', '/join')).statusCode).toBe(200);
  });
});

// --- seller bookings -------------------------------------------------------------------

describe('seller bookings', () => {
  it('lists upcoming and past paid bookings in pages', async () => {
    const a = await newSlot();
    const b = await newSlot();
    const unpaid = await newSlot();
    const oa = await bookOk(a.id, 'a@example.com');
    const ob = await bookOk(b.id, 'b@example.com');
    await bookOk(unpaid.id, 'c@example.com');
    await pay(oa.orderId);
    await pay(ob.orderId);

    const upcoming = (await h.admin(admin, 'GET', '/admin/bookings?when=upcoming&limit=1')).json<{
      items: { orderId: string; buyerEmail: string; state: string }[];
      nextCursor: string;
    }>();
    expect(upcoming.items).toHaveLength(1);
    expect(upcoming.items[0]).toMatchObject({
      orderId: oa.orderId,
      buyerEmail: 'a@example.com',
      state: 'CONFIRMED',
    });
    const next = (
      await h.admin(
        admin,
        'GET',
        `/admin/bookings?when=upcoming&limit=5&cursor=${upcoming.nextCursor}`,
      )
    ).json<{ items: { orderId: string }[]; nextCursor: string | null }>();
    expect(next.items.map((item) => item.orderId)).toEqual([ob.orderId]);

    await moveSlot(a.id, -200);
    const past = (await h.admin(admin, 'GET', '/admin/bookings?when=past')).json<{
      items: { orderId: string }[];
    }>();
    expect(past.items.map((item) => item.orderId)).toEqual([oa.orderId]);
  });
});

// --- test stub -------------------------------------------------------------------------

describe('payment stub', () => {
  it('needs the buyer’s token and marks the order paid through fulfilOrder', async () => {
    const slot = await newSlot();
    const order = await bookOk(slot.id);
    const noToken = await h.app.inject({
      method: 'POST',
      url: `/dev/orders/${order.orderId}/mark-paid`,
    });
    expect(noToken.statusCode).toBe(404);
    const paid = await h.app.inject({
      method: 'POST',
      url: `/dev/orders/${order.orderId}/mark-paid`,
      headers: { 'x-order-token': order.accessToken },
    });
    expect(paid.json()).toEqual({ result: 'PAID', target: 'SESSION' });
    const [payment] = await sql<{ razorpay_payment_id: string }>(
      'SELECT razorpay_payment_id FROM payments',
    );
    expect(payment?.razorpay_payment_id).toMatch(/^stub_pay_/);
  });

  it('does not exist unless switched on, and refuses to register in production', async () => {
    const off = await createHarness(db);
    expect(
      (await off.app.inject({ method: 'POST', url: `/dev/orders/${randomUUID()}/mark-paid` }))
        .statusCode,
    ).toBe(404);
    expect(
      (await off.admin(await off.login(), 'POST', `/admin/dev/payments/${randomUUID()}/refund`))
        .statusCode,
    ).toBe(404);
    expect(() => {
      registerDevPaymentStub(off.app, {
        prisma: db.prisma,
        logger: off.app.log,
        production: true,
        onRoomWork: () => undefined,
      });
    }).toThrow(/production/);
  });
});
