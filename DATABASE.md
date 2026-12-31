# DATABASE.md — Temple Management Platform PostgreSQL Specification

> **Status:** Locked (4 / 4 Architecture Decisions Finalized)
> **Engine:** PostgreSQL (recommended 16+ for modern partition, RLS, and concurrent detach support)
> **Related Docs:** `FEATURES.md` (12 / 12 modules), `API.md` (5 / 5 decisions), `plan.md` (roles, hierarchy, locked rules), `AGENT.md` (engineering guardrails), `PRODUCTION.md` (go-live checklist).

---

## 1. Locked Architecture Decisions (4 / 4)

| # | Decision Area | Locked Choice | Summary |
| :--- | :--- | :--- | :--- |
| Q1 | Keys & Tenant Isolation | **B — App + RLS + Prefixed ULID `TEXT`** | Prefixed time-sortable ULID `TEXT COLLATE "C"` primary keys matching `API.md` 1:1; app `WHERE` scoping paired with PostgreSQL `FORCE ROW LEVEL SECURITY` via `SET LOCAL` |
| Q2 | Money & Invariants | **B — `NUMERIC(14,2)` + DB Constraints & Triggers** | `NUMERIC(14,2)` totals (`currency CHAR(3) DEFAULT 'INR'`), `NUMERIC(14,4)` inventory/BOM unit costs, `CHECK` constraints (`maker ≠ checker`), immutability triggers, `DEFERRABLE` double-entry balance trigger |
| Q3 | Partitioning & Rollups | **B — Selective Partitioning + Daily Rollups** | Core transactional tables unpartitioned; monthly range partitions on high-churn logs (`audit_logs`, `gate_scans`, `comms_events`, `webhook_deliveries`); daily/weekly partitions on `idempotency_keys`; pre-aggregated rollup tables |
| Q4 | Encryption, Backups & Migrations | **B — Envelope + Blind Index + Verified Backups** | AES-256-GCM versioned envelope encryption (`v1:`), HMAC-SHA256 blind indexes, `Argon2id`/hashed creds, `receipt_snapshots` for safe anonymization, daily physical + WAL backups (`backup_restore_drills`), expand-and-contract migrations + idempotent seeds |

---

## 2. Database Roles, RLS Context & Prefixed ID Catalog

### 2.1 PostgreSQL Roles

| Role | Privileges | Usage |
| :--- | :--- | :--- |
| `app_runtime` | Non-superuser, **no `BYPASSRLS`**, DML only (`SELECT/INSERT/UPDATE/DELETE` as permitted) | API server & standard tenant workers |
| `app_migrator` | Schema owner, DDL rights; isolated from runtime env | CI/CD migration runner only |
| `app_worker_sys` | Scoped non-superuser with explicit policies/functions | Partition manager, backup drill logger, platform billing crons |
| `app_readonly_bi` | Read-only access to rollup & permitted analytical views | Scheduled BI / replica reporting |

### 2.2 Transaction-Local RLS Context (`SET LOCAL`)

Inside every request transaction (compatible with transaction-mode connection poolers such as PgBouncer):

```sql
SET LOCAL app.role_scope      = 'tenant';          -- 'public' | 'devotee' | 'tenant' | 'org' | 'platform'
SET LOCAL app.current_org_id  = 'org_01JH1...';    -- active organization
SET LOCAL app.current_temple_id = 'tmp_01JH1...';  -- active temple (empty for platform-wide queries)
SET LOCAL app.current_user_id = 'usr_01JH1...';    -- authenticated actor
SET LOCAL app.support_grant_mode = 'false';        -- 'true' enables extra DB-side guard for Finance Lock
```

- **Fail-Closed Behavior:** Unset `app.current_temple_id` evaluates via `current_setting('app.current_temple_id', true)` to `NULL`, returning **zero rows** on tenant tables rather than leaking cross-tenant records.
- **`API.md` Alignment:** Zero rows returned by RLS map cleanly to uniform `404 RESOURCE_NOT_FOUND` responses in the API layer.
- **Extra Support Finance Lock Guard:** Financial tables may optionally enforce `current_setting('app.support_grant_mode', true) IS DISTINCT FROM 'true'` on write policies as defense-in-depth alongside API middleware's `403 SUPPORT_FINANCE_LOCKED`.

### 2.3 Prefixed Time-Sortable ULID Primary Keys

All primary keys use `TEXT COLLATE "C"` storing `<prefix>_<26-char-ULID>` (time-ordered byte-wise regardless of OS locale):

| Prefix | Entity | Prefix | Entity | Prefix | Entity |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `org_` | Organization / Trust | `usr_` | User Account | `tmp_` | Temple / Branch |
| `ses_` | User Session | `key_` | API Key | `sgr_` | Support Grant |
| `sv_` | Seva Definition | `sl_` | Seva Slot | `bk_` | Booking |
| `rfr_` | Refund Request | `qrp_` | Signed QR Pass | `fnd_` | Fund Category |
| `don_` | Donation | `rcp_` | Receipt / 80G | `hnd_` | Hundi Count |
| `mnd_` | Recurring Mandate | `ikd_` | In-Kind Donation | `ctr_` | Counter |
| `shf_` | Counter Shift | `sdp_` | Safe Drop | `exp_` | Expense Voucher |
| `per_` | Accounting Period | `coa_` | Chart of Accounts | `jrn_` | Journal Entry |
| `bdg_` | Budget | `vnd_` | Vendor | `vbl_` | Vendor Bill |
| `dev_` | Devotee | `fam_` | Family Member | `seg_` | Devotee Segment |
| `cfd_` | Custom Field Def | `prs_` | Priest | `dty_` | Roster Duty |
| `plv_` | Priest Leave | `dak_` | Dakshinai Payout | `sam_` | Samagri Request |
| `str_` | Store / Branch | `itm_` | Inventory Item | `bat_` | Inventory Batch |
| `stk_` | Stock Ledger Row | `po_` | Purchase Order | `grn_` | Goods Receipt Note |
| `vlt_` | Vault Item / Move | `bom_` | Recipe / BOM | `run_` | Production Run |
| `fst_` | Festival | `ann_` | Annadhanam Slot | `scn_` | Gate QR Scan |
| `vol_` | Volunteer | `tpl_` | Comms Template | `cmp_` | Comms Campaign |
| `flw_` | Drip Journey | `tkt_` | Support Ticket | `msg_` | Ticket Message |
| `ntf_` | Notification | `pg_` | CMS Page | `dom_` | Temple Domain |
| `pln_` | SaaS Plan | `sub_` | Subscription | `inv_` | SaaS Invoice |
| `aud_` | Audit Log | `whk_` | Webhook Endpoint | `dlv_` | Webhook Delivery |
| `imp_` | Import Job | `aut_` | Automation Rule | `drl_` | Restore Drill |

*(Use unique prefixes per table and add `CHECK (id ~ '^[a-z]{2,4}_[0-9A-HJKMNP-TV-Z]{26}$')` on core PK columns if strict format enforcement is desired.)*

---

## 3. Core Data Types, Invariants & Trigger Contracts

### 3.1 Money, Dates & Optimistic Locking

- **Money Totals:** `NUMERIC(14,2)` + `currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$')` (supports up to `999,999,999,999.99`, matching `API.md` `"500.00"` strings).
- **Unit Rates / BOM Costs:** `NUMERIC(14,4)` (inventory purchase prices, recipe/prasadam ingredient unit costs).
- **Quantities:** `NUMERIC(14,3)` for weight/volume stock (kg/g/L/ml) and `INTEGER` for discrete counts (seva slots, meals, QR scans).
- **Timestamps:** `TIMESTAMPTZ` stored in UTC; calendar-only fields (seva date, Panchangam, birth/anniversary) stored as `DATE`.
- **Optimistic Locking (`API.md` `If-Match`):** Every mutable entity carries `version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)` updated via `WHERE id = $1 AND version = $2` with `SET version = version + 1`.

### 3.2 Core `CHECK` Constraints

- **Maker ≠ Checker:** `CHECK (checker_id IS NULL OR maker_id <> checker_id)` on `refund_requests`, `counter_shifts` (variance/reopen approvals), `expenses`, `accounting_periods` (reopen), `dakshinai_payouts`, `vendor_bills`, and `stock_adjustments`.
- **Dual Custody / Dual Witness:**
  - `hundi_counts`: `CHECK (witness_2_id IS NULL OR witness_1_id <> witness_2_id)`.
  - `vault_movements`: `CHECK (custodian_id <> witness_id)`.
- **Slot Capacity:** `CHECK (booked_qty >= 0 AND held_qty >= 0 AND booked_qty + held_qty <= capacity)`.
- **Journal Line Sign:** `CHECK ((debit_amount > 0 AND credit_amount = 0) OR (credit_amount > 0 AND debit_amount = 0))` on `journal_lines`.
- **Single-Currency Ledger Posting (V1):** `CHECK (currency = 'INR')` or matched entry-level currency check across `journal_lines`.

### 3.3 Immutability & Double-Entry Triggers

- **Append-Only / Immutable Tables (`BEFORE UPDATE OR DELETE`):**
  - Strictly immutable always: `receipts`, `receipt_snapshots`, `stock_ledger`, `devotee_merge_log`, `audit_logs`, `gate_scans`, `message_wallet_txns`.
  - Immutable once finalized: `journal_entries` & `journal_lines` (when `status = 'posted'`), `hundi_counts` (when `status = 'locked'`), `counter_shifts` (locked snapshot fields; reopen creates explicit audit + new state record).
  - Corrections use reversal/reissue rows referencing `reverses_id`, never destructive edits.
- **Deferred Double-Entry Balance Check:**
  - `CONSTRAINT TRIGGER` (`AFTER INSERT OR UPDATE OR DELETE ON journal_lines DEFERRABLE INITIALLY DEFERRED`) checks that whenever parent `journal_entries.status = 'posted'`, line count is `>= 2`, total debits `> 0`, and `SUM(debit_amount) = SUM(credit_amount)`.
  - Companion trigger on `journal_entries` (`AFTER UPDATE OF status`) enforces the same check when transitioning `draft` → `posted`.
  - Map DB exception code (`SQLSTATE 'P0001'` / custom `ERRCODE`) to `API.md` `422 UNBALANCED_JOURNAL`.

---

## 4. Schema Blueprint (Modules 1–12 + Auth & Platform)

*(Common columns omitted for brevity on tenant tables: `organization_id TEXT NOT NULL`, `temple_id TEXT NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `version INTEGER NOT NULL DEFAULT 1` where mutable.)*

### 4.0 Auth, RBAC, Tenancy, Support Grants & Idempotency

- **`organizations`**: `id (org_)`, `name`, `legal_name`, `gst_number`, `status`, `created_at`.
- **`temples`**: `id (tmp_)`, `organization_id`, `slug UNIQUE`, `name_en`, `name_ta`, `operating_mode ('small'|'medium'|'large')`, `timezone DEFAULT 'Asia/Kolkata'`, `is_80g_enabled`, `pan_enc`, `status`.
- **`module_catalog`**: `key PK` (includes **`'website_mobile'`** labeled `'Website & Mobile'`), `name`, `default_small`, `default_medium`, `default_large`.
- **`temple_feature_flags`**: `(temple_id, module_key) PK`, `enabled BOOLEAN`, `source ('plan'|'mode'|'override')`, `updated_by`.
- **`users`**: `id (usr_)`, `email_hash UNIQUE`, `email_enc`, `mobile_hash`, `mobile_enc`, `password_hash` (`Argon2id`), `full_name`, `is_platform_user`, `mfa_enabled`, `status`.
- **`roles` & `permissions` & `role_permissions`**: role catalog covering tenant roles (`temple_admin`, `accountant`, `counter_staff`, `priest_coordinator`, `priest`, `storekeeper`, `event_lead`, `gate_staff`, `volunteer`, `comms_coordinator`) and platform roles (`super_admin`, `support_executive`, `platform_finance`). `accountant` omits `settings:write` and `rbac:write` while keeping `devotees:read` and `devotees:export`.
- **`user_role_assignments`**: `id`, `user_id`, `role_id`, `organization_id`, `temple_id NULL` (null for org/platform scope), `status`.
- **`user_sessions`**: `id (ses_)`, `user_id`, `auth_type ('cookie'|'jwt'|'support_grant')`, `refresh_token_hash UNIQUE`, `token_family_id`, `support_grant_id NULL`, `ip_addr`, `user_agent`, `expires_at`, `revoked_at`.
- **`mfa_credentials`**: `id`, `user_id`, `totp_secret_enc`, `backup_codes_hash[]`, `verified_at`.
- **`api_keys`**: `id (key_)`, `temple_id`, `key_prefix`, `key_hash UNIQUE`, `scopes TEXT[]`, `ip_allowlist CIDR[]`, `rate_limit_rpm`, `expires_at`, `revoked_at`, `created_by`.
- **`support_grants`**: `id (sgr_)`, `temple_id`, `approved_by`, `assigned_exec_id`, `reason`, `otp_verified_at`, `finance_locked BOOLEAN NOT NULL DEFAULT TRUE CHECK (finance_locked = TRUE)`, `expires_at`, `revoked_at`.
- **`idempotency_keys`** *(partitioned daily/weekly by `expires_at`)*: `PRIMARY KEY (id, expires_at)`, `tenant_scope`, `actor_id`, `method`, `route_pattern`, `idempotency_key`, `request_hash`, `status ('processing'|'completed')`, `response_status`, `response_body JSONB`, `created_at`, `expires_at`. Unique index per partition on `(tenant_scope, actor_id, method, route_pattern, idempotency_key)`.

### 4.1 Module 1 — Bookings & Sevas *(Q1: B + Theatre Mechanics)*

- **`sevas`**: `id (sv_)`, `code`, `name_en`, `name_ta`, `sannidhi`, `base_price NUMERIC(14,2)`, `currency`, `tax_amount NUMERIC(14,2)`, `hold_minutes INT DEFAULT 10 CHECK (hold_minutes BETWEEN 5 AND 15)`, `online_quota_pct INT NULL CHECK (online_quota_pct BETWEEN 0 AND 100)`, `cutoff_hours INT`, `max_reschedules INT DEFAULT 1`, `reschedule_window_hours INT`, `is_active`.
- **`seva_slots`**: `id (sl_)`, `seva_id`, `slot_date DATE`, `start_at TIMESTAMPTZ`, `end_at TIMESTAMPTZ`, `capacity INT`, `online_capacity INT NULL`, `booked_qty INT DEFAULT 0`, `held_qty INT DEFAULT 0`, `status ('open'|'closed'|'cancelled')`. Check constraint: `booked_qty + held_qty <= capacity`.
- **`bookings`**: `id (bk_)`, `devotee_id`, `channel ('online'|'counter')`, `status ('pending'|'confirmed'|'expired'|'cancelled'|'rescheduled')`, `slot_id`, `qty INT`, `unit_price NUMERIC(14,2)`, `total_amount NUMERIC(14,2)`, `currency`, `hold_expires_at TIMESTAMPTZ NULL`, `reschedule_count INT DEFAULT 0`, `payment_ref`, `receipt_id NULL`, `created_by`.
- **`booking_items`**: `id`, `booking_id`, `family_member_id NULL`, `sankalpam_name`, `gothram`, `nakshatram`, `rasi`.
- **`refund_requests`**: `id (rfr_)`, `booking_id`, `reason`, `requested_amount NUMERIC(14,2)`, `status ('pending'|'approved'|'rejected'|'processed')`, `maker_id`, `checker_id NULL`, `decided_at`, `reversal_receipt_id NULL`. (`CHECK maker_id <> checker_id`).
- **`qr_passes`**: `id (qrp_)`, `booking_id`, `pass_token_hash UNIQUE`, `checkpoint_profile`, `issued_at`, `revoked_at`.

### 4.2 Module 2 — Donations, 80G, Hundi, Mandates & In-Kind *(Q2: C)*

- **`funds`**: `id (fnd_)`, `code`, `name_en`, `name_ta`, `gl_account_id NULL`, `is_restricted`, `is_80g_eligible`, `is_active`.
- **`donations`**: `id (don_)`, `devotee_id`, `fund_id`, `channel ('online'|'counter')`, `payment_mode ('cash'|'upi'|'card'|'cheque'|'netbanking')`, `amount NUMERIC(14,2)`, `currency`, `status ('pending'|'confirmed'|'failed'|'reversed')`, `is_anonymous_public BOOLEAN DEFAULT FALSE`, `is_80g BOOLEAN DEFAULT FALSE`, `donor_pan_enc`, `donor_pan_hash`, `receipt_id NULL`, `shift_id NULL`, `mandate_id NULL`, `reverses_id NULL`.
- **`receipt_sequences`**: `(temple_id, series_code, financial_year) PK`, `last_number BIGINT NOT NULL DEFAULT 0` (locked with `SELECT ... FOR UPDATE` inside issuing txn).
- **`receipts`** *(immutable)*: `id (rcp_)`, `series_code`, `receipt_no`, `financial_year`, `source_type ('booking'|'donation')`, `source_id`, `is_80g`, `total_amount NUMERIC(14,2)`, `currency`, `pdf_storage_key`, `reverses_receipt_id NULL`, `issued_at`, `issued_by`. Unique `(temple_id, series_code, financial_year, receipt_no)`.
- **`receipt_snapshots`** *(immutable)*: `receipt_id PK`, `temple_legal_snapshot JSONB`, `donor_name`, `donor_address_enc`, `donor_pan_enc`, `line_items JSONB`, `captured_at`. Preserves statutory issued receipt data even if `devotees` row is later anonymized.
- **`hundi_counts`**: `id (hnd_)`, `hundi_label`, `seal_number`, `denomination_json JSONB`, `total_amount NUMERIC(14,2)`, `witness_1_id`, `witness_2_id NULL`, `locked_by NULL`, `status ('draft'|'witnessed'|'locked')`, `journal_entry_id NULL`. (`CHECK witness_1_id <> witness_2_id`).
- **`recurring_mandates`**: `id (mnd_)`, `devotee_id`, `fund_id`, `amount NUMERIC(14,2)`, `frequency`, `gateway_provider`, `gateway_mandate_token_enc`, `status ('active'|'paused'|'failed'|'cancelled')`, `next_debit_at`, `retry_count`.
- **`in_kind_donations`**: `id (ikd_)`, `devotee_id`, `category ('gold'|'silver'|'grain'|'produce'|'other')`, `item_desc`, `estimated_value NUMERIC(14,2)`, `weight_grams NUMERIC(14,3) NULL`, `stock_ledger_id NULL`, `vault_movement_id NULL`, `receipt_id NULL`.
- **`tax_export_runs`**: `id`, `export_type ('80g_annual'|'form_10bd')`, `financial_year`, `row_count`, `file_hash`, `generated_by`, `generated_at`.

### 4.3 Module 3 — Counter Shifts & Double-Entry Finance *(Q3: C)*

- **`counters`**: `id (ctr_)`, `name`, `location`, `is_active`.
- **`counter_shifts`**: `id (shf_)`, `counter_id`, `cashier_id`, `opened_at`, `closed_at`, `opening_float NUMERIC(14,2)`, `system_totals JSONB`, `declared_totals JSONB`, `variance_amount NUMERIC(14,2)`, `variance_reason_code`, `status ('open'|'closed_snapshot'|'variance_pending'|'approved'|'reopened')`, `maker_id`, `checker_id NULL`, `reopen_reason`. (`CHECK maker_id <> checker_id`).
- **`safe_drops`**: `id (sdp_)`, `shift_id`, `amount NUMERIC(14,2)`, `handed_over_by`, `received_by`, `handed_over_at`. (`CHECK handed_over_by <> received_by`).
- **`bank_deposit_batches`**: `id`, `deposit_type ('cash_slip'|'upi_utr'|'cheque')`, `reference_no`, `amount NUMERIC(14,2)`, `status ('pending'|'cleared'|'bounced')`, `reconciled_by`, `reconciled_at`.
- **`bank_statement_imports` & `bank_statement_lines`**: import metadata + lines carrying `line_hash UNIQUE` per `(temple_id, bank_account_id, line_hash)` for duplicate-safe CSV imports.
- **`expenses`**: `id (exp_)`, `fund_id`, `vendor_id NULL`, `amount NUMERIC(14,2)`, `bill_attachment_key`, `status ('draft'|'pending_approval'|'approved'|'paid'|'rejected')`, `maker_id`, `checker_id NULL`, `journal_entry_id NULL`.
- **`accounting_periods`**: `id (per_)`, `period_type ('daily'|'monthly')`, `start_date`, `end_date`, `status ('open'|'locked'|'reopened')`, `maker_id`, `checker_id NULL`, `reopen_reason`.
- **`chart_of_accounts`**: `id (coa_)`, `code`, `name`, `account_type ('asset'|'liability'|'equity'|'income'|'expense')`, `parent_id NULL`, `fund_id NULL`, `is_system`, `is_active`. Unique `(temple_id, code)`.
- **`journal_entries`**: `id (jrn_)`, `entry_no`, `entry_date DATE`, `period_id`, `source_type`, `source_id`, `status ('draft'|'posted'|'reversed')`, `reverses_entry_id NULL`, `narration`, `posted_by`, `posted_at`.
- **`journal_lines`**: `id`, `journal_entry_id`, `account_id`, `fund_id NULL`, `debit_amount NUMERIC(14,2) DEFAULT 0`, `credit_amount NUMERIC(14,2) DEFAULT 0`, `currency CHAR(3) DEFAULT 'INR'`, `memo`.
- **`budgets` & `budget_lines`**: fiscal year/festival budget headers + `(budget_id, account_id, fund_id)` planned amounts.
- **`vendors` & `vendor_bills`**: `id (vbl_)`, `vendor_id`, `po_id NULL`, `grn_id NULL`, `bill_no`, `total_amount NUMERIC(14,2)`, `due_date`, `status`, `maker_id`, `checker_id NULL`, `journal_entry_id NULL`.
- **`accounting_exports`**: `id`, `target ('tally'|'zoho_books')`, `date_from`, `date_to`, `template_version`, `file_hash`, `created_by`.

### 4.4 Module 4 — Devotees 360° & CRM *(Q4: C)*

- **`devotees`**: `id (dev_)`, `user_id NULL`, `digital_devotee_no UNIQUE per temple`, `full_name`, `mobile_enc`, `mobile_hash`, `email_enc`, `email_hash`, `address_enc`, `pan_enc`, `pan_hash`, `gothram`, `nakshatram`, `rasi`, `is_walk_in BOOLEAN`, `merged_into_id NULL`, `anonymized_at TIMESTAMPTZ NULL`.
- **`family_members`**: `id (fam_)`, `devotee_id`, `name`, `relation`, `gothram`, `nakshatram`, `rasi`, `birth_date NULL`, `anniversary_date NULL`.
- **`important_dates`**: `id`, `devotee_id`, `family_member_id NULL`, `label`, `calendar_type ('gregorian'|'thithi'|'star')`, `event_date DATE NULL`, `star_code NULL`, `remind_opt_in BOOLEAN`.
- **`quick_book_templates`**: `id`, `devotee_id`, `seva_id`, `label`, `family_member_ids TEXT[]` (live seva price always fetched at checkout).
- **`devotee_consents`**: `(temple_id, devotee_id, channel) PK` (`sms`/`whatsapp`/`email`/`push`), `opted_in BOOLEAN`, `updated_at`, `source`.
- **`walk_in_claims`**: `id`, `devotee_id`, `claim_code_hash`, `expires_at`, `claimed_by_user_id NULL`, `claimed_at NULL`.
- **`devotee_merge_log`** *(immutable)*: `id`, `source_devotee_id`, `target_devotee_id`, `merged_by`, `reason`, `relinked_counts JSONB`, `merged_at`.
- **`deletion_requests`**: `id`, `devotee_id`, `requested_by`, `status ('pending'|'approved'|'completed'|'rejected')`, `reviewed_by`, `completed_at`.
- **`devotee_segments` & `devotee_segment_members`**: dynamic tier/segment definitions (`Regular`, `Patron`, `Annadhanam Sponsor`, `Festival VIP`) updated asynchronously.
- **`custom_field_definitions`**: `id (cfd_)`, `field_key`, `label_en`, `label_ta`, `data_type ('text'|'number'|'date'|'select'|'boolean')`, `options_json JSONB`, **`is_pii BOOLEAN NOT NULL DEFAULT FALSE`**, `is_required`.
- **`custom_field_values`**: `(temple_id, devotee_id, field_def_id) PK`, `value_json JSONB NULL`, `value_enc TEXT NULL` (populated when `is_pii = true`), `value_hash TEXT NULL`.

### 4.5 Module 5 — Priest Management *(Q5: C)*

- **`priests`**: `id (prs_)`, `user_id`, `primary_sannidhi`, `agama`, `languages TEXT[]`, `is_active`.
- **`priest_skills`**: `(priest_id, skill_tag) PK` (`homam`, `kalyanotsavam`, etc.).
- **`priest_roster_duties`**: `id (dty_)`, `duty_date DATE`, `start_at`, `end_at`, `booking_id NULL`, `seva_id NULL`, `original_priest_id`, `assigned_priest_id`, `override_reason NULL`, `overridden_by NULL`, `status ('scheduled'|'completed'|'substituted'|'cancelled')`, `completed_at`.
- **`priest_leaves`**: `id (plv_)`, `priest_id`, `from_at`, `to_at`, `reason`, `status ('pending'|'approved'|'rejected')`, `decided_by`.
- **`rotation_templates`**: `id`, `name`, `shift_pattern JSONB`, `max_duties_per_day INT`.
- **`priest_attendance`**: `id`, `priest_id`, `duty_id NULL`, `check_in_at`, `check_out_at`, `source`.
- **`dakshinai_rules`**: `id`, `seva_id NULL`, `priest_id NULL`, `payout_mode ('fixed_honorarium'|'flat_per_seva'|'pct_per_seva')`, `value NUMERIC(14,4)`, `enabled BOOLEAN DEFAULT FALSE`.
- **`dakshinai_payouts`**: `id (dak_)`, `priest_id`, `duty_id NULL`, `period_label`, `amount NUMERIC(14,2)`, `status ('accrued'|'pending_approval'|'approved'|'paid'|'reversed')`, `maker_id`, `checker_id NULL`, `expense_id NULL`, `reverses_id NULL`.
- **`samagri_templates` & `samagri_requests`**: `id (sam_)`, `seva_id`, `duty_id`, `items_json JSONB`, `status ('requested'|'fulfilled'|'short')`, `fulfilled_by`.

### 4.6 Module 6 — Inventory, Vault, Kitchen, Festivals, Gate QR & Volunteers *(Q6: C)*

- **`stores`**: `id (str_)`, `name`, `store_type ('main'|'kitchen'|'prasadam'|'branch')`, `is_active`.
- **`inventory_items`**: `id (itm_)`, `sku`, `name_en`, `name_ta`, `uom ('kg'|'g'|'l'|'ml'|'unit')`, `reorder_level NUMERIC(14,3)`, `track_expiry BOOLEAN`, `avg_unit_cost NUMERIC(14,4)`.
- **`inventory_batches`**: `id (bat_)`, `store_id`, `item_id`, `lot_no`, `expiry_date DATE NULL`, `qty_on_hand NUMERIC(14,3) CHECK (qty_on_hand >= 0)`, `unit_cost NUMERIC(14,4)`, `is_expired BOOLEAN GENERATED ALWAYS AS (FALSE) STORED` *(or maintained via daily cron updating boolean flag for partial index)*.
- **`stock_ledger`** *(immutable)*: `id (stk_)`, `store_id`, `item_id`, `batch_id NULL`, `txn_type ('in'|'out'|'transfer_in'|'transfer_out'|'bom_consume'|'bom_produce'|'wastage'|'adjustment')`, `qty_delta NUMERIC(14,3)`, `unit_cost NUMERIC(14,4)`, `ref_type`, `ref_id`, `created_by`, `created_at`.
- **`stock_transfers` & `stock_adjustments`**: inter-store transfers + adjustments (`reason_code`, `maker_id`, `checker_id NULL`).
- **`purchase_orders` (`po_`) & `grns` (`grn_`)**: linked directly to `vendor_bills`.
- **`vault_items` & `vault_movements` (`vlt_`)**: precious-item register; `custodian_id`, `witness_id` (`CHECK custodian_id <> witness_id`), `weight_grams NUMERIC(14,3)`, `photo_storage_key`.
- **`recipes` (`bom_`) & `recipe_lines` & `production_runs` (`run_`)**: batch output quantity, BOM line deductions, total cost `NUMERIC(14,2)`, `journal_entry_id NULL`.
- **`festivals` (`fst_`) & `annadhanam_slots` (`ann_`)**: `service_date DATE`, `meal_type`, `sponsor_donation_id NULL`, `planned_meals INT`, `served_meals INT`.
- **`gate_checkpoints`**: `id`, `festival_id NULL`, `name`, `sequence_order INT` (`Entry` → `Darshan` → `Prasadam`).
- **`gate_scans`** *(partitioned monthly by `scanned_at`)*: `PRIMARY KEY (id, scanned_at)`, `qr_pass_id`, `checkpoint_id`, `device_id`, `scanned_by`, `mode ('online'|'offline_sync')`, `client_event_id`, `scanned_at`. Unique `(temple_id, qr_pass_id, checkpoint_id, client_event_id)` per partition.
- **`gate_scan_conflicts`**: `id`, `qr_pass_id`, `checkpoint_id`, `first_scan_id`, `duplicate_scan_id`, `resolved_by NULL`, `resolution_note`.
- **`volunteers` (`vol_`), `volunteer_shifts`, `volunteer_checkins`, `volunteer_certificates`**: non-financial task assignments, approved hours total, certificate hash/PDF key.

### 4.7 Module 7 — Communications, Inbox & Wallet *(Q7: C)*

- **`comms_templates`**: `id (tpl_)`, `channel ('sms'|'whatsapp'|'email'|'push')`, `key`, `lang ('en'|'ta')`, `dlt_template_id NULL`, `dlt_approved BOOLEAN DEFAULT FALSE`, `body`, `variables TEXT[]`.
- **`comms_campaigns`**: `id (cmp_)`, `segment_id NULL`, `template_id`, `status`, `scheduled_at`, `sent_count`, `delivered_count`, `failed_count`.
- **`comms_events`** *(partitioned monthly by `created_at`)*: `PRIMARY KEY (id, created_at)`, `devotee_id`, `channel`, `direction ('outbound'|'inbound')`, `provider`, `provider_event_id`, `status`, `metadata JSONB`, `created_at`. Drives `Q4-C` Unified Communication Timeline.
- **`comms_journeys` (`flw_`) & `comms_journey_runs`**: drip/mandate-retry triggers & state machines.
- **`support_tickets` (`tkt_`) & `support_ticket_messages` (`msg_`)**: `devotee_id NULL`, `channel`, `assigned_to NULL`, `status ('open'|'pending'|'resolved'|'closed')`, `sla_due_at`, `first_response_at`, `last_message_at`.
- **`message_wallets` & `message_wallet_txns`** *(immutable ledger)*: `credits_balance BIGINT CHECK (credits_balance >= 0)`, `priority_reserve BIGINT`, `soft_cap`, `delta BIGINT`, `txn_type ('topup'|'reserve'|'send'|'refund')`, locked via `SELECT ... FOR UPDATE`.
- **`notifications` (`ntf_`) & `push_devices`**: in-app bell feed + FCM device tokens.

### 4.8 Module 8 — Public Website, CMS & Live Darshan *(Q8: C)*

- **`cms_sites`**: `temple_id PK`, `theme_preset ('karthigai-deepam'|'sacred-ivory')`, `default_lang ('en'|'ta')`, `branding_json JSONB`, `live_stream_embed_url`.
- **`cms_pages` (`pg_`) & `cms_page_versions`**: `slug`, `status`, `published_version_id NULL`, `version_no`, `blocks_en_json JSONB`, `blocks_ta_json JSONB`, `seo_meta JSONB`, `published_at`.
- **`cms_banners`**: scheduled festival banners (`starts_at`, `ends_at`, `priority`).
- **`temple_domains` (`dom_`)**: `hostname UNIQUE`, `domain_type ('subdomain'|'custom')`, `verification_status`, `tls_status`.
- **`darshan_status`**: `temple_id PK`, `status_label ('low'|'moderate'|'heavy'|'closed')`, `wait_minutes INT`, `updated_by`, `updated_at` (synced with Overview chip & SSE board).

### 4.9 Module 9 — SaaS Plans, Billing & Metering *(Q9: C)*

- **`saas_plans` (`pln_`), `saas_plan_features`, `saas_addons`**: plan definitions (`Small`/`Medium`/`Large`), quotas, GST-inclusive/exclusive pricing, modular add-ons.
- **`org_billing_accounts`**: parent trust-group consolidated billing contact, GSTIN, billing address.
- **`temple_subscriptions` (`sub_`) & `subscription_addons`**: `plan_id`, `status ('trial'|'active'|'grace'|'soft_restricted'|'suspended')`, `current_period_start`, `current_period_end`, `grace_ends_at`.
- **`saas_invoices` (`inv_`)**: strictly isolated from tenant `receipts` / `80G` tables; `invoice_no`, `subtotal`, `gst_amount`, `total_amount NUMERIC(14,2)`, `status`.
- **`usage_meters`**: `(temple_id, meter_key, period_month) PK`, `current_value BIGINT`, `limit_value BIGINT`, `alert_sent_at`.

### 4.10 Module 10 — Security, Audit & Backups *(Q10: C)*

- **`audit_logs`** *(partitioned monthly by `created_at`, immutable)*: `PRIMARY KEY (id, created_at)`, `organization_id`, `temple_id NULL`, `actor_id`, `actor_role`, `auth_type`, `support_grant_id NULL`, `action`, `resource`, `resource_id`, `before_diff JSONB`, `after_diff JSONB`, `reason`, `request_id`, `ip_addr`, `user_agent`, `created_at`.
- **`security_anomalies`**: login spikes, bulk CSV export spikes, repeated cross-tenant `404` probes, `acknowledged_by`.
- **`backup_restore_drills` (`drl_`)**: `backup_id`, `backup_type ('physical'|'wal_pitr'|'logical')`, `checksum_sha256`, `rpo_minutes INT`, `restore_status ('passed'|'failed')`, `verified_by`, `verified_at`.
- **`retention_policies`**: `temple_id`, `entity_key`, `retain_days INT`, `archive_before_drop BOOLEAN`.

### 4.11 Module 11 — Reports, Schedules & Daily Rollups *(Q11: C)*

- **`custom_reports`, `report_schedules`, `report_runs`**: saved permitted-field definitions, cron schedules storing `recipient_user_ids` (verified against RBAC at runtime before dispatch), export audit log.
- **`daily_temple_metrics`**: `(temple_id, metric_date) PK`, `bookings_count`, `bookings_amount NUMERIC(14,2)`, `donations_amount NUMERIC(14,2)`, `hundi_amount NUMERIC(14,2)`, `expenses_amount NUMERIC(14,2)`, `open_queries_count`, `overdue_gt_4h_count`.
- **`daily_fund_balances`**: `(temple_id, metric_date, fund_id) PK`, `inflow NUMERIC(14,2)`, `outflow NUMERIC(14,2)`, `closing_balance NUMERIC(14,2)`.
- **`daily_slot_stats`**: `(temple_id, metric_date, seva_id) PK`, `capacity`, `booked`, `cancelled`, `utilization_pct`.
- **`daily_gate_throughput`**: `(temple_id, metric_date, checkpoint_id, hour_bucket) PK`, `scan_count`, `conflict_count`.

### 4.12 Module 12 — Integrations, Webhooks, Imports & Automations *(Q12: C)*

- **`webhook_endpoints` (`whk_`)**: `temple_id`, `url`, `secret_enc`, `events TEXT[]`, `is_active`.
- **`webhook_deliveries` (`dlv_`)** *(partitioned monthly by `created_at`)*: `PRIMARY KEY (id, created_at)`, `endpoint_id`, `event_id`, `event_type`, `payload JSONB`, `attempt_count INT`, `status ('pending'|'delivered'|'retrying'|'dlq')`, `next_retry_at`, `last_http_status`, `created_at`.
- **`inbound_webhook_events`**: `(provider, provider_event_id) PK`, `signature_verified BOOLEAN`, `payload_raw BYTEA/TEXT`, `status ('queued'|'processed'|'failed')`, `received_at`.
- **`import_jobs` (`imp_`) & `import_job_rows`**: bulk CSV onboarding dry-run validation & commit tracking.
- **`automation_rules` (`aut_`) & `automation_runs`**: trigger/condition/action definitions; explicitly restricted from calling guarded approval/financial-override actions (`M≠C`, period lock, consent, credit caps).

---

## 5. Reference DDL & Concurrency SQL Patterns

### 5.1 Fail-Closed Tenant RLS Template

```sql
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings FORCE ROW LEVEL SECURITY;

CREATE POLICY bookings_tenant_isolation ON bookings
  FOR ALL
  TO app_runtime
  USING (
    (current_setting('app.role_scope', true) = 'tenant'
      AND temple_id = current_setting('app.current_temple_id', true))
    OR (current_setting('app.role_scope', true) = 'devotee'
      AND devotee_id IN (
        SELECT id FROM devotees WHERE user_id = current_setting('app.current_user_id', true)
      ))
    OR (current_setting('app.role_scope', true) = 'org'
      AND organization_id = current_setting('app.current_org_id', true))
    OR current_setting('app.role_scope', true) = 'platform'
  )
  WITH CHECK (
    (current_setting('app.role_scope', true) = 'tenant'
      AND temple_id = current_setting('app.current_temple_id', true))
    OR (current_setting('app.role_scope', true) = 'devotee'
      AND temple_id = current_setting('app.current_temple_id', true))
  );
```

*(Apply tighter per-action `SELECT`/`INSERT`/`UPDATE` policies on financial tables to enforce `app.support_grant_mode IS DISTINCT FROM 'true'` and exclude `platform` roles from tenant trust GL tables.)*

### 5.2 Immutability & Deferred Double-Entry Balance Triggers

```sql
CREATE OR REPLACE FUNCTION fn_prevent_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable; use reversal/reissue instead.', TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_receipts_immutable
  BEFORE UPDATE OR DELETE ON receipts
  FOR EACH ROW EXECUTE FUNCTION fn_prevent_immutable_mutation();

CREATE OR REPLACE FUNCTION fn_check_journal_balance()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_entry_id TEXT := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  v_status   TEXT;
  v_lines    INT;
  v_debits   NUMERIC(14,2);
  v_credits  NUMERIC(14,2);
BEGIN
  SELECT status INTO v_status FROM journal_entries WHERE id = v_entry_id;
  IF v_status = 'posted' THEN
    SELECT COUNT(*), COALESCE(SUM(debit_amount), 0), COALESCE(SUM(credit_amount), 0)
      INTO v_lines, v_debits, v_credits
      FROM journal_lines
     WHERE journal_entry_id = v_entry_id;

    IF v_lines < 2 OR v_debits <= 0 OR v_debits <> v_credits THEN
      RAISE EXCEPTION 'UNBALANCED_JOURNAL: entry %, lines %, debits %, credits %',
        v_entry_id, v_lines, v_debits, v_credits
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_journal_balance_deferred
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION fn_check_journal_balance();
```

*(Add an `AFTER UPDATE OF status ON journal_entries` trigger calling the same balance check when status transitions from `draft` to `posted`.)*

### 5.3 Partitioned Table Template (`audit_logs` & `idempotency_keys`)

```sql
CREATE TABLE audit_logs (
  id               TEXT COLLATE "C" NOT NULL,
  organization_id  TEXT COLLATE "C",
  temple_id        TEXT COLLATE "C",
  actor_id         TEXT COLLATE "C" NOT NULL,
  actor_role       TEXT NOT NULL,
  auth_type        TEXT NOT NULL,
  support_grant_id TEXT COLLATE "C",
  action           TEXT NOT NULL,
  resource         TEXT NOT NULL,
  resource_id      TEXT COLLATE "C",
  before_diff      JSONB,
  after_diff       JSONB,
  reason           TEXT,
  request_id       TEXT,
  ip_addr          INET,
  user_agent       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);
```

### 5.4 Seva Slot 10-Min Hold (`SELECT ... FOR UPDATE`)

```sql
-- Inside a READ COMMITTED transaction after SET LOCAL context:
-- 1. Lock the slot row
SELECT id, capacity, online_capacity, booked_qty, held_qty
  FROM seva_slots
 WHERE id = $1 AND status = 'open'
   FOR UPDATE;

-- 2. Lazily release expired holds for this slot (paired with background reaper)
WITH expired AS (
  UPDATE bookings
     SET status = 'expired', updated_at = NOW(), version = version + 1
   WHERE slot_id = $1 AND status = 'pending' AND hold_expires_at < NOW()
   RETURNING qty
)
UPDATE seva_slots
   SET held_qty = held_qty - COALESCE((SELECT SUM(qty) FROM expired), 0)
 WHERE id = $1;

-- 3. Verify capacity (plus online_quota_pct pool if channel = 'online') and reserve
UPDATE seva_slots
   SET held_qty = held_qty + $2, version = version + 1
 WHERE id = $1 AND booked_qty + held_qty + $2 <= capacity;
```

### 5.5 Atomic Sequential Receipt Numbering

```sql
INSERT INTO receipt_sequences (temple_id, series_code, financial_year, last_number)
VALUES ($1, $2, $3, 1)
ON CONFLICT (temple_id, series_code, financial_year)
DO UPDATE SET last_number = receipt_sequences.last_number + 1
RETURNING last_number;
```

*(Executed strictly inside the confirmed-payment transaction alongside `receipts` insert so failed checkouts roll back cleanly without wasting serial numbers.)*

---

## 6. Indexing, Partition Lifecycle & Rollup Jobs

### 6.1 Keyset Cursor & Partial Index Standards (`API.md` Q4-C)

- **Standard Cursor Index Pattern:** `CREATE INDEX idx_<table>_cursor ON <table> (temple_id, created_at DESC, id DESC);` (`id` uses `COLLATE "C"` so opaque base64url tuples stay deterministic).
- **Targeted Partial Indexes:**
  - `bookings (slot_id, hold_expires_at) WHERE status = 'pending' AND hold_expires_at IS NOT NULL` (hold expiry reaper)
  - `support_tickets (temple_id, sla_due_at) WHERE status IN ('open', 'pending')` (Overview `>4h overdue` badge)
  - `inventory_batches (temple_id, item_id, expiry_date ASC) WHERE qty_on_hand > 0` (FEFO deduction)
  - `webhook_deliveries (next_retry_at) WHERE status IN ('pending', 'retrying')` (delivery worker)
  - `webhook_deliveries (temple_id, created_at DESC) WHERE status = 'dlq'` (DLQ inspection)
- **Blind-Index Lookups:** `CREATE INDEX idx_devotees_mobile_hash ON devotees (temple_id, mobile_hash) WHERE merged_into_id IS NULL AND anonymized_at IS NULL;` (same pattern for `email_hash` and `pan_hash`).

### 6.2 Partition Lifecycle & Rollup Reconciliation

- **Pre-Creation:** Scheduled worker ensures next 3 monthly partitions (and next 14 daily / 4 weekly partitions for `idempotency_keys`) exist ahead of time; alerts if fewer than 2 future partitions remain.
- **`idempotency_keys` TTL:** `ALTER TABLE idempotency_keys DETACH PARTITION ... CONCURRENTLY;` followed by `DROP TABLE` once partition `expires_at` passes ~72h.
- **Compliance Log Retirement:** Before detaching old `audit_logs` partitions, export compressed encrypted archives + SHA-256 checksum to immutable object storage per `retention_policies`.
- **Idempotent Rollups:** Background job upserts `daily_temple_metrics`, `daily_fund_balances`, `daily_slot_stats`, and `daily_gate_throughput` using composite PKs so retries stay deterministic. Schedule a daily consistency check comparing `daily_fund_balances` against posted `journal_lines`.

---

## 7. Encryption, Blind Indexes, Anonymization & Backups

### 7.1 Field-Level Envelope Encryption & Hashing

- **Encrypted Columns (`*_enc`):** `devotees.mobile_enc`, `email_enc`, `address_enc`, `pan_enc`; `donations.donor_pan_enc`; `receipt_snapshots.donor_address_enc` / `donor_pan_enc`; `recurring_mandates.gateway_mandate_token_enc`; `mfa_credentials.totp_secret_enc`; `webhook_endpoints.secret_enc`; `custom_field_values.value_enc` (when `is_pii = true`).
- **Envelope Format:** `v1:<dek_id>:<base64(nonce + ciphertext + auth_tag)>` using `AES-256-GCM`; master KEK resides in KMS / Vault (never stored in DB or Git).
- **Blind Indexes (`*_hash`):** `HMAC-SHA256(pepper, normalize(value))` using a separate pepper secret (normalized: lowercase trimmed email, E.164 mobile, uppercase PAN).
- **Credentials & Tokens:** Passwords hashed via `Argon2id`; refresh tokens, API keys (`tp_live_...`), OTPs, and walk-in claim codes stored strictly as high-entropy cryptographic hashes (only short prefix kept readable in UI).

### 7.2 Safe PII Anonymization Workflow (`Q4-C`)

1. Verify statutory retention checks (no pending dispute/hold/unclosed shift).
2. Scrub `devotees` live PII (`full_name = 'Anonymized Devotee'`, null `*_enc`, null `*_hash`, scrub `custom_field_values` where `is_pii = true`), set `anonymized_at = NOW()`.
3. Leave `donations`, `bookings`, `journal_lines`, `receipts`, and `receipt_snapshots` untouched so double-entry GL and issued 80G records remain auditable.
4. Append immutable `audit_logs` record capturing `request_id` and approver ID.

### 7.3 Automated Backups & Restore Drills (`Q10-C`)

- Daily encrypted physical base backups + continuous WAL archiving (configurable RPO target ~5–15 min) stored in separate-account immutable object storage.
- Periodic restore drill spins up an isolated database from backup/WAL, verifies row counts, `SUM(debits) == SUM(credits)` on posted journals, and RLS enforcement, then records results in `backup_restore_drills`.

---

## 8. Migrations, Idempotent Seeds & CI Gate Checklist

### 8.1 Expand-and-Contract Migration Rules

- Run migrations solely under `app_migrator` inside CI/CD (never auto-run destructive migrations on app startup).
- Split breaking schema edits into multiple deploys: **Expand** (add nullable column / new table) → **Dual-write & backfill** → **Switch reads** → **Contract** (remove old column).
- Build large indexes with `CREATE INDEX CONCURRENTLY` outside multi-statement transaction blocks; set conservative `lock_timeout` (e.g., `2s`) and `statement_timeout`.

### 8.2 Deterministic Idempotent Seed Checklist

- System roles & permissions matrix (including **`accountant`** hybrid cut: no `settings:write` / `rbac:write`, keeps `devotees:read` + `devotees:export`).
- `module_catalog` seeding **`'website_mobile'` (`'Website & Mobile'`)** explicitly.
- Default `saas_plans` & `saas_plan_features` mapping `Small` / `Medium` / `Large` progressive disclosure flags.
- Starter Indian Charitable Trust Chart of Accounts template (Assets, Liabilities, Restricted Funds, Seva/Donation/Hundi Income, Operational/Dakshinai Expenses) — opt-in per tenant onboarding, reviewed with trust CA.
- Standard shift variance reason codes (`round_off`, `change_shortage`, `pending_upi_settlement`, `miscount`, `other`).

### 8.3 Mandatory CI Verification Tests (`PRODUCTION.md` Gate)

- Querying every tenant table without `SET LOCAL app.current_temple_id` returns **0 rows** (fail-closed RLS).
- Cross-tenant RLS probe confirms Tenant A session returns **0 rows** for Tenant B IDs.
- Every newly created partition inherits RLS policies and immutability triggers cleanly.
- Inserting/posting an unbalanced `journal_entry` fails on commit (`UNBALANCED_JOURNAL`).
- `UPDATE` / `DELETE` on `receipts`, `stock_ledger`, `devotee_merge_log`, `audit_logs`, and posted `journal_lines` fails with trigger exception.
- Self-approval insert (`maker_id = checker_id`) and single-person vault/hundi checks fail DB `CHECK` constraints.
- Parallel booking hold simulation on `capacity = 1` confirms `booked_qty + held_qty <= 1`.
- Fresh seed run succeeds twice idempotently with `'website_mobile'` (`'Website & Mobile'`) present.
