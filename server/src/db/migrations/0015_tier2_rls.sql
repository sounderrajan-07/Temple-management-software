-- =============================================================================
-- Migration 0015: Tier 2 FORCE ROW LEVEL SECURITY (Final 5 App Tables)
-- =============================================================================
-- Idempotent migration enabling + forcing explicit SELECT/INSERT/UPDATE/DELETE
-- RLS policies on the remaining 5 Tier 2 tables:
--   1. public.notification_logs
--   2. public.admin_notifications
--   3. public.user_notification_prefs
--   4. public.temple_media
--   5. public.coupons
--
-- Brings FORCE RLS coverage to 39 / 47 public tables.
-- Intentionally leaves the 8 global/public catalog tables non-RLS:
--   schema_migrations, subscription_plans, platform_settings,
--   platform_role_permissions, platform_broadcasts, announcements,
--   live_darshan_updates, scheduled_darshan_updates
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. notification_logs (temple_id NOT NULL; devotee booking may INSERT only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_notification_logs_select_rls ON public.notification_logs;
DROP POLICY IF EXISTS p_notification_logs_insert_rls ON public.notification_logs;
DROP POLICY IF EXISTS p_notification_logs_update_rls ON public.notification_logs;
DROP POLICY IF EXISTS p_notification_logs_delete_rls ON public.notification_logs;

CREATE POLICY p_notification_logs_select_rls ON public.notification_logs
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_notification_logs_insert_rls ON public.notification_logs
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') IN ('tenant', 'devotee')
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_notification_logs_update_rls ON public.notification_logs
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
CREATE POLICY p_notification_logs_delete_rls ON public.notification_logs
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');

-- -----------------------------------------------------------------------------
-- 2. admin_notifications (temple_id NOT NULL; platform + owning tenant CRUD)
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_notifications FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_admin_notifications_select_rls ON public.admin_notifications;
DROP POLICY IF EXISTS p_admin_notifications_insert_rls ON public.admin_notifications;
DROP POLICY IF EXISTS p_admin_notifications_update_rls ON public.admin_notifications;
DROP POLICY IF EXISTS p_admin_notifications_delete_rls ON public.admin_notifications;

CREATE POLICY p_admin_notifications_select_rls ON public.admin_notifications
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_admin_notifications_insert_rls ON public.admin_notifications
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_admin_notifications_update_rls ON public.admin_notifications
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
CREATE POLICY p_admin_notifications_delete_rls ON public.admin_notifications
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

-- -----------------------------------------------------------------------------
-- 3. user_notification_prefs (strictly own user_id + platform)
-- -----------------------------------------------------------------------------
ALTER TABLE public.user_notification_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notification_prefs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_user_notification_prefs_select_rls ON public.user_notification_prefs;
DROP POLICY IF EXISTS p_user_notification_prefs_insert_rls ON public.user_notification_prefs;
DROP POLICY IF EXISTS p_user_notification_prefs_update_rls ON public.user_notification_prefs;
DROP POLICY IF EXISTS p_user_notification_prefs_delete_rls ON public.user_notification_prefs;

CREATE POLICY p_user_notification_prefs_select_rls ON public.user_notification_prefs
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );
CREATE POLICY p_user_notification_prefs_insert_rls ON public.user_notification_prefs
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );
CREATE POLICY p_user_notification_prefs_update_rls ON public.user_notification_prefs
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );
CREATE POLICY p_user_notification_prefs_delete_rls ON public.user_notification_prefs
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
  );

-- -----------------------------------------------------------------------------
-- 4. temple_media (public/devotee read for matching temple; writes platform/tenant)
-- -----------------------------------------------------------------------------
ALTER TABLE public.temple_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temple_media FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_temple_media_select_rls ON public.temple_media;
DROP POLICY IF EXISTS p_temple_media_insert_rls ON public.temple_media;
DROP POLICY IF EXISTS p_temple_media_update_rls ON public.temple_media;
DROP POLICY IF EXISTS p_temple_media_delete_rls ON public.temple_media;

CREATE POLICY p_temple_media_select_rls ON public.temple_media
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );
CREATE POLICY p_temple_media_insert_rls ON public.temple_media
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
CREATE POLICY p_temple_media_update_rls ON public.temple_media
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
CREATE POLICY p_temple_media_delete_rls ON public.temple_media
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND temple_id::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

-- -----------------------------------------------------------------------------
-- 5. coupons (platform CRUD; tenant read-only; devotees/public denied)
-- -----------------------------------------------------------------------------
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_coupons_select_rls ON public.coupons;
DROP POLICY IF EXISTS p_coupons_insert_rls ON public.coupons;
DROP POLICY IF EXISTS p_coupons_update_rls ON public.coupons;
DROP POLICY IF EXISTS p_coupons_delete_rls ON public.coupons;

CREATE POLICY p_coupons_select_rls ON public.coupons
  FOR SELECT
  USING (NULLIF(current_setting('app.role_scope', true), '') IN ('platform', 'tenant'));
CREATE POLICY p_coupons_insert_rls ON public.coupons
  FOR INSERT
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_coupons_update_rls ON public.coupons
  FOR UPDATE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform')
  WITH CHECK (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
CREATE POLICY p_coupons_delete_rls ON public.coupons
  FOR DELETE
  USING (NULLIF(current_setting('app.role_scope', true), '') = 'platform');
