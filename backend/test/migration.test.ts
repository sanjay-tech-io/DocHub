/**
 * Runs the real migration SQL in PGlite (Postgres compiled to WASM) and checks that the
 * database itself refuses bad data. PGlite has one connection, so row locking and
 * concurrency are not covered here; that needs a real Postgres (see docs/DECISIONS.md).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = new URL(
  '../prisma/migrations/20261216000000_init/migration.sql',
  import.meta.url,
);
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(await readFile(migration, 'utf8'));
});
afterAll(async () => {
  await db.close();
});
// Each test runs in a transaction that is rolled back, so tests do not affect each other.
beforeEach(async () => {
  await db.exec('ROLLBACK; BEGIN');
});

const hex = () => randomBytes(32).toString('hex');

async function insert(table: string, row: Record<string, unknown>): Promise<string> {
  const columns = Object.keys(row);
  const result = await db.query<{ id: string }>(
    `INSERT INTO ${table} (${columns.join(', ')})
     VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(row),
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('insert returned no id');
  return id;
}

async function update(table: string, id: string, set: string): Promise<void> {
  await db.query(`UPDATE ${table} SET ${set} WHERE id = $1`, [id]);
}

/** Expects a statement to fail, then restores the surrounding transaction. */
async function rejects(statement: () => Promise<unknown>, message: RegExp): Promise<void> {
  await db.exec('SAVEPOINT expected_failure');
  await expect(statement()).rejects.toThrow(message);
  await db.exec('ROLLBACK TO SAVEPOINT expected_failure');
}

const newDocument = (extra: Record<string, unknown> = {}) =>
  insert('documents', { title: 'Guide', kind: 'PDF', price_paise: 4900, ...extra });

const newFile = (documentId: string, extra: Record<string, unknown> = {}) =>
  insert('document_files', {
    document_id: documentId,
    role: 'ORIGINAL',
    storage_key: `originals/${randomUUID()}`,
    file_name: 'guide.pdf',
    mime_type: 'application/pdf',
    size_bytes: 100,
    sha256: hex(),
    ...extra,
  });

const newOrder = (documentId: string, extra: Record<string, unknown> = {}) =>
  insert('orders', {
    document_id: documentId,
    buyer_email: 'buyer@example.com',
    amount_paise: 4900,
    idempotency_key: randomUUID(),
    request_hash: hex(),
    ...extra,
  });

const newPayment = (orderId: string, extra: Record<string, unknown> = {}) =>
  insert('payments', {
    order_id: orderId,
    razorpay_payment_id: `pay_${randomUUID()}`,
    status: 'CAPTURED',
    amount_paise: 4900,
    currency: 'INR',
    captured_at: new Date(),
    ...extra,
  });

async function paidOrder() {
  const documentId = await newDocument();
  const orderId = await newOrder(documentId);
  const paymentId = await newPayment(orderId);
  await update(
    'orders',
    orderId,
    `status = 'PAID', paid_at = now(), paid_payment_id = '${paymentId}'`,
  );
  return { documentId, orderId, paymentId };
}

const fullRefund = `status = 'REFUNDED', amount_refunded_paise = amount_paise`;
const refundOrder = `status = 'REFUNDED', refunded_at = now()`;

describe('documents and files', () => {
  it.each(['PDF', 'OFFICE', 'IMAGE', 'OTHER'])('accepts a %s document', async (kind) => {
    await expect(newDocument({ kind })).resolves.toBeDefined();
  });

  it('publishes only with an original file and a usable preview', async () => {
    const id = await newDocument();
    await rejects(
      () => update('documents', id, `status = 'PUBLISHED', preview_status = 'READY'`),
      /without an original/,
    );
    await newFile(id);
    await rejects(() => update('documents', id, `status = 'PUBLISHED'`), /published_needs_preview/);
    await update('documents', id, `status = 'PUBLISHED', preview_status = 'NOT_APPLICABLE'`);
  });

  it('requires a reason for a failed conversion', async () => {
    const id = await newDocument();
    await rejects(() => update('documents', id, `preview_status = 'FAILED'`), /failed_has_reason/);
  });

  it('keeps originals and previews under separate keys', async () => {
    const id = await newDocument();
    await rejects(() => newFile(id, { storage_key: 'previews/x' }), /key_prefix/);
    await rejects(
      () => newFile(id, { role: 'PREVIEW_AUTO', storage_key: 'originals/x' }),
      /key_prefix/,
    );
  });

  it('refuses a preview that is a byte copy of the original', async () => {
    const id = await newDocument();
    const sha256 = hex();
    await newFile(id, { sha256 });
    await rejects(
      () => newFile(id, { role: 'PREVIEW_SELLER', storage_key: 'previews/copy', sha256 }),
      /document_id_sha256/,
    );
  });

  it('refuses previews that could run script in a browser', async () => {
    const id = await newDocument();
    for (const mime of ['text/html', 'image/svg+xml']) {
      await rejects(
        () => newFile(id, { role: 'PREVIEW_SELLER', storage_key: 'previews/x', mime_type: mime }),
        /preview_type/,
      );
    }
  });

  it('freezes the original once the document has orders', async () => {
    const id = await newDocument();
    const fileId = await newFile(id);
    await newOrder(id);
    await rejects(() => update('document_files', fileId, `size_bytes = 5`), /cannot change/);
    await rejects(
      () => db.query('DELETE FROM document_files WHERE id = $1', [fileId]),
      /cannot change/,
    );
    await rejects(() => db.query('DELETE FROM documents WHERE id = $1', [id]), /foreign key/);
  });
});

describe('stale conversions', () => {
  const start = `preview_status = 'PROCESSING', preview_attempts = preview_attempts + 1`;

  it('allows one conversion at a time and requires its start time', async () => {
    const first = await newDocument();
    const second = await newDocument();
    await rejects(() => update('documents', first, start), /processing_has_start/);
    await update('documents', first, `${start}, preview_started_at = now()`);
    await rejects(
      () => update('documents', second, `${start}, preview_started_at = now()`),
      /one_processing/,
    );
  });

  it('frees the slot once a stale row is marked FAILED', async () => {
    const stuck = await newDocument();
    const next = await newDocument();
    await update('documents', stuck, `${start}, preview_started_at = now() - interval '1 hour'`);
    const stale = await db.query(
      `UPDATE documents SET preview_status = 'FAILED', preview_started_at = NULL,
         preview_error = 'Conversion did not finish.'
       WHERE preview_status = 'PROCESSING' AND preview_started_at < now() - interval '10 minutes'
       RETURNING id`,
    );
    expect(stale.rows).toHaveLength(1);
    await update('documents', next, `${start}, preview_started_at = now()`);
  });
});

describe('order states', () => {
  it('must start as CREATED', async () => {
    const id = await newDocument();
    await rejects(() => newOrder(id, { status: 'EXPIRED', expired_at: new Date() }), /start as/);
  });

  it('needs a captured payment of the right amount to become PAID', async () => {
    const orderId = await newOrder(await newDocument());
    const short = await newPayment(orderId, { amount_paise: 100 });
    const authorized = await newPayment(orderId, { status: 'AUTHORIZED', captured_at: null });
    for (const paymentId of [short, authorized]) {
      await rejects(
        () =>
          update(
            'orders',
            orderId,
            `status = 'PAID', paid_at = now(), paid_payment_id = '${paymentId}'`,
          ),
        /matching amount/,
      );
    }
  });

  it("cannot be paid by another order's payment", async () => {
    const documentId = await newDocument();
    const mine = await newOrder(documentId);
    const theirs = await newPayment(await newOrder(documentId));
    await rejects(
      () =>
        update('orders', mine, `status = 'PAID', paid_at = now(), paid_payment_id = '${theirs}'`),
      /captured payment|foreign key/,
    );
  });

  it('lets a late payment turn EXPIRED into PAID', async () => {
    const orderId = await newOrder(await newDocument());
    await update('orders', orderId, `status = 'EXPIRED', expired_at = now()`);
    const paymentId = await newPayment(orderId);
    await update(
      'orders',
      orderId,
      `status = 'PAID', paid_at = now(), paid_payment_id = '${paymentId}'`,
    );
  });

  it('never moves PAID back', async () => {
    const { orderId } = await paidOrder();
    for (const status of ['CREATED', 'EXPIRED']) {
      await rejects(
        () =>
          update(
            'orders',
            orderId,
            `status = '${status}', paid_at = NULL, paid_payment_id = NULL, expired_at = now()`,
          ),
        /immutable|illegal order transition/,
      );
    }
  });

  it('keeps price and buyer immutable and cannot be deleted', async () => {
    const orderId = await newOrder(await newDocument());
    await rejects(() => update('orders', orderId, `amount_paise = 100`), /immutable/);
    await rejects(() => db.query('DELETE FROM orders WHERE id = $1', [orderId]), /never deleted/);
  });
});

describe('refunds', () => {
  it('refunds the order only when the paying payment is fully refunded', async () => {
    const { orderId, paymentId } = await paidOrder();
    await update('payments', paymentId, `amount_refunded_paise = 100`);
    await rejects(() => update('orders', orderId, refundOrder), /fully refunded/);
    await update('payments', paymentId, fullRefund);
    await update('orders', orderId, refundOrder);
  });

  it('leaves the order PAID when a duplicate payment is refunded', async () => {
    const { orderId } = await paidOrder();
    const duplicate = await newPayment(orderId, { needs_refund: true });
    await update('payments', duplicate, fullRefund);
    await rejects(() => update('orders', orderId, refundOrder), /fully refunded/);
    const result = await db.query('SELECT status FROM orders WHERE id = $1', [orderId]);
    expect(result.rows).toEqual([{ status: 'PAID' }]);
  });

  it('can apply a refund that arrives before the capture was recorded', async () => {
    const orderId = await newOrder(await newDocument());
    // The refund event carries the payment, so it is stored directly as REFUNDED.
    const paymentId = await newPayment(orderId, {
      status: 'REFUNDED',
      amount_refunded_paise: 4900,
    });
    await update(
      'orders',
      orderId,
      `status = 'PAID', paid_at = now(), paid_payment_id = '${paymentId}'`,
    );
    await update('orders', orderId, refundOrder);
    // The late capture event must not undo it.
    await rejects(
      () => update('payments', paymentId, `status = 'CAPTURED', amount_refunded_paise = 0`),
      /backwards/,
    );
  });
});

describe('payment status', () => {
  const uncaptured = { captured_at: null };

  it.each([
    ['CAPTURED', 'AUTHORIZED'],
    ['CAPTURED', 'FAILED'],
    ['AUTHORIZED', 'FAILED'],
    ['AUTHORIZED', 'CREATED'],
  ])('cannot move from %s back to %s', async (from, to) => {
    const orderId = await newOrder(await newDocument());
    const paymentId = await newPayment(orderId, {
      status: from,
      ...(from === 'CAPTURED' ? {} : uncaptured),
    });
    await rejects(() => update('payments', paymentId, `status = '${to}'`), /backwards/);
  });

  it('allows late authorisation after a failure', async () => {
    const orderId = await newOrder(await newDocument());
    const paymentId = await newPayment(orderId, { status: 'FAILED', ...uncaptured });
    await update('payments', paymentId, `status = 'AUTHORIZED'`);
    await update('payments', paymentId, `status = 'CAPTURED', captured_at = now()`);
  });

  it('never lowers the refunded amount', async () => {
    const { paymentId } = await paidOrder();
    await update('payments', paymentId, `amount_refunded_paise = 200`);
    await rejects(
      () => update('payments', paymentId, `amount_refunded_paise = 100`),
      /cannot decrease/,
    );
  });

  it('records a second captured payment on the same order', async () => {
    const { orderId } = await paidOrder();
    await expect(newPayment(orderId, { needs_refund: true })).resolves.toBeDefined();
  });
});

describe('download email', () => {
  it('can only be marked sent on a paid order, and unsent ones can be found', async () => {
    const unpaid = await newOrder(await newDocument());
    await rejects(() => update('orders', unpaid, `download_email_sent_at = now()`), /email_sent/);
    const { orderId } = await paidOrder();
    await update(
      'orders',
      orderId,
      `download_email_attempts = 1, download_email_last_attempt_at = now(),
       download_email_last_error = 'timeout'`,
    );
    const due = await db.query(
      `SELECT id FROM orders WHERE status = 'PAID' AND download_email_sent_at IS NULL`,
    );
    expect(due.rows).toEqual([{ id: orderId }]);
  });
});

describe('webhook events', () => {
  const newEvent = (extra: Record<string, unknown> = {}) =>
    insert('webhook_events', {
      event_id: randomUUID(),
      event_type: 'payment.captured',
      payload: '{}',
      ...extra,
    });

  it('deduplicates on the event id', async () => {
    await newEvent({ event_id: 'evt_1' });
    await rejects(() => newEvent({ event_id: 'evt_1' }), /event_id_key/);
  });

  it('keeps unprocessed events findable and undeletable until they are done', async () => {
    const id = await newEvent();
    const due = () =>
      db.query(
        `SELECT id FROM webhook_events
         WHERE status IN ('RECEIVED', 'FAILED') AND next_attempt_at <= now()`,
      );
    expect((await due()).rows).toEqual([{ id }]);
    await rejects(
      () => db.query('DELETE FROM webhook_events WHERE id = $1', [id]),
      /cannot be deleted/,
    );
    await update('webhook_events', id, `status = 'PROCESSED', processed_at = now()`);
    expect((await due()).rows).toEqual([]);
    await rejects(
      () => update('webhook_events', id, `status = 'RECEIVED', processed_at = NULL`),
      /cannot be reopened/,
    );
  });
});

describe('download grants and audit log', () => {
  it('stores only token hashes', async () => {
    const orderId = await newOrder(await newDocument());
    const grant = {
      order_id: orderId,
      channel: 'BROWSER',
      expires_at: new Date(Date.now() + 60_000),
    };
    await rejects(
      () => insert('download_grants', { ...grant, token_hash: 'raw-token'.padEnd(64, '!') }),
      /token_hash_check/,
    );
    await expect(insert('download_grants', { ...grant, token_hash: hex() })).resolves.toBeDefined();
  });

  it('is append-only', async () => {
    const id = await insert('audit_log', {
      actor_type: 'SYSTEM',
      action: 'test',
      entity_type: 'order',
    });
    await rejects(() => update('audit_log', id, `action = 'x'`), /append-only/);
    await rejects(() => db.query('DELETE FROM audit_log'), /append-only/);
    await rejects(() => db.query('TRUNCATE audit_log'), /append-only/);
  });
});
