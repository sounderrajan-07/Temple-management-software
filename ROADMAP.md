# ROADMAP.md — Temple Management Platform Phased Delivery Plan

> **Status:** Locked (Zero Scope Cut — Q1–Q12 Aligned with `FEATURES.md`, `API.md`, `DATABASE.md`, `SECURITY.md`)
> **Strategy:** Deliver the full locked **Option B + Theatre (Q1)** and **Option C (Q2–Q12)** footprint in controlled waves so security, financial invariants, and launch quality stay protected.
> **Estimate Note:** Sprint/week bands below are relative planning estimates for scoping, not fixed contractual calendar commitments; adjust based on actual team size and external approval lead times.

---

## 1. Active Baseline (Completed Docs & Current Workstream)

- **Locked Specification Set:** `plan.md`, `AGENT.md`, `PRODUCTION.md`, `DESIGN.md` (**Sacred Ivory** & **Karthigai Deepam Glow** + 8 custom tone variables, Hoteller-inspired layout rhythm), `FEATURES.md` (12/12), `API.md` (5/5), `DATABASE.md` (4/4), `SECURITY.md`, `ROADMAP.md`, and `README.md`.
- **In-Flight Frontend Workstream:** Review and sign off on the `agy` all-pages UI/UX and browser verification pass across logged-in admin, super-admin, and public pages (confirming color contrast, EN/Tamil layout fit, and responsive breakpoints).

---

## 2. Wave Overview

| Wave | Target Release | Primary Goal | Indicative Effort Band | Exit Gate |
| :--- | :--- | :--- | :--- | :--- |
| **Wave 0** | Internal Ready | UI polish review, `P0-1`–`P0-4` / `P1-6` fixes, DB/RLS/API foundation | ~2–4 weeks | CI gates green + OpenAPI 3.1 + RLS fail-closed verified |
| **Wave 1** | **V1.0 — Launch Core** | Production-safe core temple ops, bookings, 80G, shifts, CRM, priests, single-store + QR, transactional comms, CMS/PWA, SaaS billing | ~8–12 weeks | Pilot temple UAT + CA review + restore drill passed (`PRODUCTION.md`) |
| **Wave 2** | **V1.1 — Full ERP Depth** | Double-entry GL, budgets, payables, Tally/Zoho, mandates, Form 10BD, CRM tiers/custom fields, rotations/dakshinai, multi-store/FEFO/BOM/vault/volunteers, drip/wallet | ~8–12 weeks | CA trial-balance UAT + parallel BOM/offline-QR stress tests |
| **Wave 3** | **V1.2 — Ecosystem & Native Scale** | Drag-and-drop multi-page CMS, Live Darshan SSE board, native Play Store / App Store apps, self-serve add-ons/org billing, custom BI/replicas, API keys/webhooks/automations | ~8–14 weeks | Store approvals + load test + webhook DLQ soak test |
| **Phase 2** | Deferred Backlog | Waitlist queues, exact mandapam seat/row maps & future scale enhancements | TBD post-V1.2 | Demand-validated per tenant feedback |

---

## 3. Detailed Wave Breakdown

### Wave 0 — Foundation, UI Sign-Off & Security Hardening

- Review and merge `agy` UI/UX polish pass (`sacred-ivory` on portals, `karthigai-deepam` on public site, EN/Tamil typography & responsive checks).
- Close tracked **`P0-1`–`P0-4`** and **`P1-6`** findings from `plan.md` / `PRODUCTION.md`.
- Stand up PostgreSQL core conventions: `app_runtime` (non-`BYPASSRLS`) / `app_migrator` roles, `SET LOCAL` RLS helpers, prefixed ULID `TEXT COLLATE "C"` PKs, `NUMERIC(14,2)` money types, `idempotency_keys` daily/weekly partition setup, and expand-and-contract migration pipeline.
- Seed baseline RBAC catalog: 10 tenant roles, 3 platform roles, `accountant` hybrid cut (`settings:write`/`rbac:write` denied), and **`'website_mobile'` (`'Website & Mobile'`)** module key.
- Ship unified auth pipeline (Web cookies + CSRF, Mobile JWT + rotating refresh, `support_grants` + 2FA OTP + `403 SUPPORT_FINANCE_LOCKED`), standardized `{ data, meta, request_id }` / `{ error, request_id }` envelope, `If-Match` `ETag` helper, cursor pagination helper, Redis sliding-window limiter, and CI-generated OpenAPI 3.1 skeleton.

### Wave 1 — V1.0 Launch Core

- **M1 Bookings & Sevas (Complete):** Slot capacity, live availability tags, 10-min `pending` hold (`SELECT ... FOR UPDATE` + lazy/background reaper), Online vs Counter quotas, cutoff, 1x self-reschedule, approval-based cancel/refund (`maker ≠ checker`), signed QR pass issuance.
- **M2 Donations & Hundi (Core):** One-time online/counter donations, funds, public donor wall privacy flag, 80G receipt PDFs + atomic serial sequence + `receipt_snapshots`, reversal/reissue, dual-witness Hundi counting log.
- **M3 Counter Shifts & Finance (Core):** Opening float, mode totals, self-close snapshot, variance reason codes & approval queue, mid-day safe drops, bank/UTR/cheque reconciliation, fund-tagged expense vouchers + bill attachment threshold, daily/monthly period locks.
- **M4 Devotees 360° (Core):** Digital ID, family/Gothram/Nakshatram/Rasi, important dates, consent toggles, logged CSV export (`accountant` permitted), duplicate detection & admin merge (`devotee_merge_log`), safe PII anonymization workflow, counter walk-in record + claim link.
- **M5 Priest Ops (Core):** Profiles/skill/language tags, roster calendar, overlap override with mandatory reason, leave notice + replacement queue, mobile Today's Sankalpam Queue (PII masked) with completion check-off.
- **M6 Temple Ops (Core):** Single-store inventory, low-stock alerts, Prasadam stock count, Annadhanam meal slot counter, online + offline signed-hash Gate QR check-in with conflict log, basic volunteer roster & shifts.
- **M7 Comms & Inbox (Core):** Pluggable adapter interface, transactional SMS/Email/WhatsApp, EN/Tamil Template Manager with DLT IDs, announcements, two-way support inbox with `sla_due_at` & Overview `>4h overdue` counters, consent & quiet-hour checks.
- **M8 Website & Mobile Web:** Fixed/structured section CMS (EN/Tamil, draft → publish preview, SEO meta, scheduled banners), platform subdomain, theme switcher, responsive mobile web / PWA (QR pass offline cache + Sankalpam + Gate scanner).
- **M9 SaaS Platform & Billing (Core):** Tenant onboarding wizard (`Small`/`Medium`/`Large`), plan & module feature-flag matrix, GST-ready SaaS invoicing (isolated from trust receipts), grace → soft-restrict → suspend lifecycle, `Temple360Page` default PII masking.
- **M10 Security & Ops (Core):** Envelope encryption (`AES-256-GCM`) + HMAC blind indexes, partitioned `audit_logs` + anomaly alerts, daily physical + WAL backups & first logged `backup_restore_drills` pass.
- **M11 Core Reports:** Role-scoped dashboards (backed by `daily_*` rollups), daily collection, shift variance, recon, donation summary, annual 80G statement, basic ops reports.

### Wave 2 — V1.1 Full ERP Depth (Fast-Follow)

- **M2 Expansion:** Recurring UPI AutoPay mandates (token ref only), In-Kind Donations register (linked to Inventory/Vault), configurable Form 10BD export template.
- **M3 Expansion:** Double-entry Chart of Accounts / General Ledger (`DEFERRABLE` balance trigger + auto-posting rules), Trial Balance / Income & Expenditure / Balance Sheet, Budgets vs Actuals, Vendor Bills / Payables, idempotent bank statement CSV import, configurable Tally / Zoho Books exports.
- **M4 Expansion:** Async Auto Donor/Devotee Tiers & Segments, Quick-Book Family Templates, Unified Communication Timeline, tenant-defined Custom Fields (`is_pii` masking/encryption).
- **M5 Expansion:** Shift rotation & workload templates, attendance check-in log, Dakshinai / Sambhavanai / Seva Share tracking (linked to M3 expense vouchers + `maker ≠ checker`), Ritual Samagri checklist templates linked to `storekeeper`.
- **M6 Expansion:** Multi-store / multi-branch transfers, PO → GRN → Vendor Bill link, dual-control Gold/Silver Vault custody log, Batch/Lot/Expiry FEFO tracking, Recipe/BOM-based Prasadam & Annadhanam costing (posting COGS to M3 GL), multi-checkpoint Gate QR (`Entry → Darshan → Prasadam`) + SSE throughput board, Volunteer self-signup portal, hours log & digital certificates.
- **M7 Expansion:** FCM mobile/web push campaigns, automated drip & mandate-retry recovery journeys, campaign analytics (delivery/open/click/opt-out), per-tenant Message Credit Wallet with priority reserve & top-up checkout.

### Wave 3 — V1.2 Ecosystem, Native Apps & Scale

- **M8 Expansion:** Multi-page Drag-and-Drop JSON Block Builder (with rollback & sanitization), verified custom domains, multi-branch temple switcher, Live Darshan embed (`youtube-nocookie.com` / HLS allowlist) + cached SSE queue status board, performance/accessibility budget enforcement (WCAG 2.2 AA).
- **M8 Native Store Releases:** Dedicated native Devotee & Staff apps (real native screens, not WebView wrappers) shipping as a single multi-tenant container / temple-picker app:
  - *Android (Google Play):* Target Android 16 (API level 36 or newer requirement in force at submission), verified organization developer account.
  - *iOS (Apple App Store):* Guideline 4.2 / 4.2.6 compliant container app; white-label per-temple binaries offered separately only under each temple's own developer account.
- **M9 Expansion:** Self-serve tenant signup, plan upgrades/downgrades with proration, modular Add-On Store (extra branches, custom domains, storage, credit packs), automated dunning/retry sequences, MRR/churn/cohort health dashboards, Trust-Group / Diocese parent consolidated billing.
- **M11 Expansion:** Custom Report Builder (permitted fields only), scheduled PDF/CSV/Excel deliveries with runtime recipient RBAC verification, read-replica routing for heavy `Large`-mode historical queries.
- **M12 Integrations & Automation:** Scoped tenant API keys (`tp_live_...`), outbound HMAC-SHA256 webhooks with exponential retry & DLQ replay UI, bulk CSV onboarding importers (dry-run + commit), guarded Trigger → Condition → Action workflow rules (blocking `M≠C`, period-lock, consent, and credit-cap bypasses).

### Phase 2 — Deferred Backlog

- **Q1 Deferred:** Auto-Waitlist queue notifications for sold-out slots; exact mandapam seat/row maps (VIP / Kalyanotsavam seating).
- **Optional Future Enhancements:** Dual-secret zero-downtime webhook rotation overlap, bi-directional WebSockets (Support Inbox typing/presence), multi-currency diaspora donation FX ledger, per-tenant KMS crypto-shredding keys, and transactional DB outbox pattern.

---

## 4. External Lead Times & Non-Engineering Dependencies

Start these early (during Wave 0 / start of Wave 1) so approvals do not stall launches:

- **Telecom & Messaging:** Indian SMS DLT entity/sender/template registrations (separate EN & Tamil variants) and WhatsApp Business API template approvals.
- **Payments & Mandates:** Merchant KYC, settlement bank verification, UPI AutoPay enablement, and test/live webhook secret setup.
- **CA & Legal Reviews:** Starter Trust Chart of Accounts, 80G receipt wording, configurable cash-donation warning limits, Form 10BD / Tally / Zoho export formats, and DPDP privacy/retention notices.
- **App Store Accounts:** Verified organization developer accounts (Google Play & Apple Developer) before Wave 3 binary submissions.

---

## 5. Key Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Cumulative ERP scope fatigue** (Q2–Q12 Option C) | Launch slip or thin QA | Strictly ship Wave 1 first; hide Wave 2/3 opt-ins cleanly behind mode flags (`Small` stays uncluttered) |
| **Offline Gate QR double-scans** | Entry disputes during festivals | Pre-sync signed pass hashes, keep `gate_scan_conflicts` dashboard visible to `event_lead`, train gate staff on conflict prompts |
| **BOM / inventory unit drift** | Inaccurate Prasadam costing & GL | Standardize `uom` conversions (`kg/g/L/ml`), `NUMERIC(14,4)` costs, and scheduled physical stock-count adjustments |
| **App-store review rejection** | Delayed iOS/Android launch | Ship single multi-tenant container app with true native workflows (booking, QR, offline, push, Sankalpam) — avoid WebView wrappers |
| **Accounting / reconciliation mismatch** | Audit failure for trusts | Enforce `DEFERRABLE` balance checks + immutability triggers + CA UAT before unlocking Wave 2 GL live posting |
| **Provider outages / webhook timeouts** | Stuck `pending` bookings/alerts | Async `202` ingestion, durable retry queues, manual recon tool, and pluggable provider adapter interface |
| **Key / pepper loss** | Unreadable PAN/encrypted columns | KMS-managed KEK + dual-custodian recovery procedure documented in runbook before production |

---

## 6. Release Readiness Gates

- **Wave 1 (V1.0) Go-Live:** Zero open `P0`/`P1` security findings, CI RLS/RBAC/`M≠C`/concurrency suites green, pilot temple shift-close + 80G PDF UAT signed off, CA review completed, DLT/WhatsApp transactional templates live, and `backup_restore_drills` = `passed`.
- **Wave 2 (V1.1) Go-Live:** Trial balance = `0` difference across full test cycle (bookings + donations + Hundi + expenses + dakshinai + BOM + payables), Tally/Zoho/Form 10BD sample files opened cleanly by CA, and offline Gate QR conflict simulation passed.
- **Wave 3 (V1.2) Go-Live:** Accessibility/performance budgets verified on budget Android devices over 4G, Play Store & App Store approvals granted, outbound webhook DLQ replay tested, and load test completed at target peak festival concurrency.
