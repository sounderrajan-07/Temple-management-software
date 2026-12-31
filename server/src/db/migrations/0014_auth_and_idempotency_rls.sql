-- =============================================================================
-- Migration 0014: Auth, Session, Refresh Token & Idempotency FORCE RLS
-- =============================================================================
-- Idempotent migration that:
--   1. Adds two narrow SECURITY DEFINER helpers owned by BYPASSRLS role:
--      - public.public_list_temple_priests(INT) (non-PII public priest list)
--      - public.auth_register_devotee(...) (hardcoded role='devotee' signup)
--   2. Enables + forces explicit SELECT/INSERT/UPDATE/DELETE RLS policies on:
--      - public.users (ZERO table subqueries -> zero 42P17 recursion risk!)
--      - public.user_sessions
--      - public.refresh_tokens
--      - public.idempotency_keys
--
-- Leaves untouched (Tier 2 & global/public catalogs):
--   notification_logs, admin_notifications, user_notification_prefs,
--   temple_media, coupons, schema_migrations, subscription_plans,
--   platform_settings, platform_role_permissions, platform_broadcasts,
--   announcements, live_darshan_updates, scheduled_darshan_updates
--
-- IMPORTANT: Keep all SECURITY DEFINER helpers owned by a BYPASSRLS role
-- (e.g., neondb_owner) because FORCE ROW LEVEL SECURITY applies even to
-- table owners lacking BYPASSRLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Narrow SECURITY DEFINER helpers (non-PII priest list + devotee signup)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_list_temple_priests(p_temple_id INT)
RETURNS TABLE (
  id INT,
  full_name VARCHAR,
  role VARCHAR,
  preferred_language VARCHAR
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.full_name, u.role, u.preferred_language
  FROM public.users u
  INNER JOIN public.temples t ON t.id = u.temple_id
  WHERE u.temple_id = p_temple_id
    AND t.status IN ('verified', 'suspended')
    AND u.role = 'priest'
    AND u.is_active = TRUE
  ORDER BY u.id ASC;
$$;

REVOKE ALL ON FUNCTION public.public_list_temple_priests(INT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.auth_register_devotee(
  p_temple_id INT,
  p_full_name TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_password_hash TEXT,
  p_preferred_language TEXT DEFAULT 'en'
)
RETURNS TABLE (
  id INT,
  temple_id INT,
  full_name VARCHAR,
  email VARCHAR,
  phone VARCHAR,
  role VARCHAR,
  preferred_language VARCHAR,
  must_change_password BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_temple_status TEXT;
BEGIN
  IF p_temple_id IS NULL OR p_temple_id <= 0 THEN
    RAISE EXCEPTION 'Valid temple_id is required' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_full_name, '')), '') IS NULL
     OR NULLIF(BTRIM(COALESCE(p_email, '')), '') IS NULL
     OR NULLIF(BTRIM(COALESCE(p_password_hash, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Name, email, and password hash are required' USING ERRCODE = '22023';
  END IF;

  SELECT t.status INTO v_temple_status
  FROM public.temples t
  WHERE t.id = p_temple_id;
  IF v_temple_status IS NULL OR v_temple_status NOT IN ('verified', 'suspended') THEN
    RAISE EXCEPTION 'Temple not available for registration' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  INSERT INTO public.users (
    temple_id, full_name, email, phone, password_hash, role, preferred_language, is_active
  )
  VALUES (
    p_temple_id,
    LEFT(BTRIM(p_full_name), 140),
    LEFT(BTRIM(p_email), 140),
    NULLIF(LEFT(BTRIM(COALESCE(p_phone, '')), 30), ''),
    p_password_hash,
    'devotee',
    COALESCE(NULLIF(LEFT(BTRIM(COALESCE(p_preferred_language, '')), 10), ''), 'en'),
    TRUE
  )
  RETURNING
    users.id, users.temple_id, users.full_name, users.email, users.phone,
    users.role, users.preferred_language, users.must_change_password;
END;
$$;

REVOKE ALL ON FUNCTION public.auth_register_devotee(INT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.public_list_temple_priests(INT) TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.auth_register_devotee(INT, TEXT, TEXT, TEXT, TEXT, TEXT) TO app_runtime;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. users (strictly current_setting()-driven -> ZERO recursion with seva_messages)
-- -----------------------------------------------------------------------------
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_users_select_rls ON public.users;
DROP POLICY IF EXISTS p_users_insert_rls ON public.users;
DROP POLICY IF EXISTS p_users_update_rls ON public.users;
DROP POLICY IF EXISTS p_users_delete_rls ON public.users;

CREATE POLICY p_users_select_rls ON public.users
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR id::text = NULLIF(current_setting('app.current_user_id', true), '')
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_users_insert_rls ON public.users
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_users_update_rls ON public.users
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR id::text = NULLIF(current_setting('app.current_user_id', true), '')
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR id::text = NULLIF(current_setting('app.current_user_id', true), '')
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_users_delete_rls ON public.users
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 2. user_sessions (self + platform; tenant UPDATE allowed for same-temple rbac revocation)
-- -----------------------------------------------------------------------------
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_user_sessions_select_rls ON public.user_sessions;
DROP POLICY IF EXISTS p_user_sessions_insert_rls ON public.user_sessions;
DROP POLICY IF EXISTS p_user_sessions_update_rls ON public.user_sessions;
DROP POLICY IF EXISTS p_user_sessions_delete_rls ON public.user_sessions;

CREATE POLICY p_user_sessions_select_rls ON public.user_sessions
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );
CREATE POLICY p_user_sessions_insert_rls ON public.user_sessions
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );
CREATE POLICY p_user_sessions_update_rls ON public.user_sessions
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = user_sessions.user_id
          AND u.temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      )
    )
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = user_sessions.user_id
          AND u.temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      )
    )
  );
CREATE POLICY p_user_sessions_delete_rls ON public.user_sessions
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 3. refresh_tokens (self + platform; tenant UPDATE allowed for same-temple rbac revocation)
-- -----------------------------------------------------------------------------
ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refresh_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_refresh_tokens_select_rls ON public.refresh_tokens;
DROP POLICY IF EXISTS p_refresh_tokens_insert_rls ON public.refresh_tokens;
DROP POLICY IF EXISTS p_refresh_tokens_update_rls ON public.refresh_tokens;
DROP POLICY IF EXISTS p_refresh_tokens_delete_rls ON public.refresh_tokens;

CREATE POLICY p_refresh_tokens_select_rls ON public.refresh_tokens
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );
CREATE POLICY p_refresh_tokens_insert_rls ON public.refresh_tokens
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );
CREATE POLICY p_refresh_tokens_update_rls ON public.refresh_tokens
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = refresh_tokens.user_id
          AND u.temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      )
    )
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = refresh_tokens.user_id
          AND u.temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      )
    )
  );
CREATE POLICY p_refresh_tokens_delete_rls ON public.refresh_tokens
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 4. idempotency_keys (scoped by exact scope_key prefixes; public denied)
--    platform: 'platform:*' (platform may also inspect/clean)
--    tenant:   'tenant:<current_temple_id>|%'
--    devotee:  'tenant:<current_temple_id>|actor:<current_user_id>'
-- -----------------------------------------------------------------------------
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_idempotency_keys_select_rls ON public.idempotency_keys;
DROP POLICY IF EXISTS p_idempotency_keys_insert_rls ON public.idempotency_keys;
DROP POLICY IF EXISTS p_idempotency_keys_update_rls ON public.idempotency_keys;
DROP POLICY IF EXISTS p_idempotency_keys_delete_rls ON public.idempotency_keys;

CREATE POLICY p_idempotency_keys_select_rls ON public.idempotency_keys
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND scope_key LIKE ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|%')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
      AND scope_key = ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|actor:' || NULLIF(current_setting('app.current_user_id', true), ''))
    )
  );
CREATE POLICY p_idempotency_keys_insert_rls ON public.idempotency_keys
  FOR INSERT
  WITH CHECK (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'platform'
      AND scope_key LIKE 'platform:%'
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND scope_key LIKE ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|%')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
      AND scope_key = ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|actor:' || NULLIF(current_setting('app.current_user_id', true), ''))
    )
  );
CREATE POLICY p_idempotency_keys_update_rls ON public.idempotency_keys
  FOR UPDATE
  USING (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'platform'
      AND scope_key LIKE 'platform:%'
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND scope_key LIKE ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|%')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
      AND scope_key = ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|actor:' || NULLIF(current_setting('app.current_user_id', true), ''))
    )
  )
  WITH CHECK (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'platform'
      AND scope_key LIKE 'platform:%'
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND scope_key LIKE ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|%')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
      AND scope_key = ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|actor:' || NULLIF(current_setting('app.current_user_id', true), ''))
    )
  );
CREATE POLICY p_idempotency_keys_delete_rls ON public.idempotency_keys
  FOR DELETE
  USING (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'platform'
      AND scope_key LIKE 'platform:%'
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND scope_key LIKE ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|%')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND NULLIF(current_setting('app.current_temple_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
      AND scope_key = ('tenant:' || NULLIF(current_setting('app.current_temple_id', true), '') || '|actor:' || NULLIF(current_setting('app.current_user_id', true), ''))
    )
  );
