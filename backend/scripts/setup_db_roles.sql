-- ============================================================================
-- Di Sản Sống — Stage 1 & Stage 2 PostgreSQL Role & Resource Isolation Script
-- ============================================================================
-- Run as a database superuser / Neon project owner AFTER `init_db()` has
-- created all tables in schema `public`.
--
-- Purpose:
--   1. `oltp_app`       -> Customer & Provider checkout/booking traffic
--                          (strict 5s statement_timeout, higher connection cap)
--   2. `admin_rw`       -> Admin mutations (moderation, refunds, config)
--                          (15s statement_timeout, capped connections so admin
--                          workloads can never starve OLTP checkout)
--   3. `admin_readonly` -> Public Read Replica & Admin OLAP analytics/audit reads
--                          (READ ONLY, 15s statement_timeout, zero write risk)
--
-- IMPORTANT: Replace the placeholder passwords before executing!
-- ============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oltp_app') THEN
        CREATE ROLE oltp_app LOGIN PASSWORD 'CHANGE_ME_OLTP_APP_STRONG_PASS' CONNECTION LIMIT 30;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_rw') THEN
        CREATE ROLE admin_rw LOGIN PASSWORD 'CHANGE_ME_ADMIN_RW_STRONG_PASS' CONNECTION LIMIT 5;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_readonly') THEN
        CREATE ROLE admin_readonly LOGIN PASSWORD 'CHANGE_ME_ADMIN_RO_STRONG_PASS' CONNECTION LIMIT 24;
    END IF;
END
$$;

-- Ensure existing roles have sufficient connection headroom for multi-instance deployments
-- (when using Neon PgBouncer transaction pooler, client connections multiplex cleanly onto backend slots).
ALTER ROLE oltp_app CONNECTION LIMIT 30;
ALTER ROLE admin_rw CONNECTION LIMIT 5;
ALTER ROLE admin_readonly CONNECTION LIMIT 24;

-- Hard role-level guardrails (complemented by per-transaction SET LOCAL statement_timeout)
ALTER ROLE oltp_app SET statement_timeout = '5s';
ALTER ROLE oltp_app SET lock_timeout = '3s';
ALTER ROLE oltp_app SET idle_in_transaction_session_timeout = '15s';

ALTER ROLE admin_rw SET statement_timeout = '15s';
ALTER ROLE admin_rw SET lock_timeout = '5s';
ALTER ROLE admin_rw SET idle_in_transaction_session_timeout = '30s';

ALTER ROLE admin_readonly SET statement_timeout = '15s';
ALTER ROLE admin_readonly SET default_transaction_read_only = on;
ALTER ROLE admin_readonly SET idle_in_transaction_session_timeout = '30s';

-- Schema usage
GRANT USAGE ON SCHEMA public TO oltp_app, admin_rw, admin_readonly;

-- OLTP & Admin RW table privileges
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oltp_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO oltp_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO admin_rw;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO admin_rw;

-- Read-Only role (for DATABASE_READ_URL pointing to a Neon/Postgres Read Replica)
GRANT SELECT ON ALL TABLES IN SCHEMA public TO admin_readonly;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO admin_readonly;

-- Ensure future tables created by migrations inherit the same grants
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO oltp_app, admin_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO oltp_app, admin_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT ON TABLES TO admin_readonly;

-- Protect append-only audit_logs at the privilege layer too (in addition to DB triggers)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM oltp_app, admin_rw, admin_readonly;
