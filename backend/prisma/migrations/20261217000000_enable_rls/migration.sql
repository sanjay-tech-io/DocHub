-- Supabase exposes the public schema through its Data API (PostgREST) to the roles
-- "anon" and "authenticated". Only the backend may touch these tables, and it connects
-- as a role that bypasses RLS. Enabling RLS with no policies denies everyone else.

ALTER TABLE "documents"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "document_files" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "download_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_log"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

-- Belt and braces: also remove the table privileges of the API roles. The roles exist
-- on Supabase only, so the block does nothing on a plain Postgres (such as the tests).
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
