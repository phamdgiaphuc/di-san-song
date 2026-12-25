-- ============================================================================
-- Di Sản Sống — Encrypted PII Column Widening & Performance Indexes (PostgreSQL)
-- ============================================================================
-- Run ONCE as the table owner (e.g. `neondb_owner` in Neon SQL Editor)
-- because runtime roles (`oltp_app`, `admin_rw`, `admin_readonly`) intentionally
-- do not have ALTER TABLE / CREATE INDEX ownership privileges.
-- Safe to re-run (idempotent).
-- ============================================================================

BEGIN;

-- 1. Widen encrypted PII & MFA columns to VARCHAR(255) for AES-256-GCM payloads (enc:v1:...)
ALTER TABLE public.users ALTER COLUMN cccd TYPE VARCHAR(255);
ALTER TABLE public.users ALTER COLUMN mfa_secret TYPE VARCHAR(255);
ALTER TABLE public.bookings ALTER COLUMN visitor_cccd TYPE VARCHAR(255);
ALTER TABLE public.providers ALTER COLUMN bank_account TYPE VARCHAR(255);

-- 2. Stage 1 & P1 composite performance indexes (mirrors PERF_INDEX_DDL in src/common/db.py)
CREATE INDEX IF NOT EXISTS ix_bookings_provider_created ON public.bookings (provider_id, created_at);
CREATE INDEX IF NOT EXISTS ix_bookings_user_created ON public.bookings (user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_bookings_status_hold ON public.bookings (status, hold_expires_at);
CREATE INDEX IF NOT EXISTS ix_bookings_status_updated ON public.bookings (status, updated_at);
CREATE INDEX IF NOT EXISTS ix_bookings_tour_id ON public.bookings (tour_id);
CREATE INDEX IF NOT EXISTS ix_tour_sessions_tour_date ON public.tour_sessions (tour_id, date, start_time);
CREATE INDEX IF NOT EXISTS ix_tour_sessions_status_start ON public.tour_sessions (status, start_at);
CREATE INDEX IF NOT EXISTS ix_tours_status_active_provider ON public.tours (status, is_active, provider_id);
CREATE INDEX IF NOT EXISTS ix_tours_status_autodelete ON public.tours (status, auto_delete_at);
CREATE INDEX IF NOT EXISTS ix_audit_logs_entity_created ON public.audit_logs (entity_type, entity_id, created_at);
CREATE INDEX IF NOT EXISTS ix_audit_logs_action_id ON public.audit_logs (action, id);
CREATE INDEX IF NOT EXISTS ix_payments_booking_created ON public.payments (booking_id, created_at);
CREATE INDEX IF NOT EXISTS ix_refunds_booking_created ON public.refunds (booking_id, created_at);
CREATE INDEX IF NOT EXISTS ix_reviews_created_at ON public.reviews (created_at);
CREATE INDEX IF NOT EXISTS ix_outbox_events_pending ON public.outbox_events (published_at, retry_count, created_at);
CREATE INDEX IF NOT EXISTS ix_ai_usage_user_created ON public.ai_usage (user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_bookings_user_status_hold ON public.bookings (user_id, status, hold_expires_at);
CREATE INDEX IF NOT EXISTS ix_bookings_session_status ON public.bookings (session_id, status);
CREATE INDEX IF NOT EXISTS ix_tour_sessions_status_end ON public.tour_sessions (status, end_at);
CREATE INDEX IF NOT EXISTS ix_interactions_user_created ON public.interactions (user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_reviews_tour_created ON public.reviews (tour_id, created_at);
CREATE INDEX IF NOT EXISTS ix_reviews_provider_created ON public.reviews (provider_id, created_at);

-- 3. Best-effort pgvector HNSW ANN index (skipped cleanly if pgvector/embedding_vec is unavailable)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'tour_embeddings'
          AND column_name = 'embedding_vec'
    ) THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS ix_tour_embeddings_vec_hnsw ON public.tour_embeddings USING hnsw (embedding_vec vector_cosine_ops)';
    ELSE
        RAISE NOTICE 'Skipping ix_tour_embeddings_vec_hnsw: public.tour_embeddings.embedding_vec does not exist';
    END IF;
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'Skipping ix_tour_embeddings_vec_hnsw: %', SQLERRM;
END
$$;

COMMIT;
