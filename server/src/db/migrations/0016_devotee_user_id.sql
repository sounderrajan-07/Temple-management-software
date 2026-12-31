-- =============================================================================
-- Migration 0016: Nullable devotee_user_id ownership on bookings & donations
-- =============================================================================
-- Adds explicit user ownership (public.users.id) to bookings and donations so
-- devotee portal ownership checks prefer verified user IDs over shared/recycled
-- phone/email strings, without running ambiguous backfills.
--
-- Also hardens:
--   1. p_bookings_insert_rls: prevents role_scope = 'devotee' from spoofing
--      another user's devotee_user_id at the PostgreSQL RLS layer.
--   2. p_donations_select_rls: restricts owned donations (devotee_user_id NOT
--      NULL) from other devotees at the DB layer while keeping opt-in donor
--      wall rows and legacy NULL-owner rows readable for route-level fallback.
--
-- Note on p_bookings_select_rls: intentionally kept temple-scoped so
-- POST /bookings slot-capacity SUM(quantity) under role_scope = 'devotee'
-- continues to count all non-cancelled bookings accurately until seva_slots
-- lands in a later migration.
-- =============================================================================

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS devotee_user_id INT REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.donations
  ADD COLUMN IF NOT EXISTS devotee_user_id INT REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_temple_devotee_user
  ON public.bookings (temple_id, devotee_user_id)
  WHERE devotee_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_donations_temple_devotee_user
  ON public.donations (temple_id, devotee_user_id)
  WHERE devotee_user_id IS NOT NULL;

-- Strictly unambiguous idempotent backfill: only bookings whose
-- created_by_user_id belongs to a role = 'devotee' user in the same temple.
-- Ambiguous phone/email matches are intentionally left NULL.
UPDATE public.bookings b
SET devotee_user_id = b.created_by_user_id
FROM public.users u
WHERE b.devotee_user_id IS NULL
  AND b.created_by_user_id IS NOT NULL
  AND u.id = b.created_by_user_id
  AND u.role = 'devotee'
  AND u.temple_id = b.temple_id;

-- Harden bookings INSERT policy against devotee_user_id spoofing.
DROP POLICY IF EXISTS p_bookings_insert_rls ON public.bookings;
CREATE POLICY p_bookings_insert_rls ON public.bookings
  FOR INSERT
  WITH CHECK (
    (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
    AND (
      NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
      OR (
        NULLIF(current_setting('app.role_scope', true), '') = 'devotee'
        AND (
          devotee_user_id IS NULL
          OR devotee_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
        )
      )
    )
  );

-- Tighten donations SELECT policy so owned (devotee_user_id IS NOT NULL)
-- non-donor-wall rows are isolated to the owning devotee even at the DB layer.
-- Preserves:
--   - platform & owning tenant full temple reads
--   - public opt-in donor wall (show_on_donor_wall = TRUE AND is_anonymous = FALSE)
--   - legacy staff-entered rows (devotee_user_id IS NULL) for GET /devotee/home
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
        OR (show_on_donor_wall = TRUE AND is_anonymous = FALSE)
        OR devotee_user_id IS NULL
      )
    )
  );
