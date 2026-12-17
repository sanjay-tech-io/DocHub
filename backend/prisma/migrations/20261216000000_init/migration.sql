-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "document_kind" AS ENUM ('PDF', 'OFFICE', 'IMAGE', 'OTHER');

-- CreateEnum
CREATE TYPE "document_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "preview_status" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "file_role" AS ENUM ('ORIGINAL', 'PREVIEW_AUTO', 'PREVIEW_SELLER', 'SAMPLE');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('CREATED', 'PAID', 'REFUNDED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('CREATED', 'FAILED', 'AUTHORIZED', 'CAPTURED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "webhook_event_status" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "grant_channel" AS ENUM ('BROWSER', 'EMAIL');

-- CreateEnum
CREATE TYPE "actor_type" AS ENUM ('ADMIN', 'SYSTEM', 'BUYER', 'WEBHOOK', 'RECONCILER');

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "kind" "document_kind" NOT NULL,
    "price_paise" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "preview_status" "preview_status" NOT NULL DEFAULT 'PENDING',
    "preview_error" TEXT,
    "preview_attempts" INTEGER NOT NULL DEFAULT 0,
    "preview_started_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_files" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "role" "file_role" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "document_id" UUID NOT NULL,
    "buyer_email" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "order_status" NOT NULL DEFAULT 'CREATED',
    "idempotency_key" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "razorpay_order_id" TEXT,
    "paid_payment_id" UUID,
    "paid_at" TIMESTAMPTZ(3),
    "refunded_at" TIMESTAMPTZ(3),
    "expired_at" TIMESTAMPTZ(3),
    "download_email_sent_at" TIMESTAMPTZ(3),
    "download_email_attempts" INTEGER NOT NULL DEFAULT 0,
    "download_email_last_attempt_at" TIMESTAMPTZ(3),
    "download_email_last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "razorpay_payment_id" TEXT NOT NULL,
    "status" "payment_status" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "method" TEXT,
    "error_code" TEXT,
    "error_description" TEXT,
    "amount_refunded_paise" INTEGER NOT NULL DEFAULT 0,
    "captured_at" TIMESTAMPTZ(3),
    "needs_refund" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "webhook_event_status" NOT NULL DEFAULT 'RECEIVED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_attempt_at" TIMESTAMPTZ(3),
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "download_grants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "channel" "grant_channel" NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "download_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_type" "actor_type" NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "request_id" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documents_status_created_at_id_idx" ON "documents"("status", "created_at" DESC, "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_files_storage_key_key" ON "document_files"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "document_files_document_id_role_key" ON "document_files"("document_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "document_files_document_id_sha256_key" ON "document_files"("document_id", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "orders_idempotency_key_key" ON "orders"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "orders_razorpay_order_id_key" ON "orders"("razorpay_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_paid_payment_id_key" ON "orders"("paid_payment_id");

-- CreateIndex
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");

-- CreateIndex
CREATE INDEX "orders_buyer_email_created_at_idx" ON "orders"("buyer_email", "created_at");

-- CreateIndex
CREATE INDEX "orders_document_id_idx" ON "orders"("document_id");

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "orders"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "orders_paid_payment_id_id_key" ON "orders"("paid_payment_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpay_payment_id_key" ON "payments"("razorpay_payment_id");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_id_order_id_key" ON "payments"("id", "order_id");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_event_id_key" ON "webhook_events"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "download_grants_token_hash_key" ON "download_grants"("token_hash");

-- CreateIndex
CREATE INDEX "download_grants_order_id_idx" ON "download_grants"("order_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_type_entity_id_occurred_at_idx" ON "audit_log"("entity_type", "entity_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_log_occurred_at_idx" ON "audit_log"("occurred_at");

-- AddForeignKey
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_paid_payment_id_id_fkey" FOREIGN KEY ("paid_payment_id", "id") REFERENCES "payments"("id", "order_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "download_grants" ADD CONSTRAINT "download_grants_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Hand-written rules. Prisma cannot express anything below this line.
-- ============================================================================

-- documents -------------------------------------------------------------------

ALTER TABLE "documents"
  ADD CONSTRAINT "documents_title_check" CHECK (char_length(btrim("title")) BETWEEN 1 AND 200),
  ADD CONSTRAINT "documents_description_check" CHECK (char_length("description") <= 5000),
  ADD CONSTRAINT "documents_price_check" CHECK ("price_paise" >= 100),
  ADD CONSTRAINT "documents_currency_check" CHECK ("currency" = 'INR'),
  ADD CONSTRAINT "documents_preview_attempts_check" CHECK ("preview_attempts" >= 0),
  -- A stale conversion can only be detected if every PROCESSING row has a start time.
  ADD CONSTRAINT "documents_processing_has_start_check"
    CHECK (("preview_status" = 'PROCESSING') = ("preview_started_at" IS NOT NULL)),
  ADD CONSTRAINT "documents_failed_has_reason_check"
    CHECK ("preview_status" <> 'FAILED' OR "preview_error" IS NOT NULL),
  ADD CONSTRAINT "documents_published_needs_preview_check"
    CHECK ("status" <> 'PUBLISHED' OR "preview_status" IN ('READY', 'NOT_APPLICABLE'));

CREATE INDEX "documents_preview_pending_idx" ON "documents" ("created_at")
  WHERE "preview_status" = 'PENDING';

-- At most one conversion at a time, even if two server instances overlap during a deploy.
CREATE UNIQUE INDEX "documents_one_processing_idx" ON "documents" ("preview_status")
  WHERE "preview_status" = 'PROCESSING';

CREATE FUNCTION documents_publish_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'PUBLISHED' AND NOT EXISTS (
    SELECT 1 FROM document_files WHERE document_id = NEW.id AND role = 'ORIGINAL'
  ) THEN
    RAISE EXCEPTION 'cannot publish a document without an original file'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "documents_publish_guard" BEFORE INSERT OR UPDATE ON "documents"
  FOR EACH ROW EXECUTE FUNCTION documents_publish_guard();

-- document_files ----------------------------------------------------------------

ALTER TABLE "document_files"
  ADD CONSTRAINT "document_files_size_check" CHECK ("size_bytes" > 0),
  ADD CONSTRAINT "document_files_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "document_files_name_check" CHECK (char_length("file_name") BETWEEN 1 AND 255),
  -- Originals and public files live under different prefixes in the bucket.
  ADD CONSTRAINT "document_files_key_prefix_check" CHECK (
    CASE "role"
      WHEN 'ORIGINAL' THEN "storage_key" LIKE 'originals/%'
      WHEN 'SAMPLE' THEN "storage_key" LIKE 'samples/%'
      ELSE "storage_key" LIKE 'previews/%'
    END
  ),
  ADD CONSTRAINT "document_files_preview_type_check" CHECK (
    "role" NOT IN ('PREVIEW_AUTO', 'PREVIEW_SELLER')
    OR "mime_type" IN ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')
  );

CREATE FUNCTION document_files_original_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.role = 'ORIGINAL' OR (TG_OP = 'UPDATE' AND NEW.role = 'ORIGINAL') THEN
    IF EXISTS (SELECT 1 FROM orders WHERE document_id = OLD.document_id) THEN
      RAISE EXCEPTION 'the original file cannot change once the document has orders'
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM documents WHERE id = OLD.document_id AND status = 'PUBLISHED')
      AND (TG_OP = 'DELETE' OR NEW.role <> OLD.role OR NEW.document_id <> OLD.document_id) THEN
      RAISE EXCEPTION 'a published document must keep its original file'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "document_files_original_guard" BEFORE UPDATE OR DELETE ON "document_files"
  FOR EACH ROW EXECUTE FUNCTION document_files_original_guard();

-- payments ----------------------------------------------------------------------

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_check" CHECK ("amount_paise" > 0),
  ADD CONSTRAINT "payments_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "payments_refund_range_check"
    CHECK ("amount_refunded_paise" BETWEEN 0 AND "amount_paise"),
  ADD CONSTRAINT "payments_fully_refunded_check"
    CHECK (("status" = 'REFUNDED') = ("amount_refunded_paise" = "amount_paise")),
  ADD CONSTRAINT "payments_refund_status_check"
    CHECK ("amount_refunded_paise" = 0 OR "status" IN ('CAPTURED', 'REFUNDED')),
  ADD CONSTRAINT "payments_captured_at_check"
    CHECK (("status" <> 'CAPTURED' OR "captured_at" IS NOT NULL)
      AND ("captured_at" IS NULL OR "status" IN ('CAPTURED', 'REFUNDED')));

CREATE INDEX "payments_needs_refund_idx" ON "payments" ("created_at") WHERE "needs_refund";

-- The payment_status enum is declared in lifecycle order
-- (CREATED < FAILED < AUTHORIZED < CAPTURED < REFUNDED), so "<" means "earlier".
-- FAILED sits below AUTHORIZED because Razorpay can authorise a failed payment late.
CREATE FUNCTION payments_update_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_id <> OLD.order_id
    OR NEW.razorpay_payment_id <> OLD.razorpay_payment_id
    OR NEW.amount_paise <> OLD.amount_paise
    OR NEW.currency <> OLD.currency THEN
    RAISE EXCEPTION 'payment identity and amount are immutable'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status < OLD.status THEN
    RAISE EXCEPTION 'payment status cannot move backwards from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.amount_refunded_paise < OLD.amount_refunded_paise THEN
    RAISE EXCEPTION 'refunded amount cannot decrease' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.captured_at IS NOT NULL AND NEW.captured_at IS DISTINCT FROM OLD.captured_at THEN
    RAISE EXCEPTION 'capture time is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "payments_update_guard" BEFORE UPDATE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION payments_update_guard();

-- orders ------------------------------------------------------------------------

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_amount_check" CHECK ("amount_paise" >= 100),
  ADD CONSTRAINT "orders_currency_check" CHECK ("currency" = 'INR'),
  ADD CONSTRAINT "orders_email_check" CHECK (
    "buyer_email" = lower("buyer_email")
    AND char_length("buyer_email") <= 254
    AND "buyer_email" ~ '^[^@[:space:]]+@[^@[:space:]]+$'
  ),
  ADD CONSTRAINT "orders_request_hash_check" CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "orders_paid_fields_check" CHECK (
    ("status" IN ('PAID', 'REFUNDED')) = ("paid_payment_id" IS NOT NULL)
    AND ("status" IN ('PAID', 'REFUNDED')) = ("paid_at" IS NOT NULL)
  ),
  ADD CONSTRAINT "orders_refunded_at_check"
    CHECK (("status" = 'REFUNDED') = ("refunded_at" IS NOT NULL)),
  ADD CONSTRAINT "orders_expired_at_check"
    CHECK ("status" <> 'EXPIRED' OR "expired_at" IS NOT NULL),
  ADD CONSTRAINT "orders_email_attempts_check" CHECK ("download_email_attempts" >= 0),
  ADD CONSTRAINT "orders_email_sent_check"
    CHECK ("download_email_sent_at" IS NULL OR "status" IN ('PAID', 'REFUNDED'));

-- Paid orders whose download email still has to be sent.
CREATE INDEX "orders_email_retry_idx"
  ON "orders" ("download_email_last_attempt_at" NULLS FIRST)
  WHERE "status" = 'PAID' AND "download_email_sent_at" IS NULL;

CREATE FUNCTION orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'orders are never deleted' USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'CREATED' THEN
      RAISE EXCEPTION 'a new order must start as CREATED' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.document_id <> OLD.document_id
    OR NEW.buyer_email <> OLD.buyer_email
    OR NEW.amount_paise <> OLD.amount_paise
    OR NEW.currency <> OLD.currency
    OR NEW.idempotency_key <> OLD.idempotency_key
    OR NEW.request_hash <> OLD.request_hash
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

CREATE TRIGGER "orders_guard" BEFORE INSERT OR UPDATE OR DELETE ON "orders"
  FOR EACH ROW EXECUTE FUNCTION orders_guard();

-- webhook_events ------------------------------------------------------------------

ALTER TABLE "webhook_events"
  ADD CONSTRAINT "webhook_events_event_id_check" CHECK (char_length("event_id") > 0),
  ADD CONSTRAINT "webhook_events_attempts_check" CHECK ("attempts" >= 0),
  ADD CONSTRAINT "webhook_events_processed_at_check"
    CHECK (("status" IN ('PROCESSED', 'IGNORED')) = ("processed_at" IS NOT NULL));

-- Everything still to be processed, including events left behind by a crash.
CREATE INDEX "webhook_events_unprocessed_idx" ON "webhook_events" ("next_attempt_at")
  WHERE "status" IN ('RECEIVED', 'FAILED');

CREATE FUNCTION webhook_events_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('RECEIVED', 'FAILED') THEN
      RAISE EXCEPTION 'an unprocessed webhook event cannot be deleted'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.event_id <> OLD.event_id OR NEW.payload <> OLD.payload THEN
    RAISE EXCEPTION 'a stored webhook event is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('PROCESSED', 'IGNORED') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'a finished webhook event cannot be reopened'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "webhook_events_guard" BEFORE UPDATE OR DELETE ON "webhook_events"
  FOR EACH ROW EXECUTE FUNCTION webhook_events_guard();

-- download_grants -----------------------------------------------------------------

ALTER TABLE "download_grants"
  ADD CONSTRAINT "download_grants_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "download_grants_expiry_check" CHECK ("expires_at" > "created_at"),
  ADD CONSTRAINT "download_grants_use_count_check" CHECK ("use_count" >= 0);

-- audit_log -----------------------------------------------------------------------

CREATE FUNCTION audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = 'check_violation';
END $$;

CREATE TRIGGER "audit_log_no_change" BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();

CREATE TRIGGER "audit_log_no_truncate" BEFORE TRUNCATE ON "audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only();
