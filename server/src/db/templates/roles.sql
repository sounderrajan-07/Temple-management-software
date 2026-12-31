-- =============================================================================
-- TempleOS PostgreSQL Role Template & Cutover Runbook (Manual Provisioning)
-- =============================================================================
-- DO NOT commit real passwords or execute automatically inside API startup.
--
-- NEON POSTGRESQL CUTOVER CHECKLIST (Wave 1 — Slice 7 -> Slice 8):
--   1. In Neon Console (or Neon CLI), create LOGIN roles `app_runtime` and
--      `app_migrator` with strong randomly generated passwords stored in your
--      secret manager.
--   2. Run the grants block below as `neondb_owner` (or owner of public schema).
--   3. Verify `server/src/db/migrations/0009_auth_lookup_and_rls_grants.sql` has
--      been applied so the 4 narrow SECURITY DEFINER lookup helpers exist.
--      NOTE: Those functions must remain owned by a role that can read `temples`
--      under FORCE RLS (`neondb_owner` during bootstrap, or an owner role).
--   4. Update `server/.env` (ONLY in Slice 8, after routes adopt withTenantContext):
--        DATABASE_URL=<pooled -pooler connection string for app_runtime>
--        DATABASE_MIGRATOR_URL=<DIRECT non-pooler connection string for app_migrator / neondb_owner>
--      Keep `DATABASE_MIGRATOR_URL` direct (no `-pooler`) so `-- no-transaction`
--      DDL and session-level `pg_advisory_lock` remain safe.
--   5. Before flipping traffic, run `REQUIRE_POSTGRES=true npm test` using
--      `app_runtime` as `DATABASE_URL` and confirm login/refresh/public routes,
--      tenant isolation, and SUPPORT_FINANCE_LOCKED all pass.
-- =============================================================================

-- 1. Runtime role (non-superuser, NOBYPASSRLS, DML-only — no DDL / TRUNCATE)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE app_runtime NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

-- 2. Migrator role (DDL owner for expand-and-contract migrations, isolated from API runtime)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_migrator') THEN
    CREATE ROLE app_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

-- 3. Least-privilege schema, table & sequence grants for `app_runtime`
REVOKE CREATE ON SCHEMA public FROM app_runtime;
GRANT USAGE ON SCHEMA public TO app_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;

-- Append-only / immutable tables: SELECT & INSERT only (defense-in-depth with triggers)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM app_runtime;

-- Migration metadata table: read-only / inaccessible to API runtime
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.schema_migrations FROM app_runtime;

-- Default privileges for future tables/sequences created by the migrator role
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_runtime;

-- 4. Narrow pre-auth & public lookup/audit/registration helpers (from migrations 0009, 0010, 0011 & 0012)
--    NOTE: Keep SECURITY DEFINER helpers owned by a BYPASSRLS role (e.g., neondb_owner)
--    because FORCE ROW LEVEL SECURITY applies even to table owners lacking BYPASSRLS.
REVOKE ALL ON FUNCTION public.auth_lookup_user_by_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_refresh_token(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_temple_status(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_lookup_temple_by_slug(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_list_verified_temples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_temple_activity(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_lookup_refresh_token(TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_lookup_temple_status(INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.public_lookup_temple_by_slug(TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.public_list_verified_temples() TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.touch_temple_activity(INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) TO app_runtime;

-- 5. Enable LOGIN out-of-band (replace <SECRET> via password manager / Neon CLI — NEVER commit):
--   ALTER ROLE app_runtime WITH LOGIN PASSWORD '<SECRET>';
--   ALTER ROLE app_migrator WITH LOGIN PASSWORD '<SECRET>';
