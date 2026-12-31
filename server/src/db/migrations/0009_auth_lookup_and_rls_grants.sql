-- Migration 0009: Narrow SECURITY DEFINER pre-auth & public lookup functions
-- + conditional least-privilege baseline grants for `app_runtime`.
--
-- Expand-only and idempotent. Does NOT create LOGIN roles or passwords.
-- Actual role creation & password rotation run out-of-band per
-- server/src/db/templates/roles.sql.
--
-- NOTE FOR SLICE 8:
--   Tables currently without RLS (flagged, intentionally not altered here):
--     - users, user_sessions, refresh_tokens, organizations, idempotency_keys
--   Background cron (server/src/utils/lifecycle.js) and public directory routes
--   (GET /api/temples, /api/festivals, /api/services, /api/public/*) will wrap
--   queries in withTenantContext() during Slice 8 cutover.

-- 1. Exact-match user lookup for POST /api/auth/login (no wildcards, LIMIT 1)
CREATE OR REPLACE FUNCTION public.auth_lookup_user_by_email(p_email TEXT)
RETURNS TABLE (
  id INTEGER,
  temple_id INTEGER,
  full_name VARCHAR,
  email VARCHAR,
  phone VARCHAR,
  password_hash VARCHAR,
  role VARCHAR,
  preferred_language VARCHAR,
  is_active BOOLEAN,
  must_change_password BOOLEAN,
  two_fa_enabled BOOLEAN,
  two_fa_secret TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    u.id, u.temple_id, u.full_name, u.email, u.phone, u.password_hash, u.role,
    u.preferred_language, u.is_active, u.must_change_password,
    u.two_fa_enabled, u.two_fa_secret
  FROM public.users u
  WHERE NULLIF(BTRIM(p_email), '') IS NOT NULL
    AND LOWER(u.email) = LOWER(BTRIM(p_email))
  LIMIT 1;
$$;

-- 2. Exact-match active refresh token hash lookup for POST /api/auth/refresh
CREATE OR REPLACE FUNCTION public.auth_lookup_refresh_token(p_token_hash TEXT)
RETURNS TABLE (
  id INTEGER,
  token_hash VARCHAR,
  user_id INTEGER,
  jti VARCHAR,
  expires_at TIMESTAMPTZ,
  email VARCHAR,
  role VARCHAR,
  temple_id INTEGER,
  full_name VARCHAR,
  is_active BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    rt.id, rt.token_hash, rt.user_id, rt.jti, rt.expires_at,
    u.email, u.role, u.temple_id, u.full_name, u.is_active
  FROM public.refresh_tokens rt
  JOIN public.users u ON u.id = rt.user_id
  WHERE NULLIF(BTRIM(p_token_hash), '') IS NOT NULL
    AND rt.token_hash = BTRIM(p_token_hash)
    AND rt.revoked_at IS NULL
    AND rt.expires_at > NOW()
  LIMIT 1;
$$;

-- 3. Minimal temple status lookup for pre-JWT login gate (bypasses FORCE RLS on temples cleanly)
CREATE OR REPLACE FUNCTION public.auth_lookup_temple_status(p_temple_id INT)
RETURNS TABLE (
  id INTEGER,
  organization_id INTEGER,
  name VARCHAR,
  status VARCHAR,
  suspended_reason TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT t.id, t.organization_id, t.name, t.status, t.suspended_reason
  FROM public.temples t
  WHERE p_temple_id IS NOT NULL
    AND p_temple_id > 0
    AND t.id = p_temple_id
  LIMIT 1;
$$;

-- 4. Public exact-match temple lookup by slug (excludes payment_settings, documents, trustee_*, secrets)
CREATE OR REPLACE FUNCTION public.public_lookup_temple_by_slug(p_slug TEXT)
RETURNS TABLE (
  id INTEGER,
  name VARCHAR,
  name_local VARCHAR,
  slug VARCHAR,
  deity VARCHAR,
  category VARCHAR,
  management_type VARCHAR,
  address TEXT,
  country VARCHAR,
  city VARCHAR,
  state VARCHAR,
  pincode VARCHAR,
  trust_name VARCHAR,
  reg_number VARCHAR,
  phone VARCHAR,
  email VARCHAR,
  website_url VARCHAR,
  timings VARCHAR,
  status VARCHAR,
  suspension_type VARCHAR,
  branding JSONB,
  enabled_modules JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    t.id, t.name, t.name_local, t.slug, t.deity, t.category, t.management_type,
    t.address, t.country, t.city, t.state, t.pincode, t.trust_name, t.reg_number,
    t.phone, t.email, t.website_url, t.timings, t.status, t.suspension_type,
    t.branding, t.enabled_modules
  FROM public.temples t
  WHERE NULLIF(BTRIM(p_slug), '') IS NOT NULL
    AND t.slug = BTRIM(p_slug)
    AND t.status IN ('verified', 'suspended')
  LIMIT 1;
$$;

-- Lock down EXECUTE from PUBLIC on every SECURITY DEFINER function
REVOKE ALL ON FUNCTION public.auth_lookup_user_by_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_refresh_token(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_lookup_temple_status(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.public_lookup_temple_by_slug(TEXT) FROM PUBLIC;

-- Conditionally grant least-privilege access to `app_runtime` if it has been provisioned
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    REVOKE CREATE ON SCHEMA public FROM app_runtime;
    GRANT USAGE ON SCHEMA public TO app_runtime;

    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs, public.inventory_movements FROM app_runtime;
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.schema_migrations FROM app_runtime;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;

    GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(TEXT) TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.auth_lookup_refresh_token(TEXT) TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.auth_lookup_temple_status(INT) TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.public_lookup_temple_by_slug(TEXT) TO app_runtime;
  END IF;
END $$;
