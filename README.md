agy# Temple Management Platform

A multi-tenant SaaS, Temple ERP, bilingual public website/CMS, and native mobile platform built for Indian charitable trusts and temples (`organizations` → `temples`) with **`Small` / `Medium` / `Large`** progressive operating modes and full **English (`EN`) + Tamil (`தமிழ்`)** support.

---

## 1. Documentation Index (10 / 10 Project Docs)

Start with `AGENT.md` and `plan.md` before changing code, then follow the locked contract docs for the layer you are touching:

| Document | Purpose | Status |
| :--- | :--- | :--- |
| [`README.md`](./README.md) | Project overview, doc map, architecture snapshot, setup & agent workflow | Locked |
| [`plan.md`](./plan.md) | Hierarchy, roles, platform/tenant boundaries, locked baseline rules | Locked |
| [`AGENT.md`](./AGENT.md) | Engineering rules & coding-agent (`agy`) guardrails | Locked |
| [`PRODUCTION.md`](./PRODUCTION.md) | Go-live readiness, `P0-1`–`P0-4` / `P1-6` tracking, verification gates | Locked |
| [`DESIGN.md`](./DESIGN.md) | **Sacred Ivory** & **Karthigai Deepam Glow** palettes, 8 custom tone variables, Hoteller-inspired layout rhythm, typography & contrast | Locked |
| [`FEATURES.md`](./FEATURES.md) | 12 / 12 module specs (Q1: B + Theatre; Q2–Q12: C Full Suite) + mode disclosure matrix | Locked |
| [`API.md`](./API.md) | 5 / 5 REST contract decisions (`/api/v1`, `snake_case`, dual-mode auth, envelope/`404`, strict idempotency/`If-Match`/cursors, async webhooks + SSE + OpenAPI 3.1) | Locked |
| [`DATABASE.md`](./DATABASE.md) | 4 / 4 PostgreSQL decisions (prefixed ULID, RLS, `NUMERIC(14,2)`, triggers, selective partitioning + rollups, envelope encryption + blind indexes) | Locked |
| [`SECURITY.md`](./SECURITY.md) | Threat model, Support Grant Finance Lock, RBAC/dual-control, KMS/PII masking, CSP, backups, incident response & compliance review | Locked |
| [`ROADMAP.md`](./ROADMAP.md) | Phased Waves 0–3 + Phase 2 backlog (zero scope cut), lead times, risks & exit gates | Locked |

---

## 2. Locked Platform Snapshot

### Functional Scope (`FEATURES.md` — 12 / 12)
- **Bookings & Sevas (Q1 — B + Theatre):** Slot capacity, 10-min `pending` payment hold, Online vs Counter quotas, cutoff, 1-time self-reschedule, manual refund approval (`maker ≠ checker`), signed QR passes *(Waitlist & seat maps = Phase 2)*.
- **Donations, 80G & Hundi (Q2 — C):** Online/counter donations, restricted funds, donor wall privacy, atomic 80G receipts, dual-witness Hundi log, UPI AutoPay mandates, in-kind register, annual 80G & Form 10BD CSV export.
- **Counter Shifts & Trust Finance (Q3 — C):** Shift self-close snapshot, variance codes, safe drops, bank/UTR/cheque recon, fund-tagged expenses, period locks, double-entry GL, budgets vs actuals, vendor bills/payables, bank CSV import, Tally/Zoho exports.
- **Devotees 360° & CRM (Q4 — C):** Digital ID, family/star links, consent, logged CSV export, duplicate merge, safe PII anonymization, walk-in claim link, auto tiers/segments, quick-book templates, unified comms timeline, custom fields (`is_pii`).
- **Priest Ops & Dakshinai (Q5 — C):** Skill/language tags, roster, leave/substitute queue, override reasons, PII-masked Sankalpam Queue, rotation templates, attendance, dakshinai/seva share payouts (Q3 GL), samagri checklists.
- **Operations ERP (Q6 — C):** Multi-store transfers, PO/GRN/Bill, dual-custody gold/silver vault, FEFO batch/expiry, BOM/recipe costing (Q3 GL), Annadhanam sponsor → kitchen prep, offline-tolerant & multi-checkpoint Gate QR, volunteer portal/certificates.
- **Comms & Support Inbox (Q7 — C):** Pluggable SMS/Email/WhatsApp (EN + Tamil, DLT), FCM push & in-app bell, two-way inbox with SLA tracking, drip/recovery journeys, campaign analytics, tenant message credit wallet.
- **Public Site, CMS & Mobile (Q8 — C):** Open browse (`karthigai-deepam`), structured CMS + drag-and-drop multi-page builder, custom domains, Live Darshan embed & SSE queue board, multi-branch switcher, native Devotee & Staff apps (container/picker model).
- **SaaS, Security, BI & Integrations (Q9–Q12 — C):** Plan/flag matrix, GST-ready SaaS invoicing (isolated from trust GL), add-on store, org parent billing, hardened RBAC/2FA/Support Grants, immutable audit & restore drills, role dashboards + custom report builder + scheduled exports, API keys, HMAC webhooks + DLQ replay, CSV importers & guarded automations.

### Technical & Design Standards
- **UI Themes (`DESIGN.md`):** **`sacred-ivory`** on Admin / Staff / Super Admin portals; **`karthigai-deepam`** on Public Website & Festival/Donation pages, built with 8 custom tone variables (Temple Maroon, Saffron, Sacred Gold, Sandstone, Warm Ivory, White, Charcoal, Muted Charcoal) and Hoteller-inspired alternating bands.
- **API (`API.md`):** Strict REST `/api/v1/temples/:templeId/...`, `snake_case`, decimal money strings (`"500.00"`, `"currency": "INR"`), dual-mode auth (Web `HttpOnly` cookie + CSRF, Mobile JWT + rotating refresh, scoped API keys, Support Grants + Finance Lock), `{ data, meta, request_id }` / `{ error, request_id }`, cross-tenant `404` masking, mandatory `Idempotency-Key` (`POST`/`PATCH`) & `If-Match` (`PATCH`/`PUT`), cursor-only pagination, Redis sliding-window `RateLimit-*`, async webhooks + SSE + CI-generated OpenAPI 3.1.
- **Database (`DATABASE.md`):** PostgreSQL (16+ recommended), prefixed ULID `TEXT COLLATE "C"` PKs, `FORCE ROW LEVEL SECURITY` via `SET LOCAL`, `NUMERIC(14,2)` totals / `NUMERIC(14,4)` unit costs, `CHECK` dual-control constraints, immutability & `DEFERRABLE` double-entry balance triggers, selective partitioning + daily rollups, `AES-256-GCM` envelope encryption + `HMAC-SHA256` blind indexes, expand-and-contract migrations.

---

## 3. Roles & Operating Modes

- **Tenant Roles (10):** `temple_admin`, `accountant` *(hybrid: no `settings:write`/`rbac:write`; keeps `devotees:read` + logged `devotees:export`)*, `counter_staff`, `priest_coordinator`, `priest`, `storekeeper`, `event_lead`, `gate_staff`, `volunteer`, `comms_coordinator`.
- **Platform Roles (3):** `super_admin`, `support_executive`, `platform_finance` *(isolated from tenant trust GL)*.
- **Seeded Module Key:** `'website_mobile'` (`'Website & Mobile'`) must be seeded on every tenant.
- **Progressive Disclosure:** `Small` mode keeps advanced ERP modules opt-in (uncluttered daily screens); `Medium` and `Large` enable full ERP modules by default.

---

## 4. Recommended Repository Layout

*(Target layout — align paths to your actual repository structure before running commands.)*

```text
temple-platform/
├── apps/
│   ├── web/              # Public site (karthigai-deepam), Admin/Staff & Platform portals (sacred-ivory)
│   ├── api/              # /api/v1 REST + SSE server, auth/RBAC/RLS middleware, OpenAPI 3.1 generator
│   ├── worker/           # Hold reaper, webhook delivery/DLQ, comms dispatch, rollups, partition/backup jobs
│   └── mobile/           # Native Devotee & Staff container app (iOS / Android)
├── packages/
│   └── contracts/        # Shared EN/TA error code dictionaries, schemas, generated OpenAPI types
├── db/
│   ├── migrations/       # Expand-and-contract SQL migrations (run via app_migrator)
│   └── seeds/            # Idempotent roles, website_mobile module, plans, CoA starter template
├── docs/                 # Optional mirror of the 10 root Markdown specs
├── README.md
├── plan.md
├── AGENT.md
├── PRODUCTION.md
├── DESIGN.md
├── FEATURES.md
├── API.md
├── DATABASE.md
├── SECURITY.md
└── ROADMAP.md
```

---

## 5. Required Environment Configuration (Names Only — Never Commit Secrets)

- **Database & Cache:** `DATABASE_URL` (`app_runtime`, non-`BYPASSRLS`), `DATABASE_MIGRATOR_URL` (`app_migrator`, CI/migration only), `REDIS_URL` (rate limits, SSE pub-sub, queues).
- **Auth & Cryptography:** `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY`, `CSRF_SECRET`, `KMS_KEK_ID` (envelope encryption master key reference), `BLIND_INDEX_PEPPER` (separate HMAC secret).
- **Adapters (Pluggable):** Payment gateway / UPI AutoPay keys & webhook secrets, SMS (DLT-registered provider) / WhatsApp Business / Email (SES or equivalent) credentials, FCM push credentials, S3-compatible private object storage bucket/creds, Live Darshan allowlisted CDN config.
- **CORS & Domains:** `ALLOWED_ORIGINS`, `PLATFORM_BASE_DOMAIN`, `COOKIE_DOMAIN`.

---

## 6. Local Development & Verification Workflow

Replace `<pkg-runner>` / script names with the actual scripts defined in your repo (`package.json` / `Makefile`):

```bash
# 1. Start local PostgreSQL (16+) and Redis services
# 2. Apply schema migrations (owner role) and deterministic seeds
<pkg-runner> db:migrate        # uses DATABASE_MIGRATOR_URL
<pkg-runner> db:seed           # idempotent: roles, accountant cut, website_mobile, plans, CoA template

# 3. Run API, Worker, and Web dev servers
<pkg-runner> dev:api
<pkg-runner> dev:worker
<pkg-runner> dev:web

# 4. Run mandatory contract & security checks before merging PRs
<pkg-runner> openapi:generate  # builds OpenAPI 3.1 from route schemas
<pkg-runner> test:rls          # fail-closed RLS + cross-tenant 404 isolation
<pkg-runner> test:rbac         # requirePermission + accountant cut + Support Finance Lock
<pkg-runner> test:invariants   # maker!=checker, double-entry balance, immutability, slot race test
<pkg-runner> test:api          # Idempotency-Key, If-Match, cursor pagination, envelope shapes
```

---

## 7. Non-Negotiable Contributor & Agent (`agy`) Guardrails

1. Always enforce `requirePermission(resource, action)` explicitly on every non-public route — default-deny on omission.
2. Never accept client-supplied prices, taxes, or totals; compute server-side and keep pre-payment states `pending`.
3. Never mutate/delete posted receipts, journal lines, `stock_ledger`, `devotee_merge_log`, or `audit_logs` — use reversals/reissues.
4. Preserve `maker ≠ checker` and dual-custody constraints (`custodian_id ≠ witness_id`, `witness_1_id ≠ witness_2_id`) in both API and DB.
5. Keep `support_grants` hard-blocked on all financial writes (`403 SUPPORT_FINANCE_LOCKED`).
6. Include `Idempotency-Key` on `POST`/`PATCH`, `If-Match` `ETag` on `PATCH`/`PUT`, and cursor pagination on all list endpoints.
7. Maintain `EN` + `தமிழ்` support, `sacred-ivory` vs `karthigai-deepam` theme separation, and `Small`-mode progressive disclosure on every new screen.
8. Verify statutory rules (DPDP, 80G, Form 10BD, Tally/Zoho, DLT, GST, Play/App Store policies) with CA/legal counsel before production launch.

---

## 8. Immediate Next Steps

1. Finish reviewing the in-flight **`agy`** all-pages UI/UX and browser verification pass against `DESIGN.md`.
2. Begin **Wave 0** in `ROADMAP.md` (`P0-1`–`P0-4` / `P1-6`, RLS + migration foundation, OpenAPI 3.1 CI setup).
3. Kick off external Wave 1 lead times in parallel (DLT/WhatsApp templates, payment KYC, CA template review).
