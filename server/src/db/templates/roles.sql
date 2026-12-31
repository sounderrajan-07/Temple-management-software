-- =============================================================================
-- TempleOS PostgreSQL Role Template (Reference / Manual Provisioning)
-- =============================================================================
-- DO NOT commit passwords or run automatically inside API startup.
--
-- NEON POSTGRESQL NOTES:
-- 1. Neon's default owner role (`neondb_owner`) has `rolbypassrls = true` and
--    `rolsuper = false`, `rolcreaterole = true`.
--    Because `neondb_owner` bypasses RLS even with FORCE ROW LEVEL SECURITY,
--    production and RLS test runtime traffic MUST connect as `app_runtime`.
-- 2. In Neon, create login roles & rotate passwords via the Neon Console / CLI
--    (or securely out-of-band with `ALTER ROLE ... PASSWORD`), NEVER in git.
-- 3. `DATABASE_MIGRATOR_URL` should point to `app_migrator` (or `neondb_owner`
--    during initial bootstrap). `DATABASE_URL` in API runtime should point to
--    `app_runtime`.
-- =============================================================================

-- 1. Runtime role (non-superuser, NOBYPASSRLS, DML-only)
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

-- 3. Grants for `app_runtime` (DML only — no CREATE/DROP/ALTER/TRUNCATE on public)
GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_runtime;

-- Ensure migration tracking is read-only / inaccessible to runtime
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE schema_migrations FROM app_runtime;

-- To enable login securely out-of-band (replace <SECRET> via password manager / Neon CLI):
--   ALTER ROLE app_runtime WITH LOGIN PASSWORD '<SECRET>';
--   ALTER ROLE app_migrator WITH LOGIN PASSWORD '<SECRET>';
