-- Migration 0010: Split audit_logs RLS (allow platform inserts with NULL temple_id)
-- + narrow SECURITY DEFINER helpers for failed-login audits and temple last_activity_at.
--
-- Expand-only and idempotent. Does NOT weaken tenant isolation on audit_logs or temples.
-- Does NOT loosen temples.p_temples_rls UPDATE policy for role_scope = 'devotee'.
--
-- OWNER / BYPASSRLS NOTE:
--   Live Neon tables `audit_logs` and `temples` are owned by `neondb_owner` (rolbypassrls = true).
--   Because FORCE ROW LEVEL SECURITY applies even to table owners without BYPASSRLS,
--   these SECURITY DEFINER helpers (and the four 0009 helpers) MUST remain owned by a
--   role with BYPASSRLS if DDL ownership later moves to a NOBYPASSRLS `app_migrator`.

-- 1. Split audit_logs policy into explicit SELECT + INSERT (UPDATE/DELETE still blocked by trg_audit_logs_immutable)
DROP POLICY IF EXISTS p_audit_logs_tenant_rls ON public.audit_logs;
DROP POLICY IF EXISTS p_audit_logs_select_rls ON public.audit_logs;
DROP POLICY IF EXISTS p_audit_logs_insert_rls ON public.audit_logs;

CREATE POLICY p_audit_logs_select_rls ON public.audit_logs
  FOR SELECT
  USING (
    current_setting('app.role_scope', true) = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

CREATE POLICY p_audit_logs_insert_rls ON public.audit_logs
  FOR INSERT
  WITH CHECK (
    current_setting('app.role_scope', true) = 'platform'
    OR (
      current_setting('app.role_scope', true) IN ('tenant', 'devotee')
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

-- 2. Narrow SECURITY DEFINER helper for pre-auth failed login audit rows (never stores passwords/secrets)
CREATE OR REPLACE FUNCTION public.auth_log_failed_login(
  p_actor_email TEXT,
  p_reason TEXT,
  p_ip_address TEXT
)
RETURNS VOID
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.audit_logs (
    actor_user_id, actor_email, actor_role, action, entity_type, entity_id,
    temple_id, old_value, new_value, ip_address
  ) VALUES (
    NULL,
    LEFT(COALESCE(NULLIF(BTRIM(p_actor_email), ''), 'anonymous'), 140),
    'anonymous',
    'auth.login_failed',
    'auth',
    NULL,
    NULL,
    NULL,
    jsonb_build_object(
      'reason',
      LEFT(COALESCE(NULLIF(BTRIM(p_reason), ''), 'invalid_credentials'), 80)
    ),
    LEFT(NULLIF(BTRIM(p_ip_address), ''), 64)
  );
$$;

-- 3. Narrow SECURITY DEFINER helper to touch temples.last_activity_at only
CREATE OR REPLACE FUNCTION public.touch_temple_activity(p_temple_id INT)
RETURNS VOID
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.temples
  SET last_activity_at = NOW()
  WHERE id = p_temple_id
    AND p_temple_id IS NOT NULL
    AND p_temple_id > 0;
$$;

REVOKE ALL ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_temple_activity(INT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.auth_log_failed_login(TEXT, TEXT, TEXT) TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.touch_temple_activity(INT) TO app_runtime;
  END IF;
END $$;
