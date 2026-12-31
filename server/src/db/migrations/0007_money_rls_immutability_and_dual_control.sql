-- Migration 0007: Money widening NUMERIC(14,2)/(14,4), FORCE RLS policies,
-- immutability triggers, and dual-control CHECK constraints.
--
-- ============================================================================
-- WAVE 1 CUTOVER NOTE:
--   Legacy routes currently connect as `neondb_owner` (rolbypassrls = true).
--   Full runtime RLS enforcement activates once routes wrap queries in
--   `withTenantContext()` and `DATABASE_URL` switches to `app_runtime`
--   (NOSUPERUSER, NOBYPASSRLS).
--
-- PREFIXED ULID TEXT COLLATE "C" TRANSITION PLAN (Wave 2+):
--   1. Expand: add nullable `public_id TEXT COLLATE "C" UNIQUE` (org_, tmp_, usr_, bk_, ...).
--   2. Dual-write & backfill ULIDs alongside integer PKs.
--   3. Switch `/api/v1/*` inputs/outputs to resolve ULIDs.
--   4. Contract: swap FKs/PKs only in an isolated maintenance window after legacy callers retire.
-- ============================================================================

-- 1. Widen monetary totals/amounts/balances to NUMERIC(14,2)
ALTER TABLE bookings
  ALTER COLUMN amount TYPE NUMERIC(14,2),
  ALTER COLUMN discount_amount TYPE NUMERIC(14,2),
  ALTER COLUMN refund_amount TYPE NUMERIC(14,2);

ALTER TABLE counter_day_closes
  ALTER COLUMN counted_cash TYPE NUMERIC(14,2),
  ALTER COLUMN expected_card TYPE NUMERIC(14,2),
  ALTER COLUMN expected_cash TYPE NUMERIC(14,2),
  ALTER COLUMN expected_upi TYPE NUMERIC(14,2),
  ALTER COLUMN opening_float TYPE NUMERIC(14,2),
  ALTER COLUMN variance TYPE NUMERIC(14,2);

ALTER TABLE coupons
  ALTER COLUMN discount_value TYPE NUMERIC(14,2);

ALTER TABLE donations
  ALTER COLUMN amount TYPE NUMERIC(14,2);

ALTER TABLE festivals
  ALTER COLUMN budget TYPE NUMERIC(14,2);

ALTER TABLE gateway_settlements
  ALTER COLUMN amount TYPE NUMERIC(14,2);

ALTER TABLE ledger_entries
  ALTER COLUMN amount TYPE NUMERIC(14,2);

ALTER TABLE platform_invoices
  ALTER COLUMN amount TYPE NUMERIC(14,2),
  ALTER COLUMN discount_amount TYPE NUMERIC(14,2),
  ALTER COLUMN gst_amount TYPE NUMERIC(14,2),
  ALTER COLUMN refund_amount TYPE NUMERIC(14,2),
  ALTER COLUMN subtotal TYPE NUMERIC(14,2);

ALTER TABLE poojas_services
  ALTER COLUMN price TYPE NUMERIC(14,2);

ALTER TABLE recurring_donations
  ALTER COLUMN amount TYPE NUMERIC(14,2);

ALTER TABLE subscription_plans
  ALTER COLUMN price_monthly TYPE NUMERIC(14,2),
  ALTER COLUMN price_yearly TYPE NUMERIC(14,2),
  ALTER COLUMN setup_fee TYPE NUMERIC(14,2);

ALTER TABLE temple_bank_accounts
  ALTER COLUMN opening_balance TYPE NUMERIC(14,2);

ALTER TABLE temple_subscriptions
  ALTER COLUMN amount TYPE NUMERIC(14,2),
  ALTER COLUMN discount_amount TYPE NUMERIC(14,2),
  ALTER COLUMN setup_fee TYPE NUMERIC(14,2);

-- Widen inventory quantities/thresholds to NUMERIC(14,4) for fractional unit tracking
ALTER TABLE inventory_items
  ALTER COLUMN quantity TYPE NUMERIC(14,4),
  ALTER COLUMN min_threshold TYPE NUMERIC(14,4);

ALTER TABLE inventory_movements
  ALTER COLUMN quantity TYPE NUMERIC(14,4);

-- 2. Reusable immutability trigger (append-only tables only)
-- Note: `ledger_entries` is NOT attached yet because legacy routes UPDATE `status = 'reversed'`.
-- Wave 2 splits immutable posting into `journal_lines` (see templates/double_entry_trigger.sql).
CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only/immutable (% forbidden)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

DROP TRIGGER IF EXISTS trg_inventory_movements_immutable ON inventory_movements;
CREATE TRIGGER trg_inventory_movements_immutable
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

-- 3. Dual-control CHECK constraints on existing actor pairs
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'ledger_entries'::regclass AND conname = 'chk_ledger_maker_checker'
  ) THEN
    ALTER TABLE ledger_entries
      ADD CONSTRAINT chk_ledger_maker_checker CHECK (
        approved_by_email IS NULL
        OR created_by_email IS NULL
        OR LOWER(approved_by_email) <> LOWER(created_by_email)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'support_grants'::regclass AND conname = 'chk_support_grants_distinct_actors'
  ) THEN
    ALTER TABLE support_grants
      ADD CONSTRAINT chk_support_grants_distinct_actors CHECK (
        approved_by <> assigned_exec_id
      );
  END IF;
END $$;

-- 4. Fail-closed ENABLE + FORCE ROW LEVEL SECURITY policies
-- Uses NULLIF(current_setting(..., true), '') so unset context yields NULL -> 0 rows / write denied.

-- temples (scoped by id or organization_id)
ALTER TABLE temples ENABLE ROW LEVEL SECURITY;
ALTER TABLE temples FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_temples_rls ON temples;
CREATE POLICY p_temples_rls ON temples
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR (
      current_setting('app.role_scope', true) = 'org'
      AND organization_id::text = NULLIF(current_setting('app.current_org_id', true), '')
    )
    OR (
      current_setting('app.role_scope', true) IN ('tenant', 'devotee', 'public')
      AND id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  )
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- role_permissions (read system defaults + own org defaults + own temple overrides; write own temple only)
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_role_permissions_select ON role_permissions;
CREATE POLICY p_role_permissions_select ON role_permissions
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR (organization_id IS NULL AND temple_id IS NULL)
    OR (
      temple_id IS NULL
      AND organization_id::text = NULLIF(current_setting('app.current_org_id', true), '')
    )
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
DROP POLICY IF EXISTS p_role_permissions_write ON role_permissions;
CREATE POLICY p_role_permissions_write ON role_permissions
  FOR ALL
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- Non-financial tenant tables (temple_id isolation)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'support_grants',
    'bookings',
    'festivals',
    'inventory_items',
    'inventory_movements',
    'poojas_services',
    'audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'p_' || tbl || '_tenant_rls', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I
         USING (
           current_setting(''app.role_scope'', true) = ''platform''
           OR temple_id::text = NULLIF(current_setting(''app.current_temple_id'', true), '''')
         )
         WITH CHECK (
           current_setting(''app.role_scope'', true) IN (''tenant'', ''devotee'')
           AND temple_id::text = NULLIF(current_setting(''app.current_temple_id'', true), '''')
         )',
      'p_' || tbl || '_tenant_rls',
      tbl
    );
  END LOOP;
END $$;

-- Financial tenant tables (temple_id isolation + DB-side Support Grant Finance Lock on writes)
DO $$
DECLARE
  ftbl TEXT;
BEGIN
  FOREACH ftbl IN ARRAY ARRAY[
    'donations',
    'ledger_entries',
    'counter_day_closes',
    'recurring_donations',
    'temple_bank_accounts',
    'gateway_settlements'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', ftbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', ftbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'p_' || ftbl || '_select_rls', ftbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I
         FOR SELECT
         USING (
           temple_id::text = NULLIF(current_setting(''app.current_temple_id'', true), '''')
         )',
      'p_' || ftbl || '_select_rls',
      ftbl
    );
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'p_' || ftbl || '_insert_rls', ftbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I
         FOR INSERT
         WITH CHECK (
           current_setting(''app.role_scope'', true) = ''tenant''
           AND temple_id::text = NULLIF(current_setting(''app.current_temple_id'', true), '''')
           AND COALESCE(current_setting(''app.support_grant_mode'', true), ''false'') <> ''true''
         )',
      'p_' || ftbl || '_insert_rls',
      ftbl
    );
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'p_' || ftbl || '_update_rls', ftbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I
         FOR UPDATE
         USING (
           current_setting(''app.role_scope'', true) = ''tenant''
           AND temple_id::text = NULLIF(current_setting(''app.current_temple_id'', true), '''')
           AND COALESCE(current_setting(''app.support_grant_mode'', true), ''false'') <> ''true''
         )
         WITH CHECK (
           current_setting(''app.role_scope'', true) = ''tenant''
           AND temple_id::text = NULLIF(current_setting(''app.current_temple_id'', true), '''')
           AND COALESCE(current_setting(''app.support_grant_mode'', true), ''false'') <> ''true''
         )',
      'p_' || ftbl || '_update_rls',
      ftbl
    );
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'p_' || ftbl || '_delete_rls', ftbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I
         FOR DELETE
         USING (
           current_setting(''app.role_scope'', true) = ''tenant''
           AND temple_id::text = NULLIF(current_setting(''app.current_temple_id'', true), '''')
           AND COALESCE(current_setting(''app.support_grant_mode'', true), ''false'') <> ''true''
         )',
      'p_' || ftbl || '_delete_rls',
      ftbl
    );
  END LOOP;
END $$;
