# TempleOS `app_runtime` Cutover & Rollback Runbook

This runbook switches the API server from `neondb_owner` (`BYPASSRLS`) to the least-privilege `app_runtime` (`NOBYPASSRLS`) PostgreSQL role on Neon.

## 1. Current Verified State (Migration `0019`)

- **Migrations applied:** `0001` through `0019` (`applied=0, skipped=19` idempotent).
- **Schema security:** **48** public tables (**43** with `ENABLE + FORCE ROW LEVEL SECURITY`, **5** global platform/metadata tables non-RLS: `schema_migrations`, `subscription_plans`, `platform_settings`, `platform_role_permissions`, `platform_broadcasts`) and **44** sequences.
- **`SECURITY DEFINER` helpers:** **14** narrow helpers (migrations `0009`–`0018`), all owned by `neondb_owner` (`BYPASSRLS`), `search_path = public, pg_temp`, `EXECUTE` revoked from `PUBLIC`.
- **Boot guard:** `SKIP_INIT_DB=true` skips `initDatabase()` DDL/seeding inside `ensureReady()` so the API boots cleanly with zero DDL privileges.
- **Note on existing suites:** Temporary-role tests (`wave1*`, `m00*`, `s8*`) execute `CREATE ROLE` / `DROP ROLE` fixtures and therefore require `neondb_owner` during automated test runs, not `app_runtime`.

## 2. Neon SQL Editor Provisioning

1. Open the Neon SQL Editor (connected as `neondb_owner`).
2. Execute [`server/src/db/templates/roles.sql`](../server/src/db/templates/roles.sql).
   - Creates/enforces `app_runtime` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`) and `app_migrator`.
   - Grants DML on all `public` tables and `USAGE, SELECT` on all sequences.
   - Revokes `UPDATE, DELETE, TRUNCATE` on `public.audit_logs` and `public.inventory_movements`.
   - Revokes `ALL PRIVILEGES` on `public.schema_migrations`.
   - Sets `ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner` for future tables/sequences.
   - Grants `EXECUTE` on all 14 `SECURITY DEFINER` helpers to `app_runtime`.
3. Enable `LOGIN` out-of-band with a strong random password stored in your secret manager (never commit passwords):
   ```sql
   ALTER ROLE app_runtime WITH LOGIN PASSWORD '<STRONG_RANDOM_PASSWORD>';
   ```
4. Verify role flags (must show `rolsuper = false`, `rolbypassrls = false`, `rolcreatedb = false`, `rolcreaterole = false`, `rolcanlogin = true`):
   ```sql
   SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolcanlogin
   FROM pg_roles
   WHERE rolname = 'app_runtime';
   ```
5. Verify helper ownership stays on `neondb_owner` (`BYPASSRLS`):
   ```sql
   SELECT p.proname, r.rolname AS owner, r.rolbypassrls, p.prosecdef,
          has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec
   FROM pg_proc p
   JOIN pg_namespace n ON n.oid = p.pronamespace
   JOIN pg_roles r ON r.oid = p.proowner
   WHERE n.nspname = 'public' AND p.prosecdef = TRUE
   ORDER BY p.proname;
   ```
   Confirm all **14** rows show `owner = 'neondb_owner'`, `rolbypassrls = true`, `prosecdef = true`, `pub_exec = false`.

## 3. Environment Variables

Configure these in your deployment environment / secret manager (never commit real values):

| Variable | Value / Requirement |
| --- | --- |
| `DATABASE_URL` | Neon **pooled** (`-pooler`) connection string for `app_runtime` |
| `DATABASE_MIGRATOR_URL` | Neon **direct** (non-`-pooler`) connection string for `neondb_owner` (preserves `BYPASSRLS` ownership of the 14 `SECURITY DEFINER` helpers and safe `-- no-transaction` / session-lock DDL) |
| `SKIP_INIT_DB` | `true` (mandatory under `app_runtime`) |
| `AUDIT_HMAC_SECRET` | Strong random secret (recommended separate from `JWT_SECRET` so future JWT rotations preserve failed-login HMAC correlation) |
| `ALLOW_LEGACY_IMPERSONATION` | Unset or `false` (default) |

## 4. Subscription Lifecycle Scheduler

- When `SKIP_INIT_DB=true`, the in-process 6-hour `setInterval` lifecycle scheduler still runs safely under `withTenantContext({ roleScope: 'platform' })`.
- To trigger the lifecycle job via external cron / Render Cron / GitHub Actions instead (or manually):
  ```bash
  cd server && npm run lifecycle:run
  ```

## 5. Post-Cutover Smoke Verification

1. **Migration runner uses direct `DATABASE_MIGRATOR_URL` and is a no-op:**
   ```bash
   cd server && npm run db:migrate
   ```
   Expected: `applied=0 (none), skipped=19, usedMigratorUrl=true`.
2. **Health & public discovery (no auth):**
   - `GET /api/health` → `200`
   - `GET /api/v1/health` → `200`
   - `GET /api/temples` → `200` (verified temples only, no secrets)
3. **Auth & tenant isolation:**
   - `POST /api/auth/login` with valid credentials → `200` (failed login logs masked HMAC identifier, never raw email/password)
   - `GET /api/admin/config` with tenant token → `200`
   - `PATCH /api/donations/:id/status` as devotee → `403`; cross-temple staff → `404 RESOURCE_NOT_FOUND`
4. **Database least-privilege boundary (`42501` checks as `app_runtime`):**
   - `CREATE TABLE public._probe (id int)` → fails `42501`
   - `SELECT * FROM public.schema_migrations` → fails `42501`
   - `DELETE FROM public.audit_logs` → fails `42501` (and trigger `55000` even for owners)
   - `UPDATE public.inventory_movements SET quantity = 0` → fails `42501`
   - `SELECT * FROM public.bookings` under `role_scope = 'devotee'` with no `app.current_user_id` → `0` rows

## 6. Instant Rollback

All migrations `0001`–`0019` are backward-compatible with `neondb_owner`.

1. Restore the previous Neon **pooled** `neondb_owner` URL in `DATABASE_URL`.
2. Restart the API service.
3. Confirm `GET /api/health` and `GET /api/v1/health` return `200`.
4. Leave `app_runtime` provisioned (or run `ALTER ROLE app_runtime NOLOGIN;`) while diagnosing.
