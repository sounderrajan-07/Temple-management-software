# Temple Management Platform — Architecture, Roles & Implementation Plan

> **Status:** Locked & Ready for Engineering Kickoff (12/12 Decisions Finalized)
> **Scope:** Single Modular Platform (`Small`, `Medium`, `Large` operating modes)
> **Note on Open Gaps:** Sections 6–15 of the original specification and exact *Sacred Modern Design System* tokens (hex colors, typography scale) are pending from the team and should be appended once available.

---

## 1. Executive Summary & Locked Decisions (12/12)

This platform is built as **one single codebase and one portal** using tenant configuration and DB entitlement flags (`tier_mode`) to progressively unlock modules, approval layers, and roles across **Small**, **Medium**, and **Large** temples/trusts.

| # | Decision Topic | Locked Choice | Architectural Rule / Implication |
| :--- | :--- | :--- | :--- |
| **1** | Platform Model | **Single Modular Platform** (`Small` / `Medium` / `Large`) | One codebase & UI; menus, roles, and approval flows toggle via DB entitlement flags (no hardcoded mode forks). |
| **2** | Tenancy Hierarchy | **B — `organization` (Trust) → `temple` (Branch)** | `Small`/`Medium` default to `1 org = 1 temple` with branch switcher hidden; `Large` multi-branch trusts work without DB migration. |
| **3** | Role Management | **C — Templates + Custom Role Builder** | Tenant-scoped `role_permissions` (replacing global table). Protected base templates + custom roles with allowlisted `resource:action` keys and effective-access preview. |
| **4** | Trustee / Portal | **Single Portal** (No separate Trustee portal) | All tenant operations stay in one portal; backend still enforces `maker ≠ checker` on approvals. |
| **5** | `accountant` Scope | **B — Small-Temple Helper Hybrid** | Finance, Donations, Counter reconciliation, Reports + Devotees view & logged CSV export. `Settings & RBAC` edit and non-finance edits are cut. |
| **6** | Counter Shift Close | **B + C Hybrid** | Normal shift close = `counter_staff` self-lock (immutable snapshot). High variance, void, discount, refund, or shift reopen = `temple_admin` or `accountant` approval (`maker ≠ checker`). |
| **7** | `priest` Role | **B — `priest_coordinator` + `priest`** | Coordinator manages duty assignment, leave approvals, substitutes, and conflict overrides (with reason). Normal priest sees own duties, sanctum status, and leave requests only. |
| **8** | 5 Extra Ops Roles | **C — V1 Default Templates** | `storekeeper`, `event_lead`, `gate_staff`, `volunteer`, and `comms_coordinator` ship as V1 templates, tied to mode/module flags to keep `Small` mode clean. |
| **9** | Multi-Role per User | **A — Strict 1 User = 1 Role** | Each user holds one role and one scope (`organization_id` or `temple_id`). Role changes immediately revoke active JWT/refresh sessions. |
| **10** | Public & Devotee | **B — Compulsory Devotee Login** | Public website browsing is open; Seva bookings and Donations require login (`user_id` bound), server-derived DB prices, `pending` pre-payment state, and atomic receipt sequences. |
| **11** | Platform Roles (V1) | **B — 3 Active Roles Only** | `super_admin`, `support_executive`, and `platform_finance`. `platform_admin` and `read_only_auditor` remain inactive/hidden in DB for V1. `Temple360Page` masks PII by default; `super_admin` 2FA is mandatory. |
| **12** | Platform → Tenant Access | **A — Strict Support Grant** | Zero direct tenant admin/finance/RBAC writes by platform roles. Impersonation requires explicit temple-approved grant (ticket + time window) + 2FA OTP + finance locked + full audit log. |

---

## 2. Operating Modes (Progressive Disclosure)

All modes share the exact same backend APIs and database schema. Visibility and capabilities are controlled strictly by **tenant entitlement flags**.

| Feature Area | Small Mode | Medium Mode | Large / Trust Mode |
| :--- | :--- | :--- | :--- |
| **Active Org Hierarchy** | `1 org = 1 temple` (hidden) | `1 org = 1 temple` (hidden) | Multi-branch switcher enabled |
| **Default Visible Roles** | `temple_admin`, `accountant`, `counter_staff`, `priest_coordinator` (or `priest`), `devotee` | Small + `gate_staff`, `event_lead`, `storekeeper`, `volunteer`, `comms_coordinator` | All tenant templates + Trust/Branch oversight via Custom Roles |
| **Custom Role Builder** | Hidden (templates only) | Enabled | Enabled with approval guardrails |
| **Counter Operations** | Cashier self-close + `temple_admin`/`accountant` exception approval | Shift ledger + variance thresholds + supervisor overrides | Multi-counter shift reconciliation + audit reports |
| **Priest Scheduling** | Simple duty & leave view | `priest_coordinator` + conflict detection + substitutes | Multi-sanctum roster + skill/language matching |

---

## 3. Core Architecture & Tenancy Hierarchy

### 3.1 Database Hierarchy
```text
organizations (Trust / Billing Owner)
  └── temples (Branch / Operational Unit)
        ├── roles (Tenant-scoped templates & custom roles)
        ├── role_permissions (Scoped to org_id / temple_id, NEVER global)
        ├── users (1 user = 1 role + single scope)
        ├── user_sessions (Tracks jti / refresh tokens for instant revocation)
        ├── support_grants (Temporary temple-approved access windows)
        └── operational tables (bookings, donations, shifts, ledger, inventory, etc.)
```

### 3.2 Three-Layer Role Architecture
1. **System Platform Roles (Global, non-assignable by temples):**
   - Active in V1: `super_admin`, `support_executive`, `platform_finance`
   - Inactive/Hidden for V1 (reserved for Phase 2): `platform_admin`, `read_only_auditor`
2. **Protected Tenant Templates (Clonable, cannot be deleted):**
   - `temple_admin`, `accountant`, `counter_staff`, `priest_coordinator`, `priest`, `storekeeper`, `event_lead`, `gate_staff`, `volunteer`, `comms_coordinator`, `devotee`
3. **Tenant Custom Roles (`org_id` / `temple_id` scoped):**
   - Created via Custom Role Builder using **allowlisted `resource:action` keys** only.
   - Must display an **effective-access preview** before saving.
   - Sensitive keys (`finance:approve`, `period:lock`, `rbac:manage`) require explicit warning toggles.

---

## 4. Role × Module Permission Matrix (V1 Baseline)

Legend: `V` = View | `C` = Create | `E` = Edit | `A` = Approve / Override | `X` = Export (Logged) | `—` = No Access

### 4.1 Platform Roles (SaaS Level)
| Role | Temples & Billing | Temple360 PII | Audit Logs | Support Tickets | Direct Tenant Write | Impersonation |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`super_admin`** | V / C / E / A | Masked (Unmask w/ Audit) | V | V / E | **— (Blocked)** | Grant + 2FA + Finance Locked |
| **`support_executive`** | V (Basic) | Masked | — | V / E | **— (Blocked)** | Grant + 2FA + Finance Locked |
| **`platform_finance`** | V / E (Plans/Invoices) | Masked | — | — | **— (Blocked)** | **— (Blocked)** |

### 4.2 Tenant Roles (Temple Level)
| Role | Settings & RBAC | Finance Ledger | Donations | Counter Shifts | Bookings & Sevas | Poojas & Catalog | Priest Roster | Devotees | Inventory | Festivals / Events | Check-in (QR) | Comms & Website | Reports |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`temple_admin`** | V / C / E / A | V / A | V / A | V / A | V / C / E / A | V / C / E | V / C / E / A | V / C / E / X | V / C / E | V / C / E | V / E | V / C / E | V / X |
| **`accountant`** | **— (No Edit)** | V / C / E* | V / C / E | V / A | V | V | — | V / X (Logged) | — | — | — | — | V / X |
| **`counter_staff`** | — | — | V / C | V / C (Self-close) | V / C | V | — | V / C | — | — | V | — | — |
| **`priest_coordinator`** | — | — | — | — | V (Assigned) | V | V / C / E / A | — | — | V | — | — | — |
| **`priest`** | — | — | — | — | — | V (Own) | V (Own / Leave) | — | — | — | — | — | — |
| **`storekeeper`** | — | — | — | — | — | — | — | — | V / C / E | V | — | — | V (Stock) |
| **`event_lead`** | — | — | — | — | V | V | — | — | V | V / C / E | V | V | V (Event) |
| **`gate_staff`** | — | — | — | — | — | — | — | — | — | V | V / E | — | — |
| **`volunteer`** | — | — | — | — | — | — | — | — | — | V (Assigned) | V (Assigned) | — | — |
| **`comms_coordinator`** | — | — | — | — | — | V | — | V (Consent) | — | V | — | V / C / E | — |
| **`devotee`** | — | — | V / C (Own) | — | V / C (Own) | V | — | V / E (Own) | — | V | V (Own QR) | — | — |

*\*`accountant` cannot self-approve entries they created (`maker ≠ checker`). CSV exports use a dedicated `export` permission key and emit an audit log.*

---

## 5. Key Operational Workflows

### 5.1 Counter Shift Hybrid Close (`Q6: B + C`)
1. **Normal Close (Cashier Self-Close):** `counter_staff` submits opening float, collections, and counted cash. If variance is within the temple's configured threshold, the shift **auto-locks** with an immutable snapshot.
2. **Exception Flow (Approval Required):** If cash variance exceeds threshold, OR for any **void, discount, refund, or shift reopen**, the request routes to `temple_admin` or `accountant`.
3. **Rule:** `maker ≠ checker` is strictly enforced; a cashier cannot approve their own variance or reopen.

### 5.2 Priest Scheduling (`Q7: B`)
1. `priest` views assigned duties, updates sanctum completion status, and submits leave requests.
2. `priest_coordinator` handles duty assignment, leave approvals, substitute assignment, and clash overrides (mandatory override reason logged).

### 5.3 Devotee Booking & Donation Flow (`Q10: B`)
1. Public website allows browsing schedules, sevas, and festivals without login.
2. Any **Seva Booking** or **Donation** requires authenticated `devotee` login (`user_id` bound).
3. Server always derives prices from the database (never trusts client `amount`, `status`, or `is_80g`).
4. Entries remain `pending` until payment gateway verification completes; only verified payments post to the ledger with an **atomic receipt sequence**.
5. Optional *Hide name on public donor wall* toggle handles privacy for logged-in donors.

### 5.4 Strict Support Grant Impersonation (`Q12: A`)
1. Platform roles (`super_admin`, `support_executive`, `platform_finance`) have **zero direct write access** to tenant finance/RBAC routes.
2. To assist a temple, the temple admin opens the support ticket and clicks **Grant Temporary Access** (e.g., `1h` / `4h` window, finance module locked).
3. Platform staff verifies **2FA TOTP** to start the impersonation session.
4. Every action logs `impersonated_by`, `grant_id`, `ticket_id`, and timestamp; access auto-expires or can be revoked immediately by the temple admin.

---

## 6. Critical Security & Codebase Fixes (Before Feature Rollout)

- **`P0-1` (RBAC Escalation):** Block assignment of `platform_*` roles in `PATCH /api/rbac/users/:id/role` via strict allowlist.
- **`P0-2` (Cross-Tenant Platform Bypass):** Block direct platform role writes on all tenant admin, finance, and RBAC routes regardless of `?templeId=N`.
- **`P0-3` (Devotee Identity & Pricing):** Require auth on `POST /api/bookings` and `POST /api/donations`; derive price server-side; bind `/api/devotee/home` and `repeat-booking` strictly to `req.user.id` (remove phone/email matching).
- **`P0-4` (Auth Hardening):** Add rate limiting and password complexity on `POST /api/auth/register`; implement `jti` / `user_sessions` tracking for instant revocation on role change; encrypt `two_fa_secret` at rest.
- **`P1-6` (Global Matrix Fix):** Migrate `role_permissions` to include `organization_id` / `temple_id` scoping; add missing `'Website & Mobile'` module key.
- **Route Permission Gaps:**
  - Add explicit role checks on `staffHomes.js` (`/priest/home`, `sanctum-status`, `priest/leave`).
  - Move `templeOps.js` roster/inventory/annadhanam routes off `Settings & RBAC` / `Overview` to dedicated permission keys.
  - Fix `PATCH /ops/festivals/:id` missing permission check.
  - Fix `communications.js` cross-tenant `reply` IDOR and `assign` 500 crash.
  - Split CSV export (`GET /api/admin/settings/export/:entity`) into a dedicated logged `export` permission.

---

## 7. Phased Implementation Roadmap

### Phase 0 — Foundation & Security Hardening (Immediate)
- Add `organizations` table & `organization_id` FK on `temples`; upgrade `enforceTenantScope` to check `org_id` + `temple_id`.
- Migrate `role_permissions` to tenant-scoped schema and seed all V1 roles (`Small` / `Medium` / `Large` entitlement flags).
- Execute all `P0-1` to `P0-4` and `P1-6` security fixes.
- Encrypt `two_fa_secret` and enforce mandatory 2FA for `super_admin`.

### Phase 1 — Core Operations & Strict Governance
- Implement `support_grants` table + UI toggle + TOTP-gated impersonation flow.
- Implement `counter_shifts` hybrid ledger (self-close snapshot + exception approval queue).
- Implement `priest_coordinator` vs `priest` scheduling, leave, and override logging.
- Gate `Temple360Page` PII behind default masking + audited unmask action.
- Lock `devotee` booking/donation flow to login + server pricing + verified payment webhook + atomic receipts.

### Phase 2 — Expansion & Polish
- Enable Custom Role Builder UI (with allowlist + effective-access preview) for `Medium` / `Large` modes.
- Roll out dedicated dashboards for `storekeeper`, `event_lead`, `gate_staff` (QR check-in), `volunteer`, and `comms_coordinator`.
- Optionally enable `platform_admin` and `read_only_auditor` roles if SaaS team grows.