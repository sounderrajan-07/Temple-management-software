-- =============================================================================
-- Migration 0017: Donations status lifecycle & pending devotee initiation RLS
-- =============================================================================
-- Adds explicit payment lifecycle columns to public.donations:
--   - status VARCHAR(32) NOT NULL DEFAULT 'completed' with CHECK constraint
--   - payment_expires_at TIMESTAMPTZ (nullable; set on online pending initiate)
--   - paid_at TIMESTAMPTZ (nullable; set on confirmation)
--   - payment_reference VARCHAR(128) (nullable; bank/UPI/gateway ref only)
--
-- Also hardens donations RLS policies:
--   - p_donations_select_rls: donor-wall branch requires status = 'completed'
--     so pending/failed/cancelled offerings never appear publicly.
--   - p_donations_insert_rls: adds narrow devotee branch requiring
--     devotee_user_id = current_user_id, status = 'pending', paid_at IS NULL,
--     matching temple_id, and support_grant_mode <> 'true'.
--   - p_donations_update_rls / p_donations_delete_rls: remain strictly
--     tenant-only + matching temple_id + support_grant_mode <> 'true'.
-- =============================================================================

ALTER TABLE public.donations
  ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'completed';

ALTER TABLE public.donations
  ADD COLUMN IF NOT EXISTS payment_expires_at TIMESTAMPTZ;

ALTER TABLE public.donations
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

ALTER TABLE public.donations
  ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(128);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.donations'::regclass
      AND conname = 'donations_status_check'
  ) THEN
    ALTER TABLE public.donations
      ADD CONSTRAINT donations_status_check
      CHECK (
        (status)::text = ANY (
          ARRAY[
            'pending'::character varying,
            'completed'::character varying,
            'failed'::character varying,
            'cancelled'::character varying,
            'refunded'::character varying
          ]::text[]
        )
      );
  END IF;
END $$;

-- Safe backfill for pre-0017 completed counter offerings.
UPDATE public.donations
SET paid_at = created_at
WHERE status = 'completed'
  AND paid_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_donations_temple_status
  ON public.donations (temple_id, status, created_at DESC);

-- Tighten donations SELECT: opt-in donor wall strictly requires status = 'completed'.
-- Preserves:
--   - platform & owning tenant full temple reads
--   - devotee reading own rows regardless of status (including pending)
--   - legacy staff-entered rows (devotee_user_id IS NULL) for GET /devotee/home fallback
DROP POLICY IF EXISTS p_donations_select_rls ON public.donations;
CREATE POLICY p_donations_select_rls ON public.donations
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    )
    OR (
      NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
      AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
      AND (
        devotee_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
        OR (status = 'completed' AND show_on_donor_wall = TRUE AND is_anonymous = FALSE)
        OR devotee_user_id IS NULL
      )
    )
  );

-- Narrow devotee INSERT branch: devotees can ONLY initiate pending unpaid rows for themselves.
DROP POLICY IF EXISTS p_donations_insert_rls ON public.donations;
CREATE POLICY p_donations_insert_rls ON public.donations
  FOR INSERT
  WITH CHECK (
    (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
    AND (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      OR (
        NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
        AND devotee_user_id IS NOT NULL
        AND devotee_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
        AND status = 'pending'
        AND paid_at IS NULL
      )
    )
  );

-- Explicitly reaffirm tenant-only UPDATE / DELETE locks.
DROP POLICY IF EXISTS p_donations_update_rls ON public.donations;
CREATE POLICY p_donations_update_rls ON public.donations
  FOR UPDATE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  )
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );

DROP POLICY IF EXISTS p_donations_delete_rls ON public.donations;
CREATE POLICY p_donations_delete_rls ON public.donations
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );
