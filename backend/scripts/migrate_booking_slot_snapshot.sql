-- ============================================================================
-- Di Sản Sống — Booking Slot Snapshot Migration (PostgreSQL)
-- ============================================================================
-- Run ONCE as the table owner (e.g. `neondb_owner` in Neon SQL Editor)
-- because runtime roles (`oltp_app`, `admin_rw`, `admin_readonly`) intentionally
-- do not have ALTER TABLE ownership privileges.
-- Safe to re-run (idempotent).
-- ============================================================================

BEGIN;

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS slot_date VARCHAR(10);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS slot_start_time VARCHAR(5);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS slot_start_at TIMESTAMPTZ;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS slot_end_at TIMESTAMPTZ;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS checkin_method VARCHAR(20);

UPDATE public.bookings AS b
SET
    slot_date = COALESCE(b.slot_date, s.date),
    slot_start_time = COALESCE(b.slot_start_time, s.start_time),
    slot_start_at = COALESCE(b.slot_start_at, s.start_at),
    slot_end_at = COALESCE(b.slot_end_at, s.end_at)
FROM public.tour_sessions AS s
WHERE s.id = b.session_id
  AND (
      b.slot_date IS NULL
      OR b.slot_start_time IS NULL
      OR b.slot_start_at IS NULL
      OR b.slot_end_at IS NULL
  );

COMMIT;
