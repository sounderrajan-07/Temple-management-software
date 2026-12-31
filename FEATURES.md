# FEATURES.md — Temple Management Platform Feature Specification

> **Status:** Locked (12 / 12 Feature Modules Decided)
> **Scope Model:** Single multi-tenant platform (`organizations` → `temples`) with `Small` / `Medium` / `Large` operating modes and progressive disclosure.
> **Related Docs:** `plan.md` (roles, hierarchy, locked rules), `AGENT.md` (engineering guardrails), `PRODUCTION.md` (go-live checklist), `DESIGN.md` (Sacred Ivory & Karthigai Deepam Glow design system).

---

## 1. Platform-Wide Locked Rules & Invariants

These rules apply across every module below regardless of operating mode:

- **Hierarchy & Isolation:** Every record is tenant-scoped via `organization_id` (trust/parent) and `temple_id` (branch). Platform SaaS billing (`platform_finance`) is strictly isolated from tenant trust GL accounting.
- **Compulsory Devotee Login (Transactional):** Public browsing (timings, Panchangam, deities, sevas, festivals, announcements) stays open without login. Online bookings and donations require devotee login. Public anonymity uses a `"Hide my name on donor wall"` flag while retaining the internal `devotee_id` and ledger link.
- **Server-Derived Pricing & Atomic Receipts:** Prices, taxes, quotas, and fees are always computed server-side from DB records. Pre-payment states stay `pending` / `held`. Confirmed payments issue sequential, atomic receipt numbers; posted receipts and journal entries are **immutable** (corrections use reversal + reissue, never destructive edits).
- **Maker ≠ Checker:** Refunds, voids, discounts, shift variances, period reopens, expense/dakshinai payouts, and stock adjustments above configured thresholds require distinct maker and checker user IDs.
- **Role Boundaries:** Tenant roles (`temple_admin`, `accountant`, `counter_staff`, `priest_coordinator`, `priest`, `storekeeper`, `event_lead`, `gate_staff`, `volunteer`, `comms_coordinator`) and platform roles (`super_admin`, `support_executive`, `platform_finance`) enforce `requirePermission(resource, action)` with default-deny. `accountant` keeps hybrid scope (`Settings & RBAC` edit hidden/cut; view + logged CSV export on Devotees). Seed the `'Website & Mobile'` module key explicitly.
- **PII Protection & Support Mode:** `Temple360Page` masks PII by default. Support impersonation requires a strict Support Grant + 2FA OTP, showing the blue expiry banner and **"Finance Locked"** badge. Priest mobile views mask devotee phone, email, and PAN.
- **UI & Language Alignment:** Admin/Staff/Super Admin portals default to `sacred-ivory`; Public Website & Festival/Donation pages default to `karthigai-deepam`. All user-facing flows support **English (`EN`) + Tamil (`தமிழ்`)**.
- **Progressive Disclosure:** `Small` mode hides advanced ERP sub-features by default (opt-in toggles) so small temples stay uncluttered; `Medium` and `Large` default ON.

---

## 2. Decision Summary (12 / 12 Locked)

| # | Module | Locked Option | Summary |
| :--- | :--- | :--- | :--- |
| Q1 | Bookings & Sevas | **B + Theatre Mechanics** | Slot capacity, 10-min hold, live availability tags, Online vs Counter quota, cutoff, 1-time self-reschedule, approval-based cancel/refund (Waitlist & Seat Maps = Phase 2) |
| Q2 | Donations & 80G | **C — Full Trust Suite** | One-time/counter, funds, 80G receipts, dual-witness Hundi log, recurring UPI mandates, in-kind register linked to Inventory, annual 80G & Form 10BD CSV |
| Q3 | Counter Shifts & Finance | **C — Full Treasury & Double-Entry** | Self-close snapshot, variance codes, safe drops, bank/UTR/cheque recon, fund-tagged expenses, period locks, double-entry GL, budgets, payables, bank CSV & Tally/Zoho export |
| Q4 | Devotees 360° | **C — Full CRM & Engagement** | Digital ID, family/star links, consent, logged CSV export, merge, PII anonymization, walk-in claim link, auto tiers/segments, quick-book templates, comms timeline, custom fields |
| Q5 | Priest Management | **C — Full Ops, Rotation & Dakshinai** | Skill/language tags, roster, leave/substitute queue, override reasons, Sankalpam queue, rotations, attendance, dakshinai/seva shares (Q3 GL), samagri checklists |
| Q6 | Ops (Inventory, Festivals, Annadhanam, Gate, Volunteers) | **C — Full Festival, Warehouse & Kitchen ERP** | Multi-store transfers, PO/GRN/Bill, vault dual-custody, batch/expiry FEFO, BOM costing (Q3 GL), Annadhanam prep, offline/multi-checkpoint Gate QR, volunteer portal & certificates |
| Q7 | Communications | **C — Full Omnichannel & Support Inbox** | SMS/Email/WhatsApp (EN+TA, DLT), push/in-app bell, two-way support inbox with SLAs, drip/recovery journeys, campaign analytics, tenant message credit wallet |
| Q8 | Public Website, CMS & Mobile App | **C — Full Builder, Live Darshan & Native Apps** | Section CMS + drag-and-drop multi-page builder, custom domains, live Darshan embed & queue board, multi-branch switcher, native devotee & staff apps |
| Q9 | SaaS Platform & Billing | **C — Full Self-Serve SaaS Commercial Suite** | Plan/feature matrix, GST-ready SaaS invoicing, self-serve upgrades/proration, add-on store, metering/alerts, dunning, MRR/health analytics, trust-group parent billing |
| Q10 | Security, Audit, Backup & Compliance | **C — Full Enterprise Governance** | Hardened RBAC, MFA/2FA, field-level encryption, immutable audit trail, anomaly alerts, automated encrypted backups & restore drills, tenant-isolation verification |
| Q11 | Reports, Analytics & Exports | **C — Full BI & Scheduled Reporting** | Role-scoped dashboards, statutory/ops reports, custom report builder, scheduled PDF/CSV/Excel exports, audit logs, read-replica/materialized-view readiness |
| Q12 | Integrations, APIs, Webhooks & Automation | **C — Full Developer & Ecosystem Suite** | Versioned REST/OpenAPI, scoped API keys, signed webhooks with DLQ, pluggable payment/messaging/Panchangam adapters, Tally/Zoho bridges, guarded workflow rules |

---

## 3. Module-by-Module Functional Specifications

### Module 1 — Bookings & Sevas *(Locked: Q1 — B + Theatre Mechanics)*

**V1 Features**
- **Slot Capacity & Live Availability:** Per-seva/slot capacity with real-time tags (`Available` / `Fast Filling` / `Sold Out`).
- **10-Min Payment Hold (Theatre Pattern):** Checkout reserves slot capacity in `pending` / `held` state using configurable `hold_minutes` (default `10`, range `5–15`) with a countdown timer. Verified payment converts to `confirmed` + QR pass + ledger entry; failure or expiry auto-releases the hold.
- **Online vs Counter Walk-in Quota:** Configurable `online_quota_pct` separating online and counter pools (`null` / shared pool default in `Small` mode).
- **Cutoff & 1-Time Self-Reschedule:** Configurable `cutoff_hours` before pooja start; devotees may self-reschedule up to `max_reschedules` (`1`) to an available slot before `reschedule_window_hours`.
- **Approval-Based Cancel & Refund:** No instant automated refunds in V1. Devotees submit cancel/refund requests routed to `temple_admin` / `accountant` (`maker ≠ checker`).
- **QR Pass Issuance:** Confirmed bookings generate signed QR passes for gate check-in (Module 6).

**Mode Defaults**
- `Small`: Shared pool quota, core slot capacity, 10-min hold, cutoff, manual refund approval.
- `Medium` / `Large`: Separate Online vs Counter quotas, festival peak slot caps, full reschedule rules.

**Phase 2 (Deferred)**
- Auto-Waitlist queue notifications.
- Exact seat/row maps (e.g., VIP / Kalyanotsavam mandapam seating).

**Key Data & Concurrency Guardrails**
- Transactional row-locked check: `booked + active_holds + qty <= capacity`.
- Dual expiry cleanup: lazy check (`expires_at < NOW()`) + scheduled background reaper job.
- Holds never post to the trust ledger until payment callback verification succeeds.

---

### Module 2 — Donations, 80G & Hundi *(Locked: Q2 — C)*

**V1 Features**
- **One-Time Online & Counter Donations:** Fixed or custom amounts across Cash, UPI, Card, Cheque, and online gateway.
- **Purpose / Fund Categories:** General, Annadhanam, Renovation, Festival, Pooja Sponsorship, and custom restricted funds.
- **Public Donor Wall Privacy:** `"Hide my name on donor wall"` flag (`is_anonymous_public`) masks public display while preserving internal `devotee_id` and audit/tax records.
- **80G Receipt Support:** Per-temple/fund configuration for trust 80G registration details, donor PAN capture (encrypted/masked), configurable cash-donation limit warnings (verified with the trust's CA), distinct receipt template, atomic serial sequence, and logged reversal/reissue.
- **Dual-Witness Hundi Counting Log:** Seal number/notes → denomination breakdown → 2 distinct witness sign-offs → `temple_admin` / `accountant` lock before posting to GL.
- **Recurring Monthly Donations:** UPI AutoPay / mandate support with gateway mandate token storage only (no raw bank/card credentials), pause/cancel flows, and failed-debit retry triggers (linked to Module 7).
- **In-Kind Donations Register:** Gold, silver, rice, oil, flowers, and goods linked directly to Inventory (Module 6) and precious-item dual-custody vault logs where applicable.
- **Annual 80G Consolidated Statement & Form 10BD Export:** Configurable CSV/statement export template (reviewed with trust's CA prior to filing).

**Mode Defaults**
- `Small`: One-time + Counter + Basic/80G PDF active; Hundi log, Recurring mandates, In-Kind register, and Form 10BD export opt-in.
- `Medium` / `Large`: All enabled by default.

**Key Compliance Note**
- Tax thresholds, 80G rules, and Form 10BD column specs may change by law/financial year; keep all rules configurable with an in-app CA-verification reminder before go-live.

---

### Module 3 — Counter Shifts & Trust Finance *(Locked: Q3 — C)*

**V1 Features**
- **Counter Shift Lifecycle:** Opening float, mode-wise totals (Cash / UPI / Card / Cheque), cashier self-close snapshot on normal days, and exception approval queue for variance, void, discount, refund, or reopen (`temple_admin` / `accountant`, `maker ≠ checker`).
- **Variance Reason Codes:** Round-off, change shortage, pending UPI settlement, miscount, or custom note.
- **Mid-Day Safe Drops:** Drawer → safe / head-cashier cash handover logs with dual acknowledgement.
- **Bank & Settlement Reconciliation:** Cash deposit slip #, UPI/payment-gateway settlement batch UTR matching, and cheque deposit/clear/bounce tracking.
- **Structured Fund-Tagged Expense Vouchers:** Mandatory bill photo/PDF above configurable `₹` threshold, fund tagging (e.g., Annadhanam expense debits Annadhanam fund), and `maker ≠ checker` approval.
- **Period Locks:** Daily shift lock + monthly soft-close. Reopening requires `temple_admin` reason and immutable audit entry.
- **Double-Entry Accounting Engine:** Chart of Accounts, General Ledger, automated journal postings (from Bookings, Donations, Hundi, Expenses, Dakshinai, BOM consumption, Vendor Bills), Trial Balance, Income & Expenditure, and Balance Sheet.
- **Budgets vs Actuals:** Festival and department budgets compared live against posted GL actuals.
- **Vendor Bills / Payables:** Linked directly to `storekeeper` PO/GRN flows (Module 6).
- **Bank CSV Import & Accounting Exports:** Idempotent bank statement CSV importer + configurable Tally / Zoho Books export templates (validate schema version with trust's CA).

**Mode Defaults**
- `Small`: Shift close + simple Expenses + Bank deposit + Income/Expense summary (GL, Safe Drops, Budgets, Payables, Tally/Zoho opt-in).
- `Medium` / `Large`: All enabled by default.

**Key Accounting Invariants**
- Enforce `SUM(debits) == SUM(credits)` inside every DB transaction.
- Store monetary amounts as exact `BIGINT` paise or `NUMERIC(14,2)` (never floating point).
- Posted journal entries are immutable; corrections use reversal + new entry honoring period locks.
- Idempotency hash on imported bank CSV lines prevents duplicate statement rows.

---

### Module 4 — Devotees 360° & CRM *(Locked: Q4 — C)*

**V1 Features**
- **Digital Devotee ID & Core Profile:** Name, mobile, email, address, optional Gothram / Nakshatram / Rasi.
- **Family Members & Important Dates:** Linked family roster with star/nakshatram, birthdays, anniversaries, and thithi/star dates for opt-in reminders.
- **History, Consent & Export:** Unified booking/donation/receipt history, per-channel consent & opt-out toggles (SMS / WhatsApp / Email / Push), and logged CSV export (`accountant` view/export supported).
- **Duplicate Detection & Admin Merge:** Flags matching mobile/email/PAN hash; `temple_admin` merges profiles with an immutable `devotee_merge_log`, re-linking active records without modifying already-issued PDF receipts.
- **Privacy / Account Deletion Workflow:** Anonymizes live PII (`deleted_at` + masked fields) after review while preserving statutory immutable ledger, booking, and 80G records.
- **Counter Walk-in Profile Linking:** Fast mobile + name record at counter plus optional claim link so devotees attach cash bookings to their login account later (online still enforces mandatory login).
- **Auto Donor/Devotee Tiers & Segments:** Async rules engine (Regular, Patron, Annadhanam Sponsor, Festival VIP) feeding Module 7 broadcasts.
- **Saved Quick-Book Family Templates:** 1-tap repeat Archana/Seva lists referencing `family_member_id` while pulling live server-side prices at checkout.
- **Unified Communication Timeline:** Every SMS, WhatsApp, Email, Push, and call note consolidated inside the profile (shared with Module 7).
- **Custom Temple-Defined Profile Fields:** Tenant-scoped `custom_field_definitions` + typed JSONB values with an `is_pii` flag so `Temple360Page` masks marked fields by default.

**Mode Defaults**
- `Small`: Digital ID + Profile + Family/Star + History + Consent + Walk-in linking (Merge restricted to `temple_admin`; Tiers/Segments, Timeline & Custom Fields opt-in).
- `Medium` / `Large`: All enabled by default.

---

### Module 5 — Priest Management *(Locked: Q5 — C)*

**V1 Features**
- **Profiles & Skill Tags:** Sannidhi/shrine, Agama/ritual specialty, languages, and active status.
- **Roster Calendar & Conflict Overrides:** Assign daily poojas & booked sevas with soft skill/language warnings and mandatory immutable `override_reason` + `overridden_by` on overlapping duties.
- **Leave Notice & Replacement Queue:** Configurable notice window; approving leave automatically flags affected upcoming duties/bookings for substitute assignment (`original_priest_id` + `assigned_priest_id` logged).
- **Priest Mobile View — Today's Sankalpam Queue:** Shows assigned rituals plus devotee name, Gothram, Nakshatram, Rasi, and family list; masks phone, email, and PAN/financial details. Completion check-off can trigger prasadam/devotee notification.
- **Shift Rotation & Workload Templates:** Morning/evening batches, festival duty blocks, and max-duty balance rules.
- **Attendance / Check-in Log:** Duty start/end tracking.
- **Dakshinai / Sambhavanai / Seva Share Tracking:** Temple-configurable fixed honorarium or per-seva flat/percentage share (off until configured). Payout eligibility triggers on verified duty completion (never unconfirmed bookings), routes through Module 3 expense/payout vouchers (`maker ≠ checker`), and creates reversal entries on refund/void.
- **Ritual Samagri Checklist Templates:** Linked directly to `storekeeper` fulfillment queues (Module 6).

**Mode Defaults**
- `Small`: Basic priest list + duty assign + leave/substitute + Sankalpam queue (Rotation Templates, Attendance, Dakshinai & Samagri Checklists opt-in).
- `Medium` / `Large`: All enabled by default.

---

### Module 6 — Operations: Inventory, Festivals, Annadhanam, Gate QR & Volunteers *(Locked: Q6 — C)*

**V1 Features**
- **Inventory & Multi-Store Transfers:** Stock in/out, low-stock alerts, Prasadam stock count, immutable `stock_ledger`, and inter-store/inter-branch transfers (main store → kitchen / prasadam counter / sub-temple).
- **PO → GRN → Vendor Bill & Samagri Queue:** Purchase Orders and Goods Receipt Notes linking straight to Module 3 payables; fulfills Module 5 priest samagri requests.
- **Batch, Lot & Expiry Tracking:** FEFO (First Expired, First Out) deduction for ghee, oil, ingredients, and prasadam batches; adjustments/wastage require reason codes and approval above thresholds.
- **Gold / Silver / Precious-Item Vault Custody Log:** Tied to Module 2 in-kind offerings; enforces dual control (`custodian_id ≠ witness_id`) with optional weight/photo logs.
- **Recipe / BOM-Based Prasadam & Annadhanam Costing:** Atomically deducts raw material batches per production/meal run and posts consumption/COGS journal entries to Module 3 GL.
- **Festivals & Annadhanam Sponsor → Kitchen Prep:** Festival calendar, special seva tags, and donor meal-sponsorship slots linked to daily prep/serving counts.
- **Offline-Tolerant & Multi-Checkpoint Gate QR:** Single-scan and multi-checkpoint festival passes (`Entry → Darshan → Prasadam`) with live gate throughput dashboard. Gate devices cache short-lived signed pass hashes for spotty festival networks, mark local `used_at` + `device_id`, sync idempotently, and surface concurrent offline duplicates in an `event_lead` conflict log.
- **Volunteer Portal, Hours & Certificates:** Directory, zone assignment, shift check-in/out, festival checklists, self-signup portal (non-financial tasks only), approved hours log, and digital certificates.

**Mode Defaults**
- `Small`: Single-store inventory + low-stock alerts + Prasadam count + Annadhanam slot counter + single-scan online Gate QR + basic volunteer list (PO/GRN, Vault dual-custody, Multi-store, Batch/Expiry, BOM, Multi-checkpoint QR & Volunteer self-signup opt-in).
- `Medium` / `Large`: All enabled by default.

---

### Module 7 — Communications & Support Inbox *(Locked: Q7 — C)*

**V1 Features**
- **Pluggable Multi-Channel Adapters:** SMS, Email, WhatsApp Business API (provider-agnostic adapter interface — e.g., MSG91, Gupshup, Meta Cloud API, SES), plus FCM Web/Mobile Push and in-app notification bell.
- **Bilingual Template Manager (EN + Tamil):** Dynamic placeholders (`{{devotee_name}}`, `{{seva_date}}`, `{{receipt_no}}`) with separate Indian DLT template ID fields for English and Tamil SMS variants and pre-send validation blocking unapproved promotional routes.
- **Automated Event Triggers & Segmented Broadcasts:** Pre-seva reminders, Q4 family star/date alerts, receipt/QR pass delivery, internal staff alerts (low stock, substitute priest, variance approval), and broadcasts targeting Q4-C segments.
- **Consent, Quiet Hours & Priority Queues:** Atomic pre-dispatch checks for `channel_consent`, `opt_out`, quiet hours, and message credits. Transactional OTP/booking/receipt alerts bypass marketing quiet hours using a protected reserve.
- **Two-Way WhatsApp / In-App Support Inbox:** Ticket assignment, canned EN/Tamil replies, `status`, `first_response_at`, and `sla_due_at` synced directly to Overview `Open Devotee Queries` / `>4h overdue` counters.
- **Automated Drip & Recovery Journeys:** Failed Q2 recurring mandate retry nudges, lapsed donor follow-up, and post-seva feedback loops.
- **Campaign Analytics:** Delivery, open, click, and opt-out rates written back via idempotent webhooks into Q4's Unified Communication Timeline.
- **Per-Tenant Message Credit Wallet / Quotas:** Hard/soft limits and reserve buffers preventing runaway broadcast spend; top-ups integrate with Module 9 billing.

**Mode Defaults**
- `Small`: Transactional SMS/Email/basic WhatsApp + Announcements + simple Query list (Push campaigns, Drip Journeys, Analytics & multi-agent Inbox opt-in).
- `Medium` / `Large`: All enabled by default.

---

### Module 8 — Public Website, CMS & Native Mobile Apps *(Locked: Q8 — C)*

**V1 Features**
- **Open Public Browse & Theme System:** Hoteller-inspired alternating full-bleed bands (`karthigai-deepam` default; switchable with `sacred-ivory`), EN/Tamil toggle, logo/banner branding, live Sevas (Q1), Festivals/Annadhanam (Q6), Panchangam, and Donation CTAs (Q2) requiring login for transactions.
- **Structured Section CMS & Multi-Page Drag-and-Drop Builder:** Versioned JSON block schemas (`draft` vs `published` snapshots with rollback), custom pages (committee/trustees, gallery, download center), side-by-side EN/Tamil editing, SEO meta tags, and scheduled festival banners. Strict HTML/URL sanitization.
- **Domains & Multi-Branch Switcher:** Platform subdomain (`temple.platform.com`), optional verified custom domain, and branch switcher for multi-temple trusts.
- **Live Darshan Stream Embed & Queue Status Board:** Allowlisted embeds (`youtube-nocookie.com` / configured HLS CDNs) with strict CSP headers, plus cached polling/SSE wait-time feed synced with the Overview Darshan status chip.
- **Dedicated Native Mobile Apps (Devotee & Staff):** Real native screens (no repackaged WebView-only wrapper) supporting QR passes with offline cache, quick re-booking, 80G downloads, push alerts (Q7), Sankalpam Queue (Q5), Gate QR Scanner (Q6), and Counter quick-view.
- **Store Compliance Guardrails:**
  - *Apple App Store (Guideline 4.2 / 4.2.6, checked late 2026):* Ship V1 as a single multi-tenant container/temple-picker app; offer white-label per-temple binaries only when published under each temple's own Apple Developer account.
  - *Google Play (as of Aug 31, 2026):* Target Android 16 (API level 36) and manage signing keys under a verified organization developer account.
- **Performance & Accessibility Budgets:** Route-level lazy chunking, WebP/responsive images, Tamil/English font subsetting, and WCAG 2.2 AA compliance.

**Mode Defaults**
- `Small`: Fixed landing page + timings/Panchangam + editable tagline/photos/announcements + platform subdomain + shared mobile app/PWA (Drag-and-Drop Builder, Custom Domains, Multi-branch & Live Darshan controls opt-in).
- `Medium` / `Large`: All enabled by default.

---

### Module 9 — SaaS Platform, Plans, Billing & Tenant Controls *(Locked: Q9 — C)*

**V1 Features**
- **Tenant Onboarding Wizard:** Configures `Small` / `Medium` / `Large` mode preset, seeds `'Website & Mobile'` module key, creates initial branch, and invites `temple_admin`.
- **Configurable Plan & Feature-Flag Matrix:** Maps every Q1–Q12 capability and quota (staff seats, branches, monthly bookings, storage, message credits) to plans plus per-tenant overrides without code deploys.
- **Self-Serve Signup, Upgrades & Proration:** Automated plan upgrade/downgrade with prorated billing calculation and free trial management.
- **GST-Ready SaaS Invoicing & Lifecycle:** Monthly/annual cycles, online gateway/mandate collection, configurable tax fields (platform invoices strictly separate from tenant 80G receipts), and automated dunning/retry.
- **Overdue Grace → Soft-Restrict → Suspend:** Sends escalating reminders → moves overdue accounts to read-only/admin-only grace mode → keeps public notice and statutory data exports accessible rather than hard-locking devotee records.
- **Modular Add-On Store:** À la carte extra branches, custom domains, white-label app slot, extra storage, and Q7 message credit packs.
- **Usage Metering & Platform Analytics:** Per-tenant quota alerts, platform ops health, cohort retention, MRR, and churn dashboards (`super_admin` / `platform_finance`).
- **Trust-Group / Diocese Parent Billing:** Consolidated invoicing where one parent organization pays for multiple child temples.

---

### Module 10 — Security, Audit, Backup & Compliance *(Locked: Q10 — C)*

**V1 Features**
- **RBAC & Access Hardening:** Server-side `requirePermission(resource, action)` on every endpoint (default-deny), resolving `P0-1`–`P0-4` and `P1-6` security findings, short-lived sessions, secure cookie/token rotation, and rate limiting.
- **MFA / 2FA & Support Grants:** Mandatory 2FA for privileged tenant & platform roles; Support Grant impersonation requires explicit tenant approval or governed grant, 2FA OTP, auto-expiry timer, blue UI banner, and hard Finance Lock.
- **Encryption & PII Masking:** TLS in transit, encryption at rest, field-level encryption for PAN/secrets, masked display across `Temple360Page`, priest queues, and logs (including custom fields flagged `is_pii`).
- **Immutable Audit Trail & Anomaly Detection:** Append-only logs capturing `actor_id`, `role`, `tenant_id`, `action`, `resource`, `before/after` diff, `reason`, `ip`, `user_agent`, and `request_id` for RBAC changes, financial approvals, CSV exports, merges, deletions, and support access; alerts on suspicious login/export spikes.
- **Automated Encrypted Backups & Restore Drills:** Scheduled DB and object-storage backups with retention policies, point-in-time recovery target, and logged restore verification drills (`PRODUCTION.md` gate).
- **Compliance & Tenant-Isolation Verification:** Automated cross-tenant access tests in CI ensuring zero `temple_id` / `organization_id` leaks, plus configurable data retention and anonymization schedules aligned with applicable Indian privacy and trust laws (CA/legal review prior to launch).

---

### Module 11 — Reports, Analytics & Scheduled Exports *(Locked: Q11 — C)*

**V1 Features**
- **Role-Scoped Dashboards:** Dedicated operational/financial overview cards per role (`temple_admin`, `accountant`, `priest_coordinator`, `event_lead`, `storekeeper`, `comms_coordinator`, `super_admin`).
- **Core Financial & Statutory Reports:** Daily counter collection, shift variance report, bank/UTR/cheque reconciliation, fund-wise ledger, Trial Balance, Income & Expenditure, Balance Sheet, Budgets vs Actuals, Vendor Aging, Dakshinai Payouts, Donation Summary, Annual 80G Consolidated Statement, and Form 10BD export.
- **Operational & Engagement Reports:** Seva slot utilization & cancellation rates, Priest workload/attendance, Inventory valuation/expiry/wastage/BOM variance, Annadhanam meals served, Gate throughput & conflict logs, Devotee cohort/tier retention, Campaign ROI & Support SLA compliance.
- **Custom Report Builder:** Select permitted entity/fields, apply filters/grouping/date ranges, and save reusable views per tenant.
- **Scheduled Delivery & Audit Log:** Cron-based PDF/CSV/Excel delivery enforcing recipient RBAC permissions (no unauthorized PII leaks via scheduled email) and logging every generated export.
- **Scale Readiness:** Pre-aggregated daily summary tables / materialized views and read-replica routing for heavy `Large`-mode historical queries.

---

### Module 12 — Integrations, APIs, Webhooks & Automation *(Locked: Q12 — C)*

**V1 Features**
- **Versioned REST API & OpenAPI Spec:** Documented `/api/v1/*` endpoints matching `API.md`, consistent error envelopes (`401`/`403`/`404`/`422`/`429`), pagination, and idempotency keys for write operations.
- **Scoped Tenant API Keys:** Create/revoke/rotate keys with granular permission scopes, IP allowlists, and per-key rate limits.
- **Outbound Signed Webhooks:** HMAC-SHA256 signed events (`booking.confirmed`, `donation.reconciled`, `shift.closed`, `ticket.overdue`, etc.) with exponential retry, dead-letter queue (DLQ), replay button, and delivery logs.
- **Pluggable External Adapters:** Payment gateways & UPI AutoPay, SMS/WhatsApp/Email providers, object storage, live stream providers, and Panchangam/calendar feed adapters.
- **Accounting & Import/Export Bridges:** Configurable Tally / Zoho Books export + bank CSV import mapping templates, plus bulk CSV onboarding importers (with dry-run validation) for migrating existing devotees, sevas, and opening stock/balances.
- **Guarded Workflow Automation Rules:** Trigger → Condition → Action builder (e.g., *low stock → notify `storekeeper`*, *mandate failed → trigger Q7 nudge*, *duty completed → queue prasadam alert*). Guardrails explicitly block automations from bypassing `maker ≠ checker`, period locks, consent rules, or credit caps.

---

## 4. Operating-Mode Progressive Disclosure Matrix

| Capability Group | `Small` (Default) | `Medium` (Default) | `Large` (Default) |
| :--- | :--- | :--- | :--- |
| Bookings, 10-min Hold, Cutoff, 1x Reschedule | ON (shared pool) | ON (split quota) | ON (split quota) |
| One-time/Counter Donations, Funds, 80G PDF | ON | ON | ON |
| Hundi Dual-Witness, Recurring Mandates, In-Kind, Form 10BD | Opt-in | ON | ON |
| Counter Shift Close, Simple Expenses, Bank Deposit | ON | ON | ON |
| Safe Drops, Double-Entry GL, Budgets, Payables, Tally/Zoho | Opt-in | ON | ON |
| Devotee ID, Family/Star, History, Consent, Walk-in Link | ON | ON | ON |
| Auto Tiers, Unified Timeline, Custom Fields | Opt-in | ON | ON |
| Priest Roster, Leave/Sub, Sankalpam Queue | ON | ON | ON |
| Rotations, Attendance, Dakshinai Shares, Samagri Lists | Opt-in | ON | ON |
| Single-Store Inventory, Annadhanam Slot, Single-Scan QR | ON | ON | ON |
| PO/GRN, Vault Custody, Multi-Store, FEFO, BOM, Multi-Gate QR, Volunteer Portal | Opt-in | ON | ON |
| Transactional Alerts, Announcements, Simple Queries | ON | ON | ON |
| Push, Multi-Agent Inbox, Drip Journeys, Campaign Analytics | Opt-in | ON | ON |
| Fixed Public Site, Subdomain, Shared App/PWA | ON | ON | ON |
| Drag-and-Drop CMS, Custom Domain, Live Darshan, Multi-Branch | Opt-in | ON | ON |
| SaaS Plan Limits, Core Audit, Core Reports, Core Adapters | ON | ON | ON |
| Custom Report Builder, API Keys, Webhooks, Automation Rules, Trust-Group Billing | Opt-in | Opt-in / ON | ON |

---

## 5. Recommended Delivery Guardrail (Zero Scope Cut)

Because **Q2–Q12** are all locked at **Option C**, the total feature footprint forms a full multi-module Temple ERP + SaaS platform. To protect launch quality without dropping any locked requirement, deliver in controlled waves:

1. **Wave 1 — Launch Core (V1.0):** `P0-1`–`P0-4` / `P1-6` security fixes, RBAC + `'Website & Mobile'` seed, Q1 Theatre-pattern Bookings, Q2 Core/80G/Hundi Donations, Q3 Counter Shifts + Expenses + Recon, Q4 Core Devotees + Merge/Privacy, Q5 Roster/Leave/Sankalpam, Q6 Single-Store + Annadhanam + Online/Offline QR, Q7 Transactional SMS/Email/WhatsApp + DLT + Inbox SLA, Q8 Structured CMS + Responsive Web/PWA, Q9 Plan Flags + Billing + Support Grant, Q10 Audit + Backups + Encryption, Q11 Core Reports.
2. **Wave 2 — Full ERP Depth (V1.1 Fast-Follow):** Q2 Mandates/In-Kind/Form 10BD, Q3 Double-Entry GL/Budgets/Payables/Tally CSV, Q4 Auto Tiers/Custom Fields, Q5 Rotations/Dakshinai/Samagri, Q6 Multi-Store/FEFO/BOM/Vault/Multi-Checkpoint QR/Volunteer Portal, Q7 Drip/Campaign Analytics/Credit Wallet.
3. **Wave 3 — Ecosystem & Native Scale (V1.2):** Q8 Drag-and-Drop Multi-Page Builder, Live Darshan Queue Board & Native Store Container App releases, Q9 Self-Serve Add-On Store & Parent Trust Billing, Q11 Custom Report Builder & Read-Replicas, Q12 OpenAPI, API Keys, Signed Webhooks & Automation Rules.
4. **Phase 2 (Explicitly Deferred):** Booking Waitlist queues & exact mandapam seat/row maps (from Q1).
