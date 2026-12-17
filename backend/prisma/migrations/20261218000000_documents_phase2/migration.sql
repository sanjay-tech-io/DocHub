-- Phase 2: page count, admin sessions and the write-ahead record of storage objects.

ALTER TABLE "documents" ADD COLUMN "page_count" INTEGER;
-- Copied from the original file at upload, so public queries never read an ORIGINAL row.
ALTER TABLE "documents" ADD COLUMN "file_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "documents" ADD COLUMN "file_mime" TEXT NOT NULL DEFAULT 'application/octet-stream';
ALTER TABLE "documents" ADD COLUMN "file_size_bytes" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "documents"
  ADD CONSTRAINT "documents_page_count_check" CHECK ("page_count" IS NULL OR "page_count" > 0);

CREATE TYPE "upload_status" AS ENUM ('ISSUED', 'COMPLETING', 'DONE', 'ABANDONED');

CREATE TABLE "admin_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "token_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_sessions_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "admin_sessions_token_hash_key" ON "admin_sessions"("token_hash");
CREATE INDEX "admin_sessions_expires_at_idx" ON "admin_sessions"("expires_at");

CREATE TABLE "uploads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "storage_key" TEXT NOT NULL,
    "purpose" "file_role" NOT NULL,
    "file_name" TEXT,
    "declared_size" BIGINT,
    "document_id" UUID,
    "status" "upload_status" NOT NULL DEFAULT 'ISSUED',
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "uploads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "uploads_declared_size_check" CHECK ("declared_size" IS NULL OR "declared_size" > 0)
);
CREATE UNIQUE INDEX "uploads_storage_key_key" ON "uploads"("storage_key");
CREATE INDEX "uploads_status_expires_at_idx" ON "uploads"("status", "expires_at");

-- Same rule as every other table: only the backend (which bypasses RLS) may read them.
ALTER TABLE "admin_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "uploads"        ENABLE ROW LEVEL SECURITY;
