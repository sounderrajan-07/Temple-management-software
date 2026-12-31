-- =============================================================================
-- Migration 0019: FORCE ROW LEVEL SECURITY on 3 tenant-scoped comms tables
-- =============================================================================
-- Enables + forces explicit SELECT/INSERT/UPDATE/DELETE RLS policies on:
--   1. public.announcements (temple_id NOT NULL; public SELECT for temple)
--   2. public.live_darshan_updates (temple_id NOT NULL; public SELECT for temple)
--   3. public.scheduled_darshan_updates (temple_id NOT NULL; tenant/platform ONLY)
--
-- Brings FORCE RLS coverage from 40 / 48 -> 43 / 48 public tables.
-- Only the 5 global/platform catalog & metadata tables remain non-RLS:
--   schema_migrations, subscription_plans, platform_settings,
--   platform_role_permissions, platform_broadcasts
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. announcements (temple_id NOT NULL; public/devotee SELECT for temple)
-- -----------------------------------------------------------------------------
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_announcements_select_rls ON public.announcements;
DROP POLICY IF EXISTS p_announcements_insert_rls ON public.announcements;
DROP POLICY IF EXISTS p_announcements_update_rls ON public.announcements;
DROP POLICY IF EXISTS p_announcements_delete_rls ON public.announcements;

CREATE POLICY p_announcements_select_rls ON public.announcements
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

CREATE POLICY p_announcements_insert_rls ON public.announcements
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_announcements_update_rls ON public.announcements
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_announcements_delete_rls ON public.announcements
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

-- -----------------------------------------------------------------------------
-- 2. live_darshan_updates (temple_id NOT NULL; public/devotee SELECT for temple)
-- -----------------------------------------------------------------------------
ALTER TABLE public.live_darshan_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_darshan_updates FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_live_darshan_updates_select_rls ON public.live_darshan_updates;
DROP POLICY IF EXISTS p_live_darshan_updates_insert_rls ON public.live_darshan_updates;
DROP POLICY IF EXISTS p_live_darshan_updates_update_rls ON public.live_darshan_updates;
DROP POLICY IF EXISTS p_live_darshan_updates_delete_rls ON public.live_darshan_updates;

CREATE POLICY p_live_darshan_updates_select_rls ON public.live_darshan_updates
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

CREATE POLICY p_live_darshan_updates_insert_rls ON public.live_darshan_updates
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_live_darshan_updates_update_rls ON public.live_darshan_updates
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_live_darshan_updates_delete_rls ON public.live_darshan_updates
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

-- -----------------------------------------------------------------------------
-- 3. scheduled_darshan_updates (temple_id NOT NULL; strict tenant/platform ONLY)
-- -----------------------------------------------------------------------------
ALTER TABLE public.scheduled_darshan_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_darshan_updates FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_scheduled_darshan_updates_select_rls ON public.scheduled_darshan_updates;
DROP POLICY IF EXISTS p_scheduled_darshan_updates_insert_rls ON public.scheduled_darshan_updates;
DROP POLICY IF EXISTS p_scheduled_darshan_updates_update_rls ON public.scheduled_darshan_updates;
DROP POLICY IF EXISTS p_scheduled_darshan_updates_delete_rls ON public.scheduled_darshan_updates;

CREATE POLICY p_scheduled_darshan_updates_select_rls ON public.scheduled_darshan_updates
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_scheduled_darshan_updates_insert_rls ON public.scheduled_darshan_updates
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_scheduled_darshan_updates_update_rls ON public.scheduled_darshan_updates
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );

CREATE POLICY p_scheduled_darshan_updates_delete_rls ON public.scheduled_darshan_updates
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
  );
