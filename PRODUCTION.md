# PRODUCTION.md — Deployment, Security & Operations Readiness

> **Purpose:** Pre-launch and production operations checklist for the Temple Management Platform. Every **P0 Blocker** must be verified before going live with real temples or devotees.

## 1. Go-Live Blockers (P0 Security Gate)

Do **not** deploy to production until all items below pass verification:

* [ ] **`P0-1` (RBAC Escalation):** `PATCH /api/rbac/users/:id/role` strictly rejects all `platform_*` roles from tenant callers.
* [ ] **`P0-2` (Platform Boundary):** Platform roles (`super_admin`, `support_executive`, `platform_finance`) are blocked from direct writes on tenant admin, finance, and RBAC routes (even with `?templeId=N`).
* [ ] **`P0-3` (Devotee Auth & Pricing):**
  * `POST /api/bookings` and `POST /api/donations` require authenticated `devotee` login (`req.user.id`).
  * Server derives prices strictly from the database (ignores client `amount`, `status`, `is_80g`).
  * Payment stays `pending` until payment gateway webhook verification; ledger entries use an **atomic receipt sequence**.
* [ ] **`P0-4` (Auth Hardening):**
  * Rate limiting enabled on `/api/auth/login`, `/api/auth/register`, and OTP/2FA endpoints.
  * Minimum password policy enforced.
  * `user_sessions` / `jti` active so role changes immediately revoke tokens.
  * `two_fa_secret` encrypted at rest (no plaintext TOTP secrets in DB).
  * Mandatory 2FA enabled for all `super_admin` accounts.
* [ ] **`P1-6` (Tenant-Scoped RBAC):** `role_permissions` migrated to `organization_id` / `temple_id` scoping (no global mutation across temples).
* [ ] **Support Grant Impersonation:** Impersonation requires an active temple-approved `support_grants` row + verified 2FA TOTP + auto-expiry + finance routes locked + full audit logging.
* [ ] **PII Masking:** `Temple360Page` masks user emails/phones by default; unmasking emits an audit log.
* [ ] **CSV Export Split:** Export endpoints use a dedicated logged `export` permission (not bundled under `Settings & RBAC` view).

## 2. Environment & Secrets Configuration

* **Never commit secrets** (`.env`, API keys, DB passwords, JWT secrets, payment keys, encryption keys) to git.
* Configure separate environments: `development`, `staging`, `production`.
* **Required Production Secrets:**
  * `DATABASE_URL` (TLS-enabled connection string, least-privilege DB user)
  * `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` (strong random, rotated periodically)
  * `TOTP_ENCRYPTION_KEY` (AES-256-GCM key for encrypting `two_fa_secret` at rest)
  * `PAYMENT_GATEWAY_KEY` & `PAYMENT_WEBHOOK_SECRET` (verify webhook signatures strictly)
  * `ALLOWED_ORIGINS` (strict CORS allowlist — never `*` in production)
* Set `NODE_ENV=production`, `secure` + `httpOnly` + `sameSite` cookies where applicable, and enable HTTPS/HSTS.

## 3. Database Migrations, Backups & Recovery

1. **Migration Discipline:**
   * Take an automated DB snapshot **before** running any production migration.
   * Run migrations in `staging` first and verify `Small` / `Medium` / `Large` entitlement defaults remain intact.
   * Keep migrations reversible (`up` / `down`).
2. **Backups:**
   * Automated daily encrypted database backups with point-in-time recovery (PITR) enabled.
   * Minimum 30-day retention (longer for financial ledger / 80G receipt records per compliance needs).
   * Perform a **quarterly restore test** into an isolated staging DB to verify backups actually work.
3. **Seed Safety:**
   * Production startup must **never** overwrite tenant-customized `role_permissions`.
   * Confirm inactive V1 platform roles (`platform_admin`, `read_only_auditor`) remain disabled/hidden.

## 4. Monitoring, Logging & Audit Trails

* **Application Health:** Expose `/health` (liveness) and `/ready` (DB connectivity) endpoints with uptime alerting.
* **Structured Logging (No PII Leakage):**
  * Never log passwords, JWTs, OTPs, raw TOTP secrets, or payment card/UPI details.
  * Log request ID, `user_id`, `organization_id`, `temple_id`, HTTP status, and latency.
* **Mandatory Audit Events (Append-Only):**
  * RBAC edits, custom role creation/modification, and user role changes (plus session revocation).
  * `maker ≠ checker` finance approvals, cash variance overrides, voids, discounts, refunds, and closed shift reopens.
  * Priest schedule conflict overrides (with mandatory reason).
  * Support grant creation/revocation, 2FA impersonation start/end, and every impersonated action.
  * `Temple360Page` PII unmasking and CSV exports.
* **Alerts:** Configure immediate alerts for repeated `401`/`403` spikes, payment webhook failures, `5xx` error bursts, and DB connection saturation.

## 5. Pre-Release Smoke Test (Per Deployment)

1. **Cross-Tenant Isolation:** Verify User A (Temple 1) receives `403`/`404` when attempting to read or mutate Temple 2 resources.
2. **Counter Shift Hybrid Close:**
   * Normal shift within variance threshold self-locks with immutable snapshot.
   * High variance / void / reopen requires `temple_admin` or `accountant` approval (`maker ≠ checker`).
3. **Devotee Flow:**
   * Public visitor can browse sevas/festivals without login.
   * Booking/donation redirects to login, calculates price server-side, stays `pending` until verified webhook, and issues an atomic receipt number.
4. **Support Access:**
   * Direct platform write to tenant ledger fails (`403`).
   * Temple-granted + 2FA impersonation opens read/support view with finance blocked and audit entry recorded.
5. **Rollback Plan:** Confirm previous container/build artifact is tagged and DB backup snapshot ID is recorded before switching traffic.