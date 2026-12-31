-- =============================================================================
-- Migration 0013: Session Lookup Pre-Req & Tier 1 FORCE ROW LEVEL SECURITY
-- =============================================================================
-- Idempotent migration that:
--   1. Adds narrow SECURITY DEFINER helper `public.auth_lookup_session_by_jti`
--      as a pre-req for upcoming Migration 0014 (user_sessions RLS).
--   2. Enables + forces explicit SELECT/INSERT/UPDATE/DELETE RLS policies on
--      the 15 safer Tier 1 tenant/PII/platform tables.
--
-- Leaves untouched for Migration 0014:
--   users, user_sessions, refresh_tokens, idempotency_keys
-- Leaves untouched (Tier 2 & global/public catalogs):
--   notification_logs, admin_notifications, user_notification_prefs,
--   temple_media, coupons, schema_migrations, subscription_plans,
--   platform_settings, platform_role_permissions, platform_broadcasts,
--   announcements, live_darshan_updates, scheduled_darshan_updates
--
-- IMPORTANT: `public.auth_lookup_session_by_jti` MUST remain owned by a
-- BYPASSRLS role (e.g., neondb_owner) so Migration 0014 FORCE RLS on
-- `user_sessions` continues to work cleanly.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Pre-req for Migration 0014: narrow exact-match session revocation lookup
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_lookup_session_by_jti(p_jti TEXT)
RETURNS TABLE (
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.revoked_at, s.expires_at
  FROM public.user_sessions s
  WHERE p_jti IS NOT NULL
    AND BTRIM(p_jti) <> ''
    AND s.jti = p_jti
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.auth_lookup_session_by_jti(TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.auth_lookup_session_by_jti(TEXT) TO app_runtime;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. devotees (PII: platform SELECT; tenant CRUD scoped to temple_id)
-- -----------------------------------------------------------------------------
ALTER TABLE public.devotees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devotees FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_devotees_select_rls ON public.devotees;
DROP POLICY IF EXISTS p_devotees_insert_rls ON public.devotees;
DROP POLICY IF EXISTS p_devotees_update_rls ON public.devotees;
DROP POLICY IF EXISTS p_devotees_delete_rls ON public.devotees;

CREATE POLICY p_devotees_select_rls ON public.devotees
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_devotees_insert_rls ON public.devotees
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_devotees_update_rls ON public.devotees
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_devotees_delete_rls ON public.devotees
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 2. finance_period_locks (finance lock: writes tenant-only + support_grant_mode <> 'true')
-- -----------------------------------------------------------------------------
ALTER TABLE public.finance_period_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_period_locks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_finance_period_locks_select_rls ON public.finance_period_locks;
DROP POLICY IF EXISTS p_finance_period_locks_insert_rls ON public.finance_period_locks;
DROP POLICY IF EXISTS p_finance_period_locks_update_rls ON public.finance_period_locks;
DROP POLICY IF EXISTS p_finance_period_locks_delete_rls ON public.finance_period_locks;

CREATE POLICY p_finance_period_locks_select_rls ON public.finance_period_locks
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_finance_period_locks_insert_rls ON public.finance_period_locks
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );
CREATE POLICY p_finance_period_locks_update_rls ON public.finance_period_locks
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );
CREATE POLICY p_finance_period_locks_delete_rls ON public.finance_period_locks
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );

-- -----------------------------------------------------------------------------
-- 3. festival_registrations (devotee INSERT allowed; UPDATE/DELETE tenant-only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.festival_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_registrations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_festival_registrations_select_rls ON public.festival_registrations;
DROP POLICY IF EXISTS p_festival_registrations_insert_rls ON public.festival_registrations;
DROP POLICY IF EXISTS p_festival_registrations_update_rls ON public.festival_registrations;
DROP POLICY IF EXISTS p_festival_registrations_delete_rls ON public.festival_registrations;

CREATE POLICY p_festival_registrations_select_rls ON public.festival_registrations
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_festival_registrations_insert_rls ON public.festival_registrations
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') IN ('tenant', 'devotee')
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_festival_registrations_update_rls ON public.festival_registrations
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_festival_registrations_delete_rls ON public.festival_registrations
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 4. organizations (platform writes; SELECT platform, org, or linked temple)
-- -----------------------------------------------------------------------------
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_organizations_select_rls ON public.organizations;
DROP POLICY IF EXISTS p_organizations_insert_rls ON public.organizations;
DROP POLICY IF EXISTS p_organizations_update_rls ON public.organizations;
DROP POLICY IF EXISTS p_organizations_delete_rls ON public.organizations;

CREATE POLICY p_organizations_select_rls ON public.organizations
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'org'
      AND id::text = NULLIF(current_setting('app.current_org_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') IN ('tenant', 'devotee')
      AND EXISTS (
        SELECT 1
        FROM public.temples t
        WHERE t.id::text = NULLIF(current_setting('app.current_temple_id', true), '')
          AND t.organization_id = organizations.id
      )
    )
  );
CREATE POLICY p_organizations_insert_rls ON public.organizations
  FOR INSERT
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_organizations_update_rls ON public.organizations
  FOR UPDATE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform')
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_organizations_delete_rls ON public.organizations
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 5. annadhanam_logs (platform SELECT; tenant CRUD)
-- -----------------------------------------------------------------------------
ALTER TABLE public.annadhanam_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.annadhanam_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_annadhanam_logs_select_rls ON public.annadhanam_logs;
DROP POLICY IF EXISTS p_annadhanam_logs_insert_rls ON public.annadhanam_logs;
DROP POLICY IF EXISTS p_annadhanam_logs_update_rls ON public.annadhanam_logs;
DROP POLICY IF EXISTS p_annadhanam_logs_delete_rls ON public.annadhanam_logs;

CREATE POLICY p_annadhanam_logs_select_rls ON public.annadhanam_logs
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_annadhanam_logs_insert_rls ON public.annadhanam_logs
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_annadhanam_logs_update_rls ON public.annadhanam_logs
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_annadhanam_logs_delete_rls ON public.annadhanam_logs
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 6. staff_schedules_leaves (platform SELECT; tenant CRUD)
-- -----------------------------------------------------------------------------
ALTER TABLE public.staff_schedules_leaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_schedules_leaves FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_staff_schedules_leaves_select_rls ON public.staff_schedules_leaves;
DROP POLICY IF EXISTS p_staff_schedules_leaves_insert_rls ON public.staff_schedules_leaves;
DROP POLICY IF EXISTS p_staff_schedules_leaves_update_rls ON public.staff_schedules_leaves;
DROP POLICY IF EXISTS p_staff_schedules_leaves_delete_rls ON public.staff_schedules_leaves;

CREATE POLICY p_staff_schedules_leaves_select_rls ON public.staff_schedules_leaves
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_staff_schedules_leaves_insert_rls ON public.staff_schedules_leaves
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_staff_schedules_leaves_update_rls ON public.staff_schedules_leaves
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_staff_schedules_leaves_delete_rls ON public.staff_schedules_leaves
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 7. temple_subscriptions (SELECT platform OR matching temple_id; writes platform-only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.temple_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temple_subscriptions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_temple_subscriptions_select_rls ON public.temple_subscriptions;
DROP POLICY IF EXISTS p_temple_subscriptions_insert_rls ON public.temple_subscriptions;
DROP POLICY IF EXISTS p_temple_subscriptions_update_rls ON public.temple_subscriptions;
DROP POLICY IF EXISTS p_temple_subscriptions_delete_rls ON public.temple_subscriptions;

CREATE POLICY p_temple_subscriptions_select_rls ON public.temple_subscriptions
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_temple_subscriptions_insert_rls ON public.temple_subscriptions
  FOR INSERT
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_temple_subscriptions_update_rls ON public.temple_subscriptions
  FOR UPDATE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform')
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_temple_subscriptions_delete_rls ON public.temple_subscriptions
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 8. platform_invoices (SELECT platform OR matching temple_id; writes platform-only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.platform_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_invoices FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_platform_invoices_select_rls ON public.platform_invoices;
DROP POLICY IF EXISTS p_platform_invoices_insert_rls ON public.platform_invoices;
DROP POLICY IF EXISTS p_platform_invoices_update_rls ON public.platform_invoices;
DROP POLICY IF EXISTS p_platform_invoices_delete_rls ON public.platform_invoices;

CREATE POLICY p_platform_invoices_select_rls ON public.platform_invoices
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_platform_invoices_insert_rls ON public.platform_invoices
  FOR INSERT
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_platform_invoices_update_rls ON public.platform_invoices
  FOR UPDATE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform')
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_platform_invoices_delete_rls ON public.platform_invoices
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 9. support_tickets (platform OR matching tenant; DELETE platform-only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_support_tickets_select_rls ON public.support_tickets;
DROP POLICY IF EXISTS p_support_tickets_insert_rls ON public.support_tickets;
DROP POLICY IF EXISTS p_support_tickets_update_rls ON public.support_tickets;
DROP POLICY IF EXISTS p_support_tickets_delete_rls ON public.support_tickets;

CREATE POLICY p_support_tickets_select_rls ON public.support_tickets
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_support_tickets_insert_rls ON public.support_tickets
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_support_tickets_update_rls ON public.support_tickets
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_support_tickets_delete_rls ON public.support_tickets
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 10. support_ticket_messages (hides is_internal_note from tenants at DB layer)
-- -----------------------------------------------------------------------------
ALTER TABLE public.support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_support_ticket_messages_select_rls ON public.support_ticket_messages;
DROP POLICY IF EXISTS p_support_ticket_messages_insert_rls ON public.support_ticket_messages;
DROP POLICY IF EXISTS p_support_ticket_messages_update_rls ON public.support_ticket_messages;
DROP POLICY IF EXISTS p_support_ticket_messages_delete_rls ON public.support_ticket_messages;

CREATE POLICY p_support_ticket_messages_select_rls ON public.support_ticket_messages
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND is_internal_note = FALSE
      AND EXISTS (
        SELECT 1
        FROM public.support_tickets t
        WHERE t.id = support_ticket_messages.ticket_id
          AND t.temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      )
    )
  );
CREATE POLICY p_support_ticket_messages_insert_rls ON public.support_ticket_messages
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND is_internal_note = FALSE
      AND EXISTS (
        SELECT 1
        FROM public.support_tickets t
        WHERE t.id = support_ticket_messages.ticket_id
          AND t.temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      )
    )
  );
CREATE POLICY p_support_ticket_messages_update_rls ON public.support_ticket_messages
  FOR UPDATE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform')
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_support_ticket_messages_delete_rls ON public.support_ticket_messages
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 11. temple_drafts (platform-only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.temple_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temple_drafts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_temple_drafts_select_rls ON public.temple_drafts;
DROP POLICY IF EXISTS p_temple_drafts_insert_rls ON public.temple_drafts;
DROP POLICY IF EXISTS p_temple_drafts_update_rls ON public.temple_drafts;
DROP POLICY IF EXISTS p_temple_drafts_delete_rls ON public.temple_drafts;

CREATE POLICY p_temple_drafts_select_rls ON public.temple_drafts
  FOR SELECT
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_temple_drafts_insert_rls ON public.temple_drafts
  FOR INSERT
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_temple_drafts_update_rls ON public.temple_drafts
  FOR UPDATE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform')
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_temple_drafts_delete_rls ON public.temple_drafts
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 12. saved_report_schedules (platform SELECT; tenant CRUD)
-- -----------------------------------------------------------------------------
ALTER TABLE public.saved_report_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_report_schedules FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_saved_report_schedules_select_rls ON public.saved_report_schedules;
DROP POLICY IF EXISTS p_saved_report_schedules_insert_rls ON public.saved_report_schedules;
DROP POLICY IF EXISTS p_saved_report_schedules_update_rls ON public.saved_report_schedules;
DROP POLICY IF EXISTS p_saved_report_schedules_delete_rls ON public.saved_report_schedules;

CREATE POLICY p_saved_report_schedules_select_rls ON public.saved_report_schedules
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_saved_report_schedules_insert_rls ON public.saved_report_schedules
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_saved_report_schedules_update_rls ON public.saved_report_schedules
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_saved_report_schedules_delete_rls ON public.saved_report_schedules
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 13. devotee_profiles (own user_id for devotee; tenant scoped to temple_id; platform SELECT)
-- -----------------------------------------------------------------------------
ALTER TABLE public.devotee_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devotee_profiles FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_devotee_profiles_select_rls ON public.devotee_profiles;
DROP POLICY IF EXISTS p_devotee_profiles_insert_rls ON public.devotee_profiles;
DROP POLICY IF EXISTS p_devotee_profiles_update_rls ON public.devotee_profiles;
DROP POLICY IF EXISTS p_devotee_profiles_delete_rls ON public.devotee_profiles;

CREATE POLICY p_devotee_profiles_select_rls ON public.devotee_profiles
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  );
CREATE POLICY p_devotee_profiles_insert_rls ON public.devotee_profiles
  FOR INSERT
  WITH CHECK (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  );
CREATE POLICY p_devotee_profiles_update_rls ON public.devotee_profiles
  FOR UPDATE
  USING (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  )
  WITH CHECK (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  );
CREATE POLICY p_devotee_profiles_delete_rls ON public.devotee_profiles
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 14. seva_messages (devotee can INSERT to valid temple & SELECT strictly own email/phone)
-- -----------------------------------------------------------------------------
ALTER TABLE public.seva_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seva_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_seva_messages_select_rls ON public.seva_messages;
DROP POLICY IF EXISTS p_seva_messages_insert_rls ON public.seva_messages;
DROP POLICY IF EXISTS p_seva_messages_update_rls ON public.seva_messages;
DROP POLICY IF EXISTS p_seva_messages_delete_rls ON public.seva_messages;

CREATE POLICY p_seva_messages_select_rls ON public.seva_messages
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id::text = NULLIF(current_setting('app.current_user_id', true), '')
          AND (
            (u.email IS NOT NULL AND BTRIM(u.email) <> '' AND LOWER(BTRIM(COALESCE(seva_messages.devotee_email, ''))) = LOWER(BTRIM(u.email)))
            OR (u.phone IS NOT NULL AND BTRIM(u.phone) <> '' AND BTRIM(COALESCE(seva_messages.devotee_phone, '')) = BTRIM(u.phone))
          )
      )
    )
  );
CREATE POLICY p_seva_messages_insert_rls ON public.seva_messages
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') IN ('tenant', 'devotee')
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_seva_messages_update_rls ON public.seva_messages
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_seva_messages_delete_rls ON public.seva_messages
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 15. virtual_queue_tokens (own user_id for devotee; tenant scoped to temple_id; platform SELECT)
-- -----------------------------------------------------------------------------
ALTER TABLE public.virtual_queue_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_queue_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_virtual_queue_tokens_select_rls ON public.virtual_queue_tokens;
DROP POLICY IF EXISTS p_virtual_queue_tokens_insert_rls ON public.virtual_queue_tokens;
DROP POLICY IF EXISTS p_virtual_queue_tokens_update_rls ON public.virtual_queue_tokens;
DROP POLICY IF EXISTS p_virtual_queue_tokens_delete_rls ON public.virtual_queue_tokens;

CREATE POLICY p_virtual_queue_tokens_select_rls ON public.virtual_queue_tokens
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  );
CREATE POLICY p_virtual_queue_tokens_insert_rls ON public.virtual_queue_tokens
  FOR INSERT
  WITH CHECK (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  );
CREATE POLICY p_virtual_queue_tokens_update_rls ON public.virtual_queue_tokens
  FOR UPDATE
  USING (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  )
  WITH CHECK (
    (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
    )
  );
CREATE POLICY p_virtual_queue_tokens_delete_rls ON public.virtual_queue_tokens
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
