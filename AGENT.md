# AGENT.md — Engineering & AI Agent Guardrails (Temple Management Platform)

> **Purpose:** Non-negotiable rules for developers and AI coding agents working on this repository. Always follow `plan.md` first. If a requested change conflicts with a rule below, **stop and ask** before writing code.

---

## 1. Core Architecture Rules (Do Not Break)

1. **Single Modular Platform:**
   - Do **not** fork codebases or hardcode `if (templeSize === 'small')` branches.
   - Control features, menus, and role visibility strictly via DB entitlement flags (`tier_mode` / enabled modules) on the tenant.

2. **Two-Level Tenancy (`organization_id` → `temple_id`):**
   - Every tenant-owned query, insert, update, and delete **must** filter by both `organization_id` and `temple_id` (enforced via middleware).
   - Never trust `templeId` or `orgId` passed from query params (`?templeId=`), body, or headers to override `req.user` scope.

3. **Strict 1 User = 1 Role:**
   - Each user holds a single role and single scope (`organization_id` or `temple_id`).
   - Whenever a user's role or status changes, **immediately revoke** their active sessions / refresh tokens (`user_sessions` / `jti`).

4. **Tenant-Scoped RBAC (Never Global):**
   - `role_permissions` must always be scoped to `organization_id` / `temple_id`.
   - Base templates are protected (clonable, never deletable).
   - Custom Role Builder must validate strictly against an **allowlisted `resource:action` registry**.

---

## 2. Security & Boundary Rules (P0 Non-Negotiables)

- **No Platform Escalation (`P0-1`):** `PATCH /api/rbac/users/:id/role` must use a strict allowlist that rejects all `platform_*` roles.
- **No Direct Platform → Tenant Writes (`P0-2`):** `super_admin`, `support_executive`, and `platform_finance` have **zero direct write access** on tenant admin, finance, or RBAC routes.
- **Strict Support Grant Impersonation:**
  - Impersonation requires an active, temple-approved `support_grants` row (ticket + expiry) **and** verified **2FA TOTP**.
  - Finance/ledger mutations remain **blocked** during impersonation.
  - Every impersonated action must log `impersonated_by`, `grant_id`, and `ticket_id`.
- **Compulsory Devotee Auth & Server Pricing (`P0-3`):**
  - Public browsing is open; `POST /api/bookings` and `POST /api/donations` require an authenticated `devotee` session (`req.user.id`).
  - Always derive prices from the DB. Never trust client-supplied `amount`, `status`, or `is_80g`.
  - Records stay `pending` until payment verification completes; only verified payments post to the ledger with an **atomic receipt sequence**.
- **Auth Hardening (`P0-4`):**
  - Rate limit auth endpoints (especially `/register`, `/login`).
  - Encrypt `two_fa_secret` at rest; enforce mandatory 2FA for `super_admin`.
- **Maker ≠ Checker:**
  - No user (including `accountant` or `counter_staff`) may approve their own finance entry, cash variance, void, discount, refund, or shift reopen.
- **PII Protection:**
  - Mask emails/phones by default on `Temple360Page`; require an audited reason to unmask.
  - Split CSV exports into a dedicated, audit-logged `export` permission.

---

## 3. Role Implementation Cheatsheet

- **Platform (Active V1):** `super_admin`, `support_executive`, `platform_finance` (`platform_admin` and `read_only_auditor` stay inactive/hidden in DB).
- **Tenant Templates:** `temple_admin`, `accountant`, `counter_staff`, `priest_coordinator`, `priest`, `storekeeper`, `event_lead`, `gate_staff`, `volunteer`, `comms_coordinator`, `devotee`.
- **Never hide-only:** Hiding sidebar links in React is UX only. Every backend route must enforce explicit `requireAuth`, `enforceTenantScope`, and `requirePermission(resource, action)`.

---

## 4. Coding & Migration Standards

1. **Database Changes:** Always write reversible migrations. Never silently mutate production-like seed permissions globally.
2. **Audit Logging:** Log all sensitive actions: RBAC edits, custom role changes, finance approvals, shift overrides/reopens, PII unmasking, CSV exports, and support impersonation.
3. **API Consistency:** Return `401` (unauthenticated), `403` (missing permission/tenant mismatch), and `404` (cross-tenant IDOR protection) consistently without leaking tenant existence.
4. **No Bulk Guessing:** Make small, focused edits tied to a specific item in `plan.md`. Do not refactor unrelated modules in the same commit.

---

## 5. Pre-PR Verification Checklist

Before marking any task complete, verify:
- [ ] Backend route has explicit permission check (not just `requireAuth` + `enforceTenantScope`).
- [ ] Cross-tenant access test passes (User A in Temple 1 cannot read/write Temple 2).
- [ ] Platform role cannot directly write to tenant finance/RBAC routes.
- [ ] `maker ≠ checker` holds for approval/override/reopen endpoints.
- [ ] Sensitive actions emit an audit log entry.
- [ ] UI hides unauthorized actions *and* gracefully handles `403` from the API.
- [ ] New migrations and seed changes preserve `Small` / `Medium` / `Large` entitlement defaults.