# SECURITY.md — Temple Management Platform Security & Compliance Specification

> **Status:** Locked (Aligned with `FEATURES.md` Q10-C, `API.md` Q1–Q5, `DATABASE.md` Q1–Q4)
> **Scope:** Web Portals, Public Website/CMS, Native Mobile Apps (Devotee & Staff), APIs, PostgreSQL, Background Workers, Webhooks, and SaaS Platform Operations.
> **Related Docs:** `plan.md`, `AGENT.md`, `PRODUCTION.md`, `FEATURES.md`, `API.md`, `DATABASE.md`, `DESIGN.md`.

---

## 1. Security Posture & Primary Threat Model

This platform manages multi-tenant temple operations, restricted charitable funds, double-entry trust ledgers, 80G donor tax records (PAN), devotee PII, precious-item custody logs, and SaaS billing. Key threat surfaces addressed in this spec:

| Threat Area | Risk | Primary Controls |
| :--- | :--- | :--- |
| **Cross-tenant data access (IDOR)** | Temple A staff or API caller reading/mutating Temple B data | App-layer `organization_id`/`temple_id` scoping + PostgreSQL `FORCE ROW LEVEL SECURITY` (`app_runtime`, non-`BYPASSRLS`) + uniform `404 RESOURCE_NOT_FOUND` masking |
| **Privileged support abuse** | Platform staff altering trust funds or viewing raw donor PII | Tenant-approved `support_grants` + 2FA OTP + `~30–60m` expiry + hard server-side Finance Lock (`403 SUPPORT_FINANCE_LOCKED`) + default PII masking on `Temple360Page` |
| **Internal financial fraud** | Self-approved refunds, shift variances, vouchers, Hundi counts, or dakshinai | Mandatory `maker_id <> checker_id` & dual-custody (`custodian_id <> witness_id`, `witness_1_id <> witness_2_id`) in API + DB `CHECK` constraints; immutable posted ledgers |
| **Session & token hijacking** | XSS cookie theft, CSRF, stolen mobile refresh tokens, leaked API keys | Web `HttpOnly; Secure; SameSite=Lax` + CSRF checks; mobile `~15m` JWT + rotating hashed refresh tokens in OS Keychain/Keystore; hashed scoped `tp_live_` API keys |
| **Booking / payment / webhook tampering** | Price spoofing, replay attacks, double-booking, spoofed callbacks | Server-derived pricing, `SELECT ... FOR UPDATE` slot holds, mandatory `Idempotency-Key` + SHA-256 payload check, raw-body HMAC verification with `~300s` replay window |
| **CMS XSS & Live Darshan injection** | Malicious scripts/iframes on public temple pages | Strict typed JSON block schema, HTML/URL sanitization, allowlisted embeds (`youtube-nocookie.com` / configured HLS CDNs), CSP headers |
| **Offline Gate QR replay** | Same QR pass reused across disconnected festival gates | Short-lived signed pass hashes, idempotent `(qr_pass_id, checkpoint_id, client_event_id)` sync, explicit `gate_scan_conflicts` queue for `event_lead` |
| **Over-exposure of devotee PII** | Phone/email/PAN leaking to priests, public walls, or CSV exports | Role-based masked serializers, `is_anonymous_public` donor wall flag, `is_pii` custom-field encryption/masking, logged exports |

---

## 2. Tracked Remediation Gates (`P0-1`–`P0-4`, `P1-6`)

Exact vulnerability ticket descriptions live in `plan.md` and `PRODUCTION.md`. Before any production launch, verify all tracked gates pass in automated tests and manual QA:

- **`P0-1`–`P0-4` (Critical launch blockers):** Confirm resolution against the original audit findings tracker, ensuring default-deny `requirePermission(resource, action)` enforcement, fail-closed tenant scoping/RLS, Finance Lock enforcement on `support_grants`, and server-derived pricing / transactional integrity.
- **`P1-6` (High-priority hardening):** Confirm resolution alongside RBAC seeding (`'website_mobile'` / `'Website & Mobile'`), `accountant` hybrid scope enforcement (`settings:write` / `rbac:write` cut while retaining `devotees:read` + logged `devotees:export`), and auth/session hardening.
- **Rule:** Production cutover stays blocked until each finding ID in `PRODUCTION.md` carries a linked regression test and sign-off timestamp.

---

## 3. Authentication, Sessions, MFA & API Keys

### 3.1 Dual-Mode Auth Transport (`API.md` Q2-C)

- **Web Browser:** `HttpOnly; Secure; SameSite=Lax` cookies. State-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) require matching allowed `Origin` (or `Referer` fallback) **and** double-submit `X-CSRF-Token`. Browser payment returns use `GET` redirects so `SameSite=Lax` cookies remain intact.
- **Native Mobile (Devotee & Staff):** Short-lived Access JWT (`~15 min`) + rotating Refresh Token (`~14–30 days`) stored strictly in OS Keychain (iOS) / Keystore (Android). Refresh tokens are stored hashed in `user_sessions`; detecting reuse of an already-rotated token revokes the entire `token_family_id`.
- **Tenant API Keys (`Q12-C`):** Passed via `Authorization: Bearer tp_live_<secret>` (`tp_test_...` for sandbox). Stored strictly as cryptographic hashes (only short prefix shown in UI), returned plaintext once at creation, scoped to explicit permissions, optional CIDR IP allowlist, and per-key rate limit. Blocked by default from `2FA` setup, RBAC edits, and `support_grants` management.
- **Ambiguous Credentials:** Requests presenting both an auth cookie and an `Authorization` header are rejected (`401 UNAUTHENTICATED` / `AMBIGUOUS_AUTH_CREDENTIALS`).

### 3.2 Passwords, Idle Timeouts & MFA / 2FA

- **Passwords:** Hash with `Argon2id` (memory-hard parameters tuned per deployment hardware). Enforce breach/common-password checks and rate-limited resets.
- **MFA / 2FA:** TOTP-based 2FA (secret stored encrypted in `mfa_credentials.totp_secret_enc`) plus hashed single-use recovery codes. **Mandatory** for `super_admin`, `support_executive`, `platform_finance`, `temple_admin`, and `accountant`; recommended/configurable for other staff roles.
- **Privileged Idle Timeout:** Configure shorter idle expiration (`~30 min`) for privileged web sessions and require fresh 2FA re-verification for high-risk actions (RBAC edits, unmasking PAN, approving large refunds, reopening locked periods, rotating API keys).

---

## 4. Support Grant Impersonation & Hard Finance Lock

Platform engineers and support staff may access a tenant's workspace solely through an explicit, audited grant:

1. **Grant Creation:** `temple_admin` creates a time-boxed `support_grants` record (`~30–60 min`, reason mandatory, assigned `support_executive` / `super_admin` ID).
2. **2FA Activation:** Assuming the grant requires platform user 2FA OTP verification (`otp_verified_at`).
3. **Runtime Guardrails:**
   - Bound server-side session carries `auth_type = 'support_grant'` and `support_grant_id`.
   - UI renders a persistent blue impersonation banner with live expiry countdown and a **"Finance Locked"** badge.
   - API middleware returns `403 SUPPORT_FINANCE_LOCKED` on mutations affecting donations, 80G, Hundi, mandates, counter shifts, variances, refunds, vouchers, GL journals, payables, bank CSV imports, dakshinai payouts, BOM costing posts, or period reopens.
   - Database sets `app.support_grant_mode = 'true'` so write policies on financial tables add defense-in-depth enforcement (`finance_locked` column carries `CHECK (finance_locked = TRUE)`).
4. **Revocation & Audit:** `temple_admin` or `super_admin` may revoke immediately; every action taken inside Support Mode logs both `actor_id` and `support_grant_id`.

---

## 5. Authorization, RBAC & Separation of Duties

- **Default-Deny Middleware:** Every non-public endpoint declares `requirePermission(resource, action)` explicitly; missing declarations fail closed (`403 PERMISSION_DENIED`) and break CI tests.
- **Role Isolation:**
  - **Tenant Roles (10):** `temple_admin`, `accountant`, `counter_staff`, `priest_coordinator`, `priest`, `storekeeper`, `event_lead`, `gate_staff`, `volunteer`, `comms_coordinator`.
  - **Platform Roles (3):** `super_admin`, `support_executive`, `platform_finance` (strictly isolated from tenant trust GL endpoints).
- **Locked Hybrid/Seed Rules:**
  - `accountant` retains finance, recon, GL, reporting, and Devotee read + logged CSV export permissions, while `settings:write` and `rbac:write` remain denied (`403`).
  - Module key `'website_mobile'` (display label `'Website & Mobile'`) is seeded deterministically for every new tenant.
  - Disabled operating-mode modules (`Small` / `Medium` / `Large`) return `403 MODULE_NOT_ENABLED` regardless of role grant.
- **Separation of Duties (Dual Control):**
  - `maker_id <> checker_id` enforced on refund approvals, shift variance/reopen approvals, expense vouchers, period reopens, vendor bills, dakshinai payouts, and stock adjustments above threshold.
  - `witness_1_id <> witness_2_id` on Hundi counts; `custodian_id <> witness_id` on precious-item vault movements; `handed_over_by <> received_by` on safe drops.
- **Automation Safety (`Q12-C`):** Workflow automation rules explicitly cannot bypass `maker ≠ checker`, period locks, channel consent, or tenant message credit caps.

---

## 6. Tenant Isolation, Encryption & PII Protection

### 6.1 Multi-Layer Tenant Isolation

- Runtime DB connections use `app_runtime` (non-superuser, no `BYPASSRLS`).
- Every transaction executes `SET LOCAL` (`app.role_scope`, `app.current_org_id`, `app.current_temple_id`, `app.current_user_id`, `app.support_grant_mode`) so pooled connections do not carry stale state.
- Cross-tenant `:templeId` or foreign record probes return uniform `404 RESOURCE_NOT_FOUND` (matching shape & message) to reduce tenant/record enumeration exposure.
- Body vs URL `temple_id` / `organization_id` mismatches fail immediately (`422 TENANT_PARAM_MISMATCH`).

### 6.2 Field-Level Encryption & Key Management

- **In Transit:** TLS 1.2+ (prefer TLS 1.3) with HSTS on public sites, portals, and APIs.
- **At Rest:** Encrypted PostgreSQL volumes, encrypted object storage, and encrypted backups.
- **Envelope Encryption (`AES-256-GCM`):** Versioned format `v1:<dek_id>:<base64(nonce + ciphertext + auth_tag)>` protects PAN (`devotees`, `donations`, `receipt_snapshots`), addresses/contacts where marked `*_enc`, TOTP secrets, gateway mandate tokens, webhook secrets, and `custom_field_values` where `is_pii = true`.
- **Key Separation:** Store master KEK in a managed KMS / Vault (never in Git, container images, or DB). Maintain a separate pepper secret for `HMAC-SHA256` blind indexes (`pan_hash`, `mobile_hash`, `email_hash`).
- **Key Rotation Procedure:** Rotate DEKs periodically by issuing a new `dek_id` for new writes (older `v1:` rows remain readable via KMS-wrapped historical DEKs), and document emergency recovery/escrow access with at least 2 authorized key custodians.

### 6.3 PII Masking & Safe Anonymization

- **`Temple360Page`:** Phone, email, address, PAN, and `is_pii` custom fields render masked by default; unmasking requires privileged permission, reason code, and creates an immutable `audit_logs` entry.
- **Priest Sankalpam Queue:** Masks devotee phone, email, address, PAN, and financial totals — showing only ritual-required fields (name, Gothram, Nakshatram, Rasi, family list).
- **Public Donor Wall:** Hides donor identity when `is_anonymous_public = true`, retaining internal `devotee_id` & ledger links.
- **Account Deletion Workflow:** Scrubs live PII on `devotees` (`anonymized_at`, null `*_enc`/`*_hash`, scrub `is_pii` custom fields) while keeping immutable `receipts`, `receipt_snapshots`, and `journal_lines` intact for statutory retention.

---

## 7. Application, CMS, Mobile & Webhook Hardening

- **HTTP Security Headers:** Strict `Content-Security-Policy` (restricting `frame-src` exclusively to `https://www.youtube-nocookie.com` and configured HLS CDNs for Live Darshan), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`, and `X-Frame-Options: DENY` on admin/staff portals.
- **CMS Sanitization (`Q8-C`):** Validate page builder payloads against typed JSON block schemas; disallow raw `<script>` / arbitrary inline event handlers / `javascript:` URLs; publish strictly via versioned snapshots.
- **File Uploads (Bills, Photos, Bank/Onboarding CSVs):** Enforce allowlisted MIME types + magic-byte checks, size limits, virus/malware scan hook, randomized storage keys (never user-supplied paths), private object buckets with short-lived pre-signed download URLs, and CSV formula-injection neutralization (`=`, `+`, `-`, `@` prefix escaping) on exports.
- **Rate Limits & Concurrency (`API.md` Q4-C):** Shared Redis sliding-window limits by plan tier (`Small`/`Medium`/`Large`) with tight Auth/OTP/reset buckets, mandatory `Idempotency-Key` + SHA-256 payload check on `POST`/`PATCH`, and mandatory `If-Match` `ETag` on `PATCH`/`PUT`.
- **Webhooks (`API.md` Q5-B):**
  - Inbound: Verify provider HMAC on raw bytes before JSON parsing; deduplicate `(provider, provider_event_id)`; ACK asynchronously (`202`/`200`).
  - Outbound: Sign `${t}.${raw_body}` with HMAC-SHA256 (`X-Webhook-Signature: t=...,v1=...`); advise consumers to enforce `~300s` replay tolerance; retry with exponential backoff (`~24h`) into DLQ.
  - Block outbound webhook URLs targeting private/link-local/loopback IP ranges (SSRF protection) and require HTTPS in production.
- **Native Mobile Apps (`Q8-C`):** Use OS Keychain/Keystore for tokens, keep real native screens (avoid pure WebView wrappers), disable backup extraction of auth caches where supported, enforce minimum supported app version checks via `/api/v1/mobile/bootstrap`, and sign releases using organization-owned developer accounts.
- **Offline Gate QR (`Q6-C`):** Cache only short-lived signed pass hashes (no raw devotee contact lists/PAN) on authorized gate devices, clear local caches after event close, and route concurrent offline duplicates to `gate_scan_conflicts`.

---

## 8. Audit Logging, Anomaly Detection & Backups

- **Immutable Audit Trail (`audit_logs`):** Partitioned monthly, protected by immutability triggers (`BEFORE UPDATE OR DELETE`). Captures `actor_id`, `actor_role`, `auth_type`, `support_grant_id`, `action`, `resource`, `resource_id`, sanitized `before_diff` / `after_diff`, `reason`, `request_id`, `ip_addr`, and `user_agent`.
- **Log Hygiene:** Redact passwords, OTPs, cookies, bearer tokens, API keys, PAN, raw mobile/email, and webhook secrets in app logs, APM traces, and error payloads. Outside local dev, strip stack traces and SQL errors from HTTP responses.
- **Anomaly Alerts (`security_anomalies`):** Alert `super_admin` / `temple_admin` on repeated failed logins/2FA, spikes in bulk CSV exports, unusual unmasking bursts on `Temple360Page`, repeated cross-tenant `404` probes, refresh-token reuse detections, and outbound DLQ bursts.
- **Backups & Disaster Recovery (`DATABASE.md` Q4-B):** Daily encrypted physical base backups + continuous WAL archiving (configurable RPO target `~5–15 min`) stored in a separate-account immutable bucket. Verify regularly via isolated restore drills logged in `backup_restore_drills` (checking row counts, `SUM(debits) == SUM(credits)`, and RLS enforcement).
- **Compliance Archive Before Drop:** Export old `audit_logs` partitions to compressed, encrypted, checksum-verified cold storage before detaching per `retention_policies`.

---

## 9. Regulatory & Legal Review Checklist *(Verify with CA / Legal Before Launch)*

Statutory requirements change periodically and depend on each trust's registration; treat every item below as a configurable system requirement to validate with qualified counsel/CA prior to production:

- **Indian Data Protection (DPDP Act & Rules):** Multilingual (EN/Tamil) privacy notices, granular channel consent logs, accessible withdrawal/deletion workflows, breach reporting SOP, and avoidance of unnecessary sensitive fields in custom CRM profiles.
- **Charitable Trust / Tax (80G, Form 10BD, State Trust Boards):** Configurable cash-donation warning thresholds, distinct 80G serial sequences, CA review of starter Chart of Accounts, annual 80G statement & Form 10BD CSV mapping, and Tally/Zoho export schemas.
- **Telecom & Messaging (TRAI DLT / WhatsApp Business):** Registered entity/headers and separate approved DLT template IDs for English and Tamil SMS routes; explicit opt-in templates for WhatsApp; quiet-hour enforcement on promotional broadcasts.
- **SaaS GST Billing:** Keep `saas_invoices` (platform GST billing) strictly separated from temple trust `receipts` and `80G` records.
- **App Stores (Apple / Google):** Verify current Apple App Store Review Guidelines (container/picker vs own developer account for white-label apps) and Google Play target API / developer verification rules prior to each release.

---

## 10. Incident Response & Pre-Launch Security CI Gate

### 10.1 Incident Response Flow

| Severity | Examples | Initial Action | Escalation & Follow-Up |
| :--- | :--- | :--- | :--- |
| **Sev 1 (Critical)** | Confirmed cross-tenant leak, leaked master KEK/DB creds, unauthorized financial write, active ransomware | Contain immediately (revoke affected keys/grants/sessions, disable compromised endpoint/tenant), preserve logs & snapshots | Notify leadership + legal counsel; assess statutory breach-notification timelines; rotate secrets; post-incident root-cause report |
| **Sev 2 (High)** | Repeated credential stuffing, anomalous bulk CSV export, failed restore drill, spoofed inbound webhook attempts | Throttle/block source IPs, revoke sessions, verify `audit_logs` & `inbound_webhook_events` via `request_id` | Patch gap + regression test; notify affected `temple_admin` if data/access impacted |
| **Sev 3 (Medium)** | Dependency CVE (non-exposed), minor CSP mismatch, stale API key past policy | Track in backlog with remediation owner and target sprint | Verify fix in CI dependency/SAST scan |

### 10.2 Mandatory Security CI & Go-Live Checklist

- SAST, secret-scanning (no committed keys/KMS creds), and dependency vulnerability checks pass.
- Fail-closed RLS tests confirm unset `app.current_temple_id` returns `0` rows and cross-tenant probes return uniform `404`.
- `requirePermission(resource, action)` coverage test fails if any non-public route omits a mapping.
- `support_grants` test verifies financial writes return `403 SUPPORT_FINANCE_LOCKED`.
- `maker ≠ checker` and dual-custody DB `CHECK` tests pass, plus immutability triggers block `UPDATE`/`DELETE` on ledger/receipt/audit tables.
- Ambiguous cookie + `Authorization` header returns `401`; missing `Idempotency-Key` returns `400`; payload mismatch returns `422`; missing `If-Match` returns `428`; stale `ETag` returns `409`.
- Fresh restore drill recorded as `passed` in `backup_restore_drills` prior to go-live (`PRODUCTION.md` gate).
