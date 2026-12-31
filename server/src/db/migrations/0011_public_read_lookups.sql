-- Migration 0011: Narrow SECURITY DEFINER public verified-temple directory lookup.
-- Expand-only and idempotent. Exposes ONLY the 12 non-sensitive public columns
-- for temples with status = 'verified' (no payment_settings, trustee_*, documents,
-- private emails/phones, or internal flags).
--
-- OWNER / BYPASSRLS NOTE:
--   Live Neon table `temples` is owned by `neondb_owner` (rolbypassrls = true).
--   Because FORCE ROW LEVEL SECURITY applies even to table owners lacking BYPASSRLS,
--   this function (like the 0009 and 0010 helpers) must remain owned by a BYPASSRLS
--   definer role if DDL ownership later moves to a NOBYPASSRLS `app_migrator`.

CREATE OR REPLACE FUNCTION public.public_list_verified_temples()
RETURNS TABLE (
  id INTEGER,
  name VARCHAR,
  name_local VARCHAR,
  slug VARCHAR,
  deity VARCHAR,
  category VARCHAR,
  city VARCHAR,
  state VARCHAR,
  country VARCHAR,
  timings VARCHAR,
  status VARCHAR,
  branding JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    t.id, t.name, t.name_local, t.slug, t.deity, t.category,
    t.city, t.state, t.country, t.timings, t.status, t.branding
  FROM public.temples t
  WHERE t.status = 'verified'
  ORDER BY t.id ASC;
$$;

REVOKE ALL ON FUNCTION public.public_list_verified_temples() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.public_list_verified_temples() TO app_runtime;
  END IF;
END $$;
