-- =============================================================================
-- Migration 0012: Consolidated RLS Policy Fixes & Public Registration Helper
-- =============================================================================
-- Idempotent expand-and-tighten migration resolving all FORCE RLS gaps found
-- across Slices 8c-1 through 8c-5b without weakening tenant isolation,
-- immutability triggers, or support_grant_mode financial write locks.
--
-- IMPORTANT: SECURITY DEFINER functions below MUST remain owned by a role with
-- BYPASSRLS (e.g., neondb_owner) because FORCE ROW LEVEL SECURITY applies even
-- to table owners lacking BYPASSRLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. `temples`: split ALL policy so platform can INSERT/UPDATE/DELETE temples,
--    tenants can only UPDATE their own temple, and devotees are read-only.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS p_temples_rls ON public.temples;
DROP POLICY IF EXISTS p_temples_select_rls ON public.temples;
DROP POLICY IF EXISTS p_temples_insert_rls ON public.temples;
DROP POLICY IF EXISTS p_temples_update_rls ON public.temples;
DROP POLICY IF EXISTS p_temples_delete_rls ON public.temples;

CREATE POLICY p_temples_select_rls ON public.temples
  FOR SELECT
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
  );

CREATE POLICY p_temples_insert_rls ON public.temples
  FOR INSERT
  WITH CHECK (
    current_setting('app.role_scope', true) = 'platform'
  );

CREATE POLICY p_temples_update_rls ON public.temples
  FOR UPDATE
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR (
      current_setting('app.role_scope', true) = 'tenant'
      AND id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  )
  WITH CHECK (
    current_setting('app.role_scope', true) = 'platform'
    OR (
      current_setting('app.role_scope', true) = 'tenant'
      AND id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_temples_delete_rls ON public.temples
  FOR DELETE
  USING (
    current_setting('app.role_scope', true) = 'platform'
  );

-- -----------------------------------------------------------------------------
-- 2. Platform READ-ONLY SELECT access on the 6 finance tables.
--    ALL INSERT/UPDATE/DELETE policies remain strictly tenant-only +
--    support_grant_mode <> 'true' (zero platform writes/deletes!).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS p_donations_select_rls ON public.donations;
CREATE POLICY p_donations_select_rls ON public.donations
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_ledger_entries_select_rls ON public.ledger_entries;
CREATE POLICY p_ledger_entries_select_rls ON public.ledger_entries
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_counter_day_closes_select_rls ON public.counter_day_closes;
CREATE POLICY p_counter_day_closes_select_rls ON public.counter_day_closes
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_gateway_settlements_select_rls ON public.gateway_settlements;
CREATE POLICY p_gateway_settlements_select_rls ON public.gateway_settlements
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_recurring_donations_select_rls ON public.recurring_donations;
CREATE POLICY p_recurring_donations_select_rls ON public.recurring_donations
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_temple_bank_accounts_select_rls ON public.temple_bank_accounts;
CREATE POLICY p_temple_bank_accounts_select_rls ON public.temple_bank_accounts
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 3. Tighten `bookings`: devotee may INSERT only (never UPDATE/DELETE);
--    enforce support_grant_mode <> 'true' on all writes.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS p_bookings_tenant_rls ON public.bookings;
DROP POLICY IF EXISTS p_bookings_select_rls ON public.bookings;
DROP POLICY IF EXISTS p_bookings_insert_rls ON public.bookings;
DROP POLICY IF EXISTS p_bookings_update_rls ON public.bookings;
DROP POLICY IF EXISTS p_bookings_delete_rls ON public.bookings;

CREATE POLICY p_bookings_select_rls ON public.bookings
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

CREATE POLICY p_bookings_insert_rls ON public.bookings
  FOR INSERT
  WITH CHECK (
    current_setting('app.role_scope', true) IN ('tenant', 'devotee')
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );

CREATE POLICY p_bookings_update_rls ON public.bookings
  FOR UPDATE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  )
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );

CREATE POLICY p_bookings_delete_rls ON public.bookings
  FOR DELETE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );

-- -----------------------------------------------------------------------------
-- 4. Tighten `festivals`, `poojas_services`, `inventory_items`,
--    `inventory_movements`: remove devotee from ALL writes (tenant-only).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS p_festivals_tenant_rls ON public.festivals;
DROP POLICY IF EXISTS p_festivals_select_rls ON public.festivals;
DROP POLICY IF EXISTS p_festivals_insert_rls ON public.festivals;
DROP POLICY IF EXISTS p_festivals_update_rls ON public.festivals;
DROP POLICY IF EXISTS p_festivals_delete_rls ON public.festivals;

CREATE POLICY p_festivals_select_rls ON public.festivals
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_festivals_insert_rls ON public.festivals
  FOR INSERT
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_festivals_update_rls ON public.festivals
  FOR UPDATE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_festivals_delete_rls ON public.festivals
  FOR DELETE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_poojas_services_tenant_rls ON public.poojas_services;
DROP POLICY IF EXISTS p_poojas_services_select_rls ON public.poojas_services;
DROP POLICY IF EXISTS p_poojas_services_insert_rls ON public.poojas_services;
DROP POLICY IF EXISTS p_poojas_services_update_rls ON public.poojas_services;
DROP POLICY IF EXISTS p_poojas_services_delete_rls ON public.poojas_services;

CREATE POLICY p_poojas_services_select_rls ON public.poojas_services
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_poojas_services_insert_rls ON public.poojas_services
  FOR INSERT
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_poojas_services_update_rls ON public.poojas_services
  FOR UPDATE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_poojas_services_delete_rls ON public.poojas_services
  FOR DELETE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_inventory_items_tenant_rls ON public.inventory_items;
DROP POLICY IF EXISTS p_inventory_items_select_rls ON public.inventory_items;
DROP POLICY IF EXISTS p_inventory_items_insert_rls ON public.inventory_items;
DROP POLICY IF EXISTS p_inventory_items_update_rls ON public.inventory_items;
DROP POLICY IF EXISTS p_inventory_items_delete_rls ON public.inventory_items;

CREATE POLICY p_inventory_items_select_rls ON public.inventory_items
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_inventory_items_insert_rls ON public.inventory_items
  FOR INSERT
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_inventory_items_update_rls ON public.inventory_items
  FOR UPDATE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_inventory_items_delete_rls ON public.inventory_items
  FOR DELETE
  USING (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

DROP POLICY IF EXISTS p_inventory_movements_tenant_rls ON public.inventory_movements;
DROP POLICY IF EXISTS p_inventory_movements_select_rls ON public.inventory_movements;
DROP POLICY IF EXISTS p_inventory_movements_insert_rls ON public.inventory_movements;
DROP POLICY IF EXISTS p_inventory_movements_update_rls ON public.inventory_movements;
DROP POLICY IF EXISTS p_inventory_movements_delete_rls ON public.inventory_movements;

CREATE POLICY p_inventory_movements_select_rls ON public.inventory_movements
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_inventory_movements_insert_rls ON public.inventory_movements
  FOR INSERT
  WITH CHECK (
    current_setting('app.role_scope', true) = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_inventory_movements_update_rls ON public.inventory_movements
  FOR UPDATE
  USING (false)
  WITH CHECK (false);
CREATE POLICY p_inventory_movements_delete_rls ON public.inventory_movements
  FOR DELETE
  USING (false);

-- -----------------------------------------------------------------------------
-- 5. Narrow SECURITY DEFINER helper: public self-registration (hardcoded pending)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_register_temple(
  p_name TEXT,
  p_slug TEXT,
  p_deity TEXT,
  p_city TEXT,
  p_state TEXT,
  p_phone TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_trust_name TEXT DEFAULT NULL,
  p_reg_number TEXT DEFAULT NULL
)
RETURNS TABLE (
  id INT,
  name VARCHAR,
  slug VARCHAR,
  status VARCHAR
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name TEXT := LEFT(TRIM(COALESCE(p_name, '')), 200);
  v_city TEXT := LEFT(TRIM(COALESCE(p_city, '')), 120);
  v_state TEXT := LEFT(TRIM(COALESCE(p_state, '')), 120);
  v_deity TEXT := LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_deity, '')), ''), 'Main Deity'), 160);
  v_trust TEXT := LEFT(COALESCE(NULLIF(TRIM(COALESCE(p_trust_name, '')), ''), v_name), 200);
  v_phone TEXT := NULLIF(LEFT(TRIM(COALESCE(p_phone, '')), 40), '');
  v_email TEXT := NULLIF(LEFT(TRIM(COALESCE(p_email, '')), 180), '');
  v_reg TEXT := NULLIF(LEFT(TRIM(COALESCE(p_reg_number, '')), 120), '');
  v_slug TEXT := LEFT(TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER(COALESCE(p_slug, '')), '[^a-z0-9]+', '-', 'g')), 160);
BEGIN
  IF v_name = '' OR v_city = '' OR v_state = '' THEN
    RAISE EXCEPTION 'Temple name, city, and state are required' USING ERRCODE = '22023';
  END IF;
  IF v_slug = '' THEN
    RAISE EXCEPTION 'Valid slug is required' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  INSERT INTO public.temples (
    name, slug, deity, city, state, phone, email, trust_name, reg_number,
    status, verification_status
  )
  VALUES (
    v_name, v_slug, v_deity, v_city, v_state, v_phone, v_email, v_trust, v_reg,
    'pending', 'pending'
  )
  RETURNING temples.id, temples.name, temples.slug, temples.status;
END;
$$;

REVOKE ALL ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- 6. Narrow SECURITY DEFINER helper: atomic festival registration count increment
--    (so devotee registration never requires unrestricted UPDATE on `festivals`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_festival_registered_count(
  p_festival_id INT,
  p_temple_id INT,
  p_count INT
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new_count INT;
BEGIN
  IF p_festival_id IS NULL OR p_temple_id IS NULL OR p_count IS NULL OR p_count < 1 OR p_count > 100 THEN
    RETURN NULL;
  END IF;

  UPDATE public.festivals
  SET registered_count = COALESCE(registered_count, 0) + p_count
  WHERE id = p_festival_id
    AND temple_id = p_temple_id
    AND COALESCE(registered_count, 0) + p_count <= COALESCE(capacity, 500)
  RETURNING registered_count INTO v_new_count;

  RETURN v_new_count;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.public_register_temple(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.increment_festival_registered_count(INT, INT, INT) TO app_runtime;
  END IF;
END $$;
