-- Paid 1-on-1 video sessions: slots, slot orders, video rooms and seller alerts.
-- Hand-written; Prisma cannot express exclusion constraints, partial unique indexes or triggers.

CREATE TYPE "slot_status" AS ENUM ('OPEN', 'CANCELLED');
CREATE TYPE "video_room_status" AS ENUM ('PENDING', 'READY', 'DELETE_PENDING', 'DELETED', 'FAILED');

-- session_slots ---------------------------------------------------------------------

CREATE TABLE "session_slots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "price_paise" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "slot_status" NOT NULL DEFAULT 'OPEN',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_slots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "session_slots_title_check" CHECK (char_length(btrim("title")) BETWEEN 1 AND 200),
    CONSTRAINT "session_slots_description_check" CHECK (char_length("description") <= 5000),
    CONSTRAINT "session_slots_duration_check" CHECK ("duration_minutes" BETWEEN 15 AND 180),
    -- ends_at is stored, not generated: timestamptz + interval is not immutable in Postgres.
    CONSTRAINT "session_slots_end_check"
      CHECK (extract(epoch FROM ("ends_at" - "starts_at")) = "duration_minutes" * 60),
    CONSTRAINT "session_slots_price_check" CHECK ("price_paise" BETWEEN 100 AND 10000000),
    CONSTRAINT "session_slots_currency_check" CHECK ("currency" = 'INR'),
    CONSTRAINT "session_slots_cancelled_check"
      CHECK (("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL)),
    CONSTRAINT "session_slots_cancel_reason_check"
      CHECK ("cancel_reason" IS NULL OR char_length("cancel_reason") <= 500),
    -- Two open slots can never overlap. Back-to-back is fine because the range is half open.
    -- A cancelled slot frees its time.
    CONSTRAINT "session_slots_no_overlap"
      EXCLUDE USING gist (tstzrange("starts_at", "ends_at") WITH &&) WHERE ("status" = 'OPEN')
);

CREATE INDEX "session_slots_open_idx" ON "session_slots" ("starts_at", "id") WHERE "status" = 'OPEN';

-- orders ----------------------------------------------------------------------------

ALTER TABLE "orders" ALTER COLUMN "document_id" DROP NOT NULL;

ALTER TABLE "orders"
  ADD COLUMN "slot_id" UUID,
  ADD COLUMN "slot_starts_at" TIMESTAMPTZ(3),
  ADD COLUMN "hold_expires_at" TIMESTAMPTZ(3),
  ADD COLUMN "access_token_hash" CHAR(64);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_slot_id_fkey" FOREIGN KEY ("slot_id")
    REFERENCES "session_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- An order is for exactly one document or exactly one session slot.
  ADD CONSTRAINT "orders_target_check" CHECK (("document_id" IS NULL) <> ("slot_id" IS NULL)),
  ADD CONSTRAINT "orders_slot_fields_check" CHECK (
    ("slot_id" IS NULL) = ("hold_expires_at" IS NULL)
    AND ("slot_id" IS NULL) = ("slot_starts_at" IS NULL)
  ),
  ADD CONSTRAINT "orders_access_token_hash_check"
    CHECK ("access_token_hash" IS NULL OR "access_token_hash" ~ '^[0-9a-f]{64}$');

CREATE UNIQUE INDEX "orders_access_token_hash_key" ON "orders" ("access_token_hash");
CREATE INDEX "orders_slot_id_idx" ON "orders" ("slot_id") WHERE "slot_id" IS NOT NULL;

-- One active hold or booking per slot, enforced by the database. Expired and refunded
-- orders are outside the index, which is how a slot becomes free again.
CREATE UNIQUE INDEX "orders_one_active_per_slot_idx" ON "orders" ("slot_id")
  WHERE "slot_id" IS NOT NULL AND "status" IN ('CREATED', 'PAID');

-- Holds that have run out and still have to be marked EXPIRED.
CREATE INDEX "orders_hold_expiry_idx" ON "orders" ("hold_expires_at")
  WHERE "slot_id" IS NOT NULL AND "status" = 'CREATED';

-- payments --------------------------------------------------------------------------

ALTER TABLE "payments" ADD COLUMN "refund_reason" TEXT;
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_refund_reason_check" CHECK (
    "refund_reason" IS NULL OR ("needs_refund" AND char_length("refund_reason") <= 100)
  );

-- orders_guard: same rules as before, now aware of slots. Comparisons that can meet NULL use
-- IS DISTINCT FROM, because "NULL <> x" is NULL and would let a change through.
CREATE OR REPLACE FUNCTION orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'orders are never deleted' USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'CREATED' THEN
      RAISE EXCEPTION 'a new order must start as CREATED' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.slot_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM session_slots s
      WHERE s.id = NEW.slot_id AND s.status = 'OPEN'
        AND s.price_paise = NEW.amount_paise AND s.currency = NEW.currency
        AND s.starts_at = NEW.slot_starts_at
    ) THEN
      RAISE EXCEPTION 'a session order must match an open slot and its price'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.document_id IS DISTINCT FROM OLD.document_id
    OR NEW.slot_id IS DISTINCT FROM OLD.slot_id
    OR NEW.slot_starts_at IS DISTINCT FROM OLD.slot_starts_at
    OR NEW.hold_expires_at IS DISTINCT FROM OLD.hold_expires_at
    OR NEW.buyer_email <> OLD.buyer_email
    OR NEW.amount_paise <> OLD.amount_paise
    OR NEW.currency <> OLD.currency
    OR NEW.idempotency_key <> OLD.idempotency_key
    OR NEW.request_hash <> OLD.request_hash
    OR (OLD.access_token_hash IS NOT NULL
      AND NEW.access_token_hash IS DISTINCT FROM OLD.access_token_hash)
    OR (OLD.razorpay_order_id IS NOT NULL
      AND NEW.razorpay_order_id IS DISTINCT FROM OLD.razorpay_order_id)
    OR (OLD.paid_payment_id IS NOT NULL
      AND NEW.paid_payment_id IS DISTINCT FROM OLD.paid_payment_id) THEN
    RAISE EXCEPTION 'order details are immutable' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NOT (
    (OLD.status = 'CREATED' AND NEW.status IN ('PAID', 'EXPIRED'))
    OR (OLD.status = 'EXPIRED' AND NEW.status = 'PAID')
    OR (OLD.status = 'PAID' AND NEW.status = 'REFUNDED')
  ) THEN
    RAISE EXCEPTION 'illegal order transition from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;

  -- captured_at stays set after a refund, so a refund that arrived before the capture
  -- event can still be applied as PAID and then REFUNDED.
  IF NEW.status = 'PAID' AND NOT EXISTS (
    SELECT 1 FROM payments p
    WHERE p.id = NEW.paid_payment_id
      AND p.order_id = NEW.id
      AND p.captured_at IS NOT NULL
      AND p.amount_paise = NEW.amount_paise
      AND p.currency = NEW.currency
  ) THEN
    RAISE EXCEPTION 'PAID needs a captured payment with matching amount and currency'
      USING ERRCODE = 'check_violation';
  END IF;

  -- A session order can only be paid while its slot is still open and unchanged. A late
  -- payment (EXPIRED -> PAID) also needs the session not to have started.
  IF NEW.status = 'PAID' AND NEW.slot_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM session_slots s
      WHERE s.id = NEW.slot_id AND s.status = 'OPEN'
        AND s.price_paise = NEW.amount_paise AND s.starts_at = NEW.slot_starts_at
    ) THEN
      RAISE EXCEPTION 'the slot is no longer available' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status = 'EXPIRED' AND NEW.slot_starts_at <= now() THEN
      RAISE EXCEPTION 'the session has already started' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Only the payment that paid the order counts. Refunding a duplicate changes nothing.
  IF NEW.status = 'REFUNDED' AND NOT EXISTS (
    SELECT 1 FROM payments p
    WHERE p.id = NEW.paid_payment_id AND p.status = 'REFUNDED'
  ) THEN
    RAISE EXCEPTION 'REFUNDED needs the paying payment to be fully refunded'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

-- A slot with a hold or a booking cannot move, change length or change price. Cancelling is a
-- status change and stays possible. A cancelled slot never reopens.
CREATE FUNCTION session_slots_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'CANCELLED' AND NEW.status <> 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled slot cannot be reopened' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.starts_at <> OLD.starts_at
    OR NEW.ends_at <> OLD.ends_at
    OR NEW.duration_minutes <> OLD.duration_minutes
    OR NEW.price_paise <> OLD.price_paise
    OR NEW.currency <> OLD.currency THEN
    IF EXISTS (
      SELECT 1 FROM orders WHERE slot_id = OLD.id AND status IN ('CREATED', 'PAID')
    ) THEN
      RAISE EXCEPTION 'a slot with a hold or a booking cannot be edited'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "session_slots_guard" BEFORE UPDATE ON "session_slots"
  FOR EACH ROW EXECUTE FUNCTION session_slots_guard();

-- video_rooms -----------------------------------------------------------------------

CREATE TABLE "video_rooms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    -- UNIQUE: a second room for one booking is impossible.
    "order_id" UUID NOT NULL,
    -- Stored before the provider is called, so a retry after a crash reuses the same name.
    "room_name" TEXT NOT NULL DEFAULT ('s-' || replace(gen_random_uuid()::text, '-', '')),
    "status" "video_room_status" NOT NULL DEFAULT 'PENDING',
    "room_url" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    -- Also the lease: a claimed job is hidden until this time, so a crashed worker's job returns.
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "video_rooms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "video_rooms_order_id_fkey" FOREIGN KEY ("order_id")
      REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "video_rooms_name_check" CHECK ("room_name" ~ '^s-[0-9a-f]{32}$'),
    CONSTRAINT "video_rooms_attempts_check" CHECK ("attempts" >= 0),
    CONSTRAINT "video_rooms_ready_url_check" CHECK ("status" <> 'READY' OR "room_url" IS NOT NULL),
    CONSTRAINT "video_rooms_failed_reason_check" CHECK ("status" <> 'FAILED' OR "last_error" IS NOT NULL)
);

CREATE UNIQUE INDEX "video_rooms_order_id_key" ON "video_rooms" ("order_id");
CREATE UNIQUE INDEX "video_rooms_room_name_key" ON "video_rooms" ("room_name");
CREATE INDEX "video_rooms_work_idx" ON "video_rooms" ("next_attempt_at")
  WHERE "status" IN ('PENDING', 'DELETE_PENDING');
CREATE INDEX "video_rooms_expiry_idx" ON "video_rooms" ("expires_at") WHERE "status" = 'READY';

-- seller_alerts ---------------------------------------------------------------------

CREATE TABLE "seller_alerts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    -- Never holds an email address or a token.
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMPTZ(3),

    CONSTRAINT "seller_alerts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "seller_alerts_kind_check" CHECK (char_length("kind") BETWEEN 1 AND 60),
    CONSTRAINT "seller_alerts_message_check" CHECK (char_length("message") BETWEEN 1 AND 500)
);

-- One alert per kind and entity, so a retrying job cannot flood the seller.
CREATE UNIQUE INDEX "seller_alerts_kind_entity_key" ON "seller_alerts" ("kind", "entity_id");
CREATE INDEX "seller_alerts_unread_idx" ON "seller_alerts" ("created_at" DESC)
  WHERE "acknowledged_at" IS NULL;

-- Same rule as every other table: only the backend (which bypasses RLS) may read them.
ALTER TABLE "session_slots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "video_rooms"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "seller_alerts" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON session_slots, video_rooms, seller_alerts FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
