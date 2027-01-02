-- =============================================================================
-- TempleOS PostgreSQL Role Template & Cutover Runbook (Manual Provisioning)
-- =============================================================================
-- DO NOT commit real passwords or execute automatically inside API startup.
--
-- NEON POSTGRESQL CUTOVER CHECKLIST (Wave 1 — Slice 8d-1 -> Slice 8d-2):
--   1. In Neon Console (or Neon CLI), create LOGIN roles `app_runtime` and
--      `app_migrator` with strong randomly generated passwords stored in your
--      secret manager.
--   2. Run the grants block below as `neondb_owner` (owner of public schema).
--   3. Verify migrations `0009`–`0020` have been applied so all 15 narrow
--      SECURITY DEFINER helpers exist and remain owned by a BYPASSRLS role
--      (`neondb_owner`). Do NOT transfer ownership of those 15 functions to a
--      NOBYPASSRLS `app_migrator`, because FORCE ROW LEVEL SECURITY applies
--      even to table owners lacking BYPASSRLS. (Migration `0019` adds no new
--      helpers or grants — existing table grants cover the 3 comms tables.)
--   4. BOOT GUARD:
--      Set `SKIP_INIT_DB=true` in `server/.env` so `ensureReady()` in
--      `server/src/index.js` runs only a lightweight `SELECT 1` instead of
--      `initDatabase()` (which would otherwise fail with 42501 DDL errors
--      under NOBYPASSRLS `app_runtime`).
--   5. Update `server/.env` (ONLY in Slice 8d-2, after provisioning roles):
--        SKIP_INIT_DB=true
--        DATABASE_URL=<pooled -pooler connection string for app_runtime>
--        DATABASE_MIGRATOR_URL=<DIRECT non-pooler connection string for neondb_owner / app_migrator>
--      Keep `DATABASE_MIGRATOR_URL` direct (no `-pooler`) so `-- no-transaction`
--      DDL and session-level `pg_advisory_lock` remain safe.
--   6. Before flipping traffic, run `REQUIRE_POSTGRES=true` smoke checks using
--      `app_runtime` as `DATABASE_URL` and confirm health, login/refresh,
--      public discovery, tenant isolation, and SUPPORT_FINANCE_LOCKED pass.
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
--    Note: `pg_advisory_xact_lock` (used by POST /bookings capacity serialization)
--    is executable by PUBLIC/app_runtime by default and requires no extra grant.
REVOKE CREATE ON SCHEMA public FROM app_runtime;
GRANT USAGE ON SCHEMA public TO app_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;

-- Append-only / immutable tables: SELECT & INSERT only (defense-in-depth with triggers)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM app_runtime;

-- Migration metadata table: completely inaccessible to API runtime
REVOKE ALL PRIVILEGES ON TABLE public.schema_migrations FROM app_runtime;

-- Default privileges for future tables/sequences created by `neondb_owner`
-- (active DATABASE_MIGRATOR_URL role in Neon). Reminder: inside any future
-- migration creating an append-only/immutable table, immediately REVOKE
-- UPDATE, DELETE, TRUNCATE from `app_runtime`!
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_runtime;

-- If future migrations execute as `app_migrator` instead of `neondb_owner`, also run as `neondb_owner`:
--   ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator IN SCHEMA public
--     GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
--   ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator IN SCHEMA public
--     GRANT USAGE, SELECT ON SEQUENCES TO app_runtime;

-- 4. Narrow pre-auth & public lookup/audit/registration/slot/cancel helpers (from migrations 0009–0020)
--    NOTE: Keep all 15 SECURITY DEFINER helpers owned by a BYPASSRLS role (e.g., neondb_owner)
--    because FORCE ROW LEVEL SECURITY applies even to table owners lacking BYPASSRLS.
REVOKE ALL ON FUNCTION public.auth_lookup_user_by_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_refresh_token(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_session_by_jti(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_temple_status(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_lookup_temple_by_slug(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_list_verified_temples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_list_temple_priests(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_register_devotee(INT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_temple_activity(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_seva_slot(INT, INT, DATE, TEXT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_seva_slot(INT, INT, DATE, TEXT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.devotee_cancel_own_booking(INT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_lookup_refresh_token(TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_lookup_session_by_jti(TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_lookup_temple_status(INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.public_lookup_temple_by_slug(TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.public_list_verified_temples() TO app_runtime;
GRANT EXECUTE ON FUNCTION public.public_list_temple_priests(INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_register_devotee(INT, TEXT, TEXT, TEXT, TEXT, TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.touch_temple_activity(INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.reserve_seva_slot(INT, INT, DATE, TEXT, INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.release_seva_slot(INT, INT, DATE, TEXT, INT) TO app_runtime;
GRANT EXECUTE ON FUNCTION public.devotee_cancel_own_booking(INT, TEXT) TO app_runtime;

-- 5. Enable LOGIN out-of-band (replace <STRONG_RANDOM_PASSWORD> via password manager / Neon CLI — NEVER commit):
--   ALTER ROLE app_runtime WITH LOGIN PASSWORD '<STRONG_RANDOM_PASSWORD>';
--   ALTER ROLE app_migrator WITH LOGIN PASSWORD '<STRONG_RANDOM_PASSWORD>';
