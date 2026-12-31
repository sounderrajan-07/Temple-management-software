-- =============================================================================
-- Migration 0018: seva_slots atomic capacity tracking & bookings SELECT RLS
-- =============================================================================
-- 1. Creates public.seva_slots with FORCE ROW LEVEL SECURITY (40 / 48 tables).
-- 2. Adds 2 narrow SECURITY DEFINER helpers (total 14 helpers):
--      - public.reserve_seva_slot(INT, INT, DATE, TEXT, INT) -> INT
--      - public.release_seva_slot(INT, INT, DATE, TEXT, INT) -> INT
--    Capacity is derived authoritatively inside SQL from
--    temples.temple_settings->'booking_rules'->>'default_slot_capacity'.
-- 3. Backfills active slot-holding bookings (status NOT IN
--    ('cancelled', 'waitlist', 'no_show')) without modifying bookings rows.
-- 4. Tightens p_bookings_select_rls so devotees can only read their own
--    bookings at the PostgreSQL RLS layer (zero temple-wide devotee reads).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.seva_slots (
  id SERIAL PRIMARY KEY,
  temple_id INT NOT NULL REFERENCES public.temples(id) ON DELETE CASCADE,
  pooja_id INT NOT NULL REFERENCES public.poojas_services(id) ON DELETE CASCADE,
  slot_date DATE NOT NULL,
  slot_label VARCHAR(120) NOT NULL,
  capacity INT NOT NULL CHECK (capacity >= 1),
  booked_count INT NOT NULL DEFAULT 0 CHECK (booked_count >= 0 AND booked_count <= capacity),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT seva_slots_unique_key UNIQUE (temple_id, pooja_id, slot_date, slot_label)
);

CREATE INDEX IF NOT EXISTS idx_seva_slots_temple_date
  ON public.seva_slots (temple_id, slot_date);

-- FORCE ROW LEVEL SECURITY on seva_slots (40 / 48 public tables).
ALTER TABLE public.seva_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seva_slots FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_seva_slots_select_rls ON public.seva_slots;
DROP POLICY IF EXISTS p_seva_slots_insert_rls ON public.seva_slots;
DROP POLICY IF EXISTS p_seva_slots_update_rls ON public.seva_slots;
DROP POLICY IF EXISTS p_seva_slots_delete_rls ON public.seva_slots;

CREATE POLICY p_seva_slots_select_rls ON public.seva_slots
  FOR SELECT
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'platform'
    OR (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
  );

CREATE POLICY p_seva_slots_insert_rls ON public.seva_slots
  FOR INSERT
  WITH CHECK (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );

CREATE POLICY p_seva_slots_update_rls ON public.seva_slots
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

CREATE POLICY p_seva_slots_delete_rls ON public.seva_slots
  FOR DELETE
  USING (
    NULLIF(current_setting('app.role_scope', true), '') = 'tenant'
    AND (temple_id)::text = NULLIF(current_setting('app.current_temple_id', true), '')
    AND COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false') <> 'true'
  );

-- Narrow SECURITY DEFINER helper: atomically reserves slot capacity.
-- Returns the new booked_count on success, or NULL if capacity is exhausted.
CREATE OR REPLACE FUNCTION public.reserve_seva_slot(
  p_temple_id INT,
  p_pooja_id INT,
  p_slot_date DATE,
  p_slot_label TEXT,
  p_quantity INT
)
RETURNS INT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_scope TEXT := NULLIF(current_setting('app.role_scope', true), '');
  v_ctx_temple TEXT := NULLIF(current_setting('app.current_temple_id', true), '');
  v_grant TEXT := COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false');
  v_label TEXT := COALESCE(NULLIF(BTRIM(p_slot_label), ''), 'default');
  v_cap INT;
  v_row_id INT;
  v_booked INT;
  v_cur_cap INT;
  v_new_booked INT;
BEGIN
  IF p_temple_id IS NULL OR p_temple_id <= 0
     OR p_pooja_id IS NULL OR p_pooja_id <= 0
     OR p_slot_date IS NULL
     OR p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100
     OR char_length(v_label) > 120 THEN
    RAISE EXCEPTION 'Invalid seva slot reservation parameters' USING ERRCODE = '22023';
  END IF;

  IF v_scope NOT IN ('tenant', 'devotee')
     OR v_ctx_temple IS DISTINCT FROM p_temple_id::text
     OR v_grant = 'true' THEN
    RAISE EXCEPTION 'Insufficient privilege for seva slot reservation' USING ERRCODE = '42501';
  END IF;

  -- Verify pooja belongs to the target temple (prevents cross-temple slot creation).
  IF NOT EXISTS (
    SELECT 1 FROM public.poojas_services
    WHERE id = p_pooja_id AND temple_id = p_temple_id AND is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Pooja service not found for temple' USING ERRCODE = '22023';
  END IF;

  -- Derive authoritative capacity from temple booking_rules (never trust caller).
  SELECT GREATEST(
    1,
    COALESCE(
      CASE
        WHEN (t.temple_settings->'booking_rules'->>'default_slot_capacity') ~ '^[0-9]+$'
        THEN (t.temple_settings->'booking_rules'->>'default_slot_capacity')::int
        ELSE NULL
      END,
      10
    )
  )
  INTO v_cap
  FROM public.temples t
  WHERE t.id = p_temple_id;

  IF v_cap IS NULL THEN
    RAISE EXCEPTION 'Temple not found' USING ERRCODE = '22023';
  END IF;

  -- Upsert + row lock to serialize concurrent slot reservations atomically.
  INSERT INTO public.seva_slots (temple_id, pooja_id, slot_date, slot_label, capacity, booked_count)
  VALUES (p_temple_id, p_pooja_id, p_slot_date, v_label, v_cap, 0)
  ON CONFLICT (temple_id, pooja_id, slot_date, slot_label) DO NOTHING;

  SELECT id, booked_count, capacity
  INTO v_row_id, v_booked, v_cur_cap
  FROM public.seva_slots
  WHERE temple_id = p_temple_id
    AND pooja_id = p_pooja_id
    AND slot_date = p_slot_date
    AND slot_label = v_label
  FOR UPDATE;

  -- Sync capacity upward/downward safely without shrinking below already-booked count.
  v_cur_cap := GREATEST(v_booked, v_cap);

  IF v_booked + p_quantity > v_cur_cap THEN
    RETURN NULL;
  END IF;

  UPDATE public.seva_slots
  SET booked_count = v_booked + p_quantity,
      capacity = v_cur_cap,
      updated_at = NOW()
  WHERE id = v_row_id
  RETURNING booked_count INTO v_new_booked;

  RETURN v_new_booked;
END;
$$;

-- Narrow SECURITY DEFINER helper: tenant-only slot release on cancellation/no_show/waitlist.
CREATE OR REPLACE FUNCTION public.release_seva_slot(
  p_temple_id INT,
  p_pooja_id INT,
  p_slot_date DATE,
  p_slot_label TEXT,
  p_quantity INT
)
RETURNS INT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_scope TEXT := NULLIF(current_setting('app.role_scope', true), '');
  v_ctx_temple TEXT := NULLIF(current_setting('app.current_temple_id', true), '');
  v_grant TEXT := COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false');
  v_label TEXT := COALESCE(NULLIF(BTRIM(p_slot_label), ''), 'default');
  v_new_booked INT;
BEGIN
  IF p_temple_id IS NULL OR p_temple_id <= 0
     OR p_pooja_id IS NULL OR p_pooja_id <= 0
     OR p_slot_date IS NULL
     OR p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100
     OR char_length(v_label) > 120 THEN
    RAISE EXCEPTION 'Invalid seva slot release parameters' USING ERRCODE = '22023';
  END IF;

  IF v_scope IS DISTINCT FROM 'tenant'
     OR v_ctx_temple IS DISTINCT FROM p_temple_id::text
     OR v_grant = 'true' THEN
    RAISE EXCEPTION 'Insufficient privilege for seva slot release' USING ERRCODE = '42501';
  END IF;

  UPDATE public.seva_slots
  SET booked_count = GREATEST(0, booked_count - p_quantity),
      updated_at = NOW()
  WHERE temple_id = p_temple_id
    AND pooja_id = p_pooja_id
    AND slot_date = p_slot_date
    AND slot_label = v_label
  RETURNING booked_count INTO v_new_booked;

  RETURN v_new_booked;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_seva_slot(INT, INT, DATE, TEXT, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_seva_slot(INT, INT, DATE, TEXT, INT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.reserve_seva_slot(INT, INT, DATE, TEXT, INT) TO app_runtime;
    GRANT EXECUTE ON FUNCTION public.release_seva_slot(INT, INT, DATE, TEXT, INT) TO app_runtime;
  END IF;
END $$;

-- Safe idempotent backfill of existing active bookings into seva_slots.
INSERT INTO public.seva_slots (temple_id, pooja_id, slot_date, slot_label, capacity, booked_count)
SELECT
  b.temple_id,
  b.service_id,
  b.booking_date,
  LEFT(COALESCE(NULLIF(BTRIM(b.time_slot), ''), 'default'), 120) AS slot_label,
  GREATEST(
    COALESCE(
      CASE
        WHEN (t.temple_settings->'booking_rules'->>'default_slot_capacity') ~ '^[0-9]+$'
        THEN (t.temple_settings->'booking_rules'->>'default_slot_capacity')::int
        ELSE NULL
      END,
      10
    ),
    SUM(b.quantity)::int
  ) AS capacity,
  SUM(b.quantity)::int AS booked_count
FROM public.bookings b
JOIN public.temples t ON t.id = b.temple_id
JOIN public.poojas_services ps ON ps.id = b.service_id AND ps.temple_id = b.temple_id
WHERE b.service_id IS NOT NULL
  AND b.status NOT IN ('cancelled', 'waitlist', 'no_show')
GROUP BY
  b.temple_id,
  b.service_id,
  b.booking_date,
  LEFT(COALESCE(NULLIF(BTRIM(b.time_slot), ''), 'default'), 120),
  t.temple_settings
ON CONFLICT (temple_id, pooja_id, slot_date, slot_label) DO UPDATE
SET booked_count = GREATEST(public.seva_slots.booked_count, EXCLUDED.booked_count),
    capacity = GREATEST(public.seva_slots.capacity, EXCLUDED.capacity),
    updated_at = NOW();

-- Tighten p_bookings_select_rls: devotees can ONLY read their own bookings.
-- Capacity checks now run via public.reserve_seva_slot(...), removing the
-- previous reason for temple-wide devotee SELECT on bookings.
DROP POLICY IF EXISTS p_bookings_select_rls ON public.bookings;
CREATE POLICY p_bookings_select_rls ON public.bookings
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
      AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
      AND (
        devotee_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
        OR (
          devotee_user_id IS NULL
          AND created_by_user_id::text = NULLIF(current_setting('app.current_user_id', true), '')
        )
      )
    )
  );
