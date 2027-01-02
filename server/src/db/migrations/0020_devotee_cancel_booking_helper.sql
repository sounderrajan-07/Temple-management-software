-- =============================================================================
-- Migration 0020: Narrow devotee self-service booking cancellation helper
-- =============================================================================
-- Adds 1 narrow SECURITY DEFINER helper (total 15 helpers; FORCE RLS remains
-- 43 / 48 public tables):
--   - public.devotee_cancel_own_booking(p_booking_id INT, p_reason TEXT)
--
-- Financial & tenant safety rules:
--   - Strictly devotee-scoped (app.role_scope = 'devotee'), non-support-grant
--     (app.support_grant_mode <> 'true'), with valid app.current_temple_id and
--     app.current_user_id. Raises 42501 otherwise.
--   - Ownership enforced FOR UPDATE: devotee_user_id = current_user_id OR
--     (devotee_user_id IS NULL AND created_by_user_id = current_user_id).
--     Returns NULL for missing/wrong-user/cross-temple rows (mapped to 404).
--   - bookings has no paid_at / payment_status / amount_paid columns, so ONLY
--     unpaid statuses ('pending', 'waitlist') on non-past dates
--     (booking_date >= CURRENT_DATE) with zero matching ledger_entries
--     (source_type = 'booking' AND source_id = b.id) are self-cancellable.
--     'confirmed' or ledger-linked rows return COUNTER_CANCELLATION_REQUIRED.
--   - Atomically decrements seva_slots.booked_count when cancelling a
--     slot-holding ('pending') booking; never touches ledger_entries.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.devotee_cancel_own_booking(
  p_booking_id INT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_scope TEXT := NULLIF(current_setting('app.role_scope', true), '');
  v_ctx_temple TEXT := NULLIF(current_setting('app.current_temple_id', true), '');
  v_ctx_user TEXT := NULLIF(current_setting('app.current_user_id', true), '');
  v_grant TEXT := COALESCE(NULLIF(current_setting('app.support_grant_mode', true), ''), 'false');
  v_temple_id INT;
  v_user_id INT;
  v_booking public.bookings%ROWTYPE;
  v_updated public.bookings%ROWTYPE;
  v_reason TEXT := NULLIF(LEFT(BTRIM(COALESCE(p_reason, '')), 240), '');
  v_qty INT;
  v_label TEXT;
  v_new_booked INT := NULL;
  v_slot_released BOOLEAN := FALSE;
BEGIN
  IF p_booking_id IS NULL OR p_booking_id <= 0 THEN
    RAISE EXCEPTION 'Invalid booking id' USING ERRCODE = '22023';
  END IF;

  IF v_scope IS DISTINCT FROM 'devotee'
     OR v_grant = 'true'
     OR v_ctx_temple IS NULL
     OR v_ctx_temple !~ '^[0-9]+$'
     OR v_ctx_user IS NULL
     OR v_ctx_user !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Insufficient privilege for devotee booking cancellation' USING ERRCODE = '42501';
  END IF;

  v_temple_id := v_ctx_temple::int;
  v_user_id := v_ctx_user::int;

  SELECT b.*
  INTO v_booking
  FROM public.bookings b
  WHERE b.id = p_booking_id
    AND b.temple_id = v_temple_id
    AND (
      b.devotee_user_id = v_user_id
      OR (b.devotee_user_id IS NULL AND b.created_by_user_id = v_user_id)
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_booking.status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INVALID_STATUS_TRANSITION',
      'error', 'Booking is already cancelled.'
    );
  END IF;

  IF v_booking.status = 'confirmed' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'COUNTER_CANCELLATION_REQUIRED',
      'error', 'Confirmed bookings must be cancelled at the temple counter for refund processing.'
    );
  END IF;

  IF v_booking.status NOT IN ('pending', 'waitlist') THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INVALID_STATUS_TRANSITION',
      'error', 'This booking can no longer be cancelled online.'
    );
  END IF;

  IF v_booking.booking_date IS NOT NULL AND v_booking.booking_date < CURRENT_DATE THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INVALID_STATUS_TRANSITION',
      'error', 'Past bookings cannot be cancelled online.'
    );
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.ledger_entries le
    WHERE le.temple_id = v_temple_id
      AND le.source_type = 'booking'
      AND le.source_id = v_booking.id
  ) THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'COUNTER_CANCELLATION_REQUIRED',
      'error', 'Bookings with ledger entries must be cancelled at the temple counter.'
    );
  END IF;

  IF v_booking.status NOT IN ('cancelled', 'no_show', 'waitlist')
     AND v_booking.service_id IS NOT NULL
     AND v_booking.booking_date IS NOT NULL THEN
    v_qty := GREATEST(1, LEAST(100, COALESCE(v_booking.quantity, 1)));
    v_label := LEFT(COALESCE(NULLIF(BTRIM(v_booking.time_slot), ''), 'default'), 120);

    UPDATE public.seva_slots
    SET booked_count = GREATEST(0, booked_count - v_qty),
        updated_at = NOW()
    WHERE temple_id = v_temple_id
      AND pooja_id = v_booking.service_id
      AND slot_date = v_booking.booking_date
      AND slot_label = v_label
    RETURNING booked_count INTO v_new_booked;

    v_slot_released := (v_new_booked IS NOT NULL);
  END IF;

  UPDATE public.bookings
  SET status = 'cancelled',
      refund_reason = COALESCE(v_reason, refund_reason)
  WHERE id = v_booking.id
    AND temple_id = v_temple_id
  RETURNING * INTO v_updated;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'booking', to_jsonb(v_updated),
    'previous_status', v_booking.status,
    'slot_released', v_slot_released,
    'new_slot_booked_count', v_new_booked
  );
END;
$$;

REVOKE ALL ON FUNCTION public.devotee_cancel_own_booking(INT, TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT EXECUTE ON FUNCTION public.devotee_cancel_own_booking(INT, TEXT) TO app_runtime;
  END IF;
END $$;
