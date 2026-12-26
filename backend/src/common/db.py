import asyncio
from collections.abc import AsyncGenerator
import logging
import threading
from typing import Any
from urllib.parse import urlparse
from weakref import WeakKeyDictionary

import anyio
from sqlalchemy import create_engine, event, inspect as sa_inspect, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .cache import (
    ADMIN_ANALYTICS_NS,
    PUBLIC_CATALOG_NS,
    PUBLIC_SLOTS_NS,
    SYSTEM_CONFIG_NS,
    cache_store,
)
from .config import get_settings
from .telemetry import instrument_sqlalchemy_engine, mark_db_route

logger = logging.getLogger("disansong.db")

_OWNER_MIGRATION_SCRIPT = "backend/scripts/migrate_pii_and_perf_indexes.sql"


def _is_insufficient_privilege(exc: Exception) -> bool:
    orig = getattr(exc, "orig", exc)
    if getattr(orig, "sqlstate", None) == "42501" or getattr(orig, "pgcode", None) == "42501":
        return True
    if type(orig).__name__ == "InsufficientPrivilege":
        return True
    msg = str(orig).lower()
    return "must be owner of" in msg or "permission denied" in msg

PUBLIC_CATALOG_TABLES = frozenset(
    {"providers", "tours", "reviews", "weekly_rankings", "categories"}
)
TOUR_SESSION_STRUCTURAL_ATTRS = (
    "capacity",
    "date",
    "start_time",
    "start_at",
    "end_at",
    "is_locked",
    "status",
)
ADMIN_ANALYTICS_TABLES = frozenset(
    {
        "bookings",
        "providers",
        "tours",
        "tour_sessions",
        "reviews",
        "payments",
        "refunds",
        "system_config",
        "refund_policies",
        "users",
        "tour_revisions",
        "weekly_rankings",
    }
)

# Stage 1 composite performance indexes (idempotently ensured on SQLite & PostgreSQL)
PERF_INDEX_DDL: tuple[str, ...] = (
    "CREATE INDEX IF NOT EXISTS ix_bookings_provider_created ON bookings (provider_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_user_created ON bookings (user_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_status_hold ON bookings (status, hold_expires_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_status_updated ON bookings (status, updated_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_tour_id ON bookings (tour_id)",
    "CREATE INDEX IF NOT EXISTS ix_tour_sessions_tour_date ON tour_sessions (tour_id, date, start_time)",
    "CREATE INDEX IF NOT EXISTS ix_tour_sessions_status_start ON tour_sessions (status, start_at)",
    "CREATE INDEX IF NOT EXISTS ix_tours_status_active_provider ON tours (status, is_active, provider_id)",
    "CREATE INDEX IF NOT EXISTS ix_tours_status_autodelete ON tours (status, auto_delete_at)",
    "CREATE INDEX IF NOT EXISTS ix_audit_logs_entity_created ON audit_logs (entity_type, entity_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_audit_logs_action_id ON audit_logs (action, id)",
    "CREATE INDEX IF NOT EXISTS ix_payments_booking_created ON payments (booking_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_refunds_booking_created ON refunds (booking_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_reviews_created_at ON reviews (created_at)",
    # P1 composite performance indexes for skewed user traffic & background jobs
    "CREATE INDEX IF NOT EXISTS ix_outbox_events_pending ON outbox_events (published_at, retry_count, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_ai_usage_user_created ON ai_usage (user_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_user_status_hold ON bookings (user_id, status, hold_expires_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_session_status ON bookings (session_id, status)",
    "CREATE INDEX IF NOT EXISTS ix_tour_sessions_status_end ON tour_sessions (status, end_at)",
    "CREATE INDEX IF NOT EXISTS ix_interactions_user_created ON interactions (user_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_reviews_tour_created ON reviews (tour_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_reviews_provider_created ON reviews (provider_id, created_at)",
)


class Base(DeclarativeBase):
    pass


def _normalize_db_url(raw_url: str) -> str:
    # Neon/other Postgres URLs arrive as postgresql:// or postgres://; pin the
    # psycopg3 dialect explicitly so it does not fall back to (absent) psycopg2.
    if raw_url.startswith("postgres://"):
        return "postgresql+psycopg://" + raw_url[len("postgres://") :]
    if raw_url.startswith("postgresql://"):
        return "postgresql+psycopg://" + raw_url[len("postgresql://") :]
    return raw_url


def create_db_engine(
    database_url: str | None = None,
    *,
    pool_size: int | None = None,
    max_overflow: int | None = None,
    pool_timeout: float | None = None,
    statement_timeout_ms: int | None = None,
    role_label: str = "oltp",
):
    settings = get_settings()
    url = _normalize_db_url(database_url or settings.DATABASE_URL)
    connect_args: dict[str, Any] = {}
    engine_kwargs: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    elif url.startswith("postgresql"):
        # Pooled (PgBouncer/Neon) connections can go stale between serverless
        # invocations: validate on checkout and recycle aggressively. Separate
        # pools per role (OLTP / Read Replica / Admin) prevent heavy queries
        # from starving customer/provider checkout capacity.
        eff_pool = pool_size if pool_size is not None else settings.DB_OLTP_POOL_SIZE
        eff_overflow = max_overflow if max_overflow is not None else settings.DB_OLTP_MAX_OVERFLOW
        eff_timeout = float(
            pool_timeout if pool_timeout is not None else settings.DB_POOL_TIMEOUT_SECONDS
        )
        engine_kwargs = {
            "pool_pre_ping": True,
            "pool_recycle": 240,
            "pool_size": eff_pool,
            "max_overflow": eff_overflow,
            "pool_timeout": eff_timeout,
        }
    eng = create_engine(url, connect_args=connect_args, future=True, **engine_kwargs)

    if url.startswith("sqlite"):

        @event.listens_for(eng, "connect")
        def _set_sqlite_pragmas(dbapi_conn, _connection_record) -> None:
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA busy_timeout=5000;")
            cursor.close()

    elif url.startswith("postgresql") and statement_timeout_ms and statement_timeout_ms > 0:
        timeout_ms = int(statement_timeout_ms)

        @event.listens_for(eng, "begin")
        def _set_pg_statement_timeout(conn) -> None:
            # SET LOCAL is safe with PgBouncer/Neon transaction pooling and auto-resets on commit/rollback.
            try:
                conn.exec_driver_sql(f"SET LOCAL statement_timeout = {timeout_ms}")
            except Exception as exc:
                logger.debug("statement_timeout skipped (%s): %s", role_label, exc)

    instrument_sqlalchemy_engine(eng, role_label=role_label)
    return eng


def _build_session_factory(target_engine):
    return sessionmaker(
        bind=target_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


def _init_primary_engine():
    settings = get_settings()
    primary_url = _normalize_db_url(settings.DATABASE_URL)
    return create_db_engine(
        primary_url,
        pool_size=settings.DB_OLTP_POOL_SIZE,
        max_overflow=settings.DB_OLTP_MAX_OVERFLOW,
        statement_timeout_ms=settings.DB_OLTP_STATEMENT_TIMEOUT_MS,
        role_label="oltp",
    )


_pool_init_lock = threading.Lock()
# Primary OLTP engine is needed immediately; Read/Admin pools are created lazily on first use
# so serverless Public API invocations never allocate an unused Admin DB pool on cold start.
engine = _init_primary_engine()
read_engine = None
admin_engine = None
SessionLocal = _build_session_factory(engine)
ReadSessionLocal = None
AdminSessionLocal = None


def _ensure_read_session_factory():
    global read_engine, ReadSessionLocal
    if ReadSessionLocal is not None:
        return ReadSessionLocal
    settings = get_settings()
    read_raw = settings.DATABASE_READ_URL.strip()
    if not read_raw and engine.dialect.name != "postgresql":
        return None
    with _pool_init_lock:
        if ReadSessionLocal is not None:
            return ReadSessionLocal
        if read_raw:
            read_engine = create_db_engine(
                _normalize_db_url(read_raw),
                pool_size=settings.DB_READ_POOL_SIZE,
                max_overflow=settings.DB_READ_MAX_OVERFLOW,
                statement_timeout_ms=settings.DB_READ_STATEMENT_TIMEOUT_MS,
                role_label="read_replica",
            )
        elif engine.dialect.name == "postgresql":
            read_engine = create_db_engine(
                _normalize_db_url(engine.url.render_as_string(hide_password=False)),
                pool_size=settings.DB_READ_POOL_SIZE,
                max_overflow=settings.DB_READ_MAX_OVERFLOW,
                statement_timeout_ms=settings.DB_READ_STATEMENT_TIMEOUT_MS,
                role_label="read_pool",
            )
        if read_engine is not None:
            ReadSessionLocal = _build_session_factory(read_engine)
        return ReadSessionLocal


def _ensure_admin_session_factory():
    global admin_engine, AdminSessionLocal
    if AdminSessionLocal is not None:
        return AdminSessionLocal
    settings = get_settings()
    admin_raw = settings.DATABASE_ADMIN_URL.strip()
    if not admin_raw and engine.dialect.name != "postgresql":
        return None
    with _pool_init_lock:
        if AdminSessionLocal is not None:
            return AdminSessionLocal
        if admin_raw:
            admin_engine = create_db_engine(
                _normalize_db_url(admin_raw),
                pool_size=settings.DB_ADMIN_POOL_SIZE,
                max_overflow=settings.DB_ADMIN_MAX_OVERFLOW,
                statement_timeout_ms=settings.DB_ADMIN_STATEMENT_TIMEOUT_MS,
                role_label="admin_role",
            )
        elif engine.dialect.name == "postgresql":
            admin_engine = create_db_engine(
                _normalize_db_url(engine.url.render_as_string(hide_password=False)),
                pool_size=settings.DB_ADMIN_POOL_SIZE,
                max_overflow=settings.DB_ADMIN_MAX_OVERFLOW,
                statement_timeout_ms=settings.DB_ADMIN_STATEMENT_TIMEOUT_MS,
                role_label="admin_pool",
            )
        if admin_engine is not None:
            AdminSessionLocal = _build_session_factory(admin_engine)
        return AdminSessionLocal


# ---- Automatic Commit-Aware Cache Invalidation (ORM + Core bulk SQL) ----
@event.listens_for(Session, "before_flush")
def _track_orm_dirty_tables(session: Session, _flush_context, _instances) -> None:
    dirty = session.info.setdefault("_dirty_tables", set())
    catalog_dirty = bool(session.info.get("_catalog_dirty", False))
    slots_dirty = bool(session.info.get("_slots_dirty", False))

    for obj in session.new:
        tname = getattr(obj, "__tablename__", None)
        if not tname:
            continue
        dirty.add(tname)
        if tname in PUBLIC_CATALOG_TABLES or tname == "tour_sessions":
            catalog_dirty = True
        if tname == "tour_sessions":
            slots_dirty = True

    for obj in session.deleted:
        tname = getattr(obj, "__tablename__", None)
        if not tname:
            continue
        dirty.add(tname)
        if tname in PUBLIC_CATALOG_TABLES or tname in ("users", "tour_sessions"):
            catalog_dirty = True
        if tname == "tour_sessions":
            slots_dirty = True

    for obj in session.dirty:
        tname = getattr(obj, "__tablename__", None)
        if not tname:
            continue
        dirty.add(tname)
        if tname in PUBLIC_CATALOG_TABLES:
            catalog_dirty = True
        elif tname == "users":
            state = sa_inspect(obj)
            if (
                state.attrs["status"].history.has_changes()
                or state.attrs["deleted_at"].history.has_changes()
            ):
                catalog_dirty = True
        elif tname == "tour_sessions":
            slots_dirty = True
            state = sa_inspect(obj)
            if any(
                state.attrs[attr].history.has_changes()
                for attr in TOUR_SESSION_STRUCTURAL_ATTRS
            ):
                catalog_dirty = True

    if catalog_dirty:
        session.info["_catalog_dirty"] = True
    if slots_dirty:
        session.info["_slots_dirty"] = True


@event.listens_for(Session, "do_orm_execute")
def _track_core_write_tables(execute_state) -> None:
    if execute_state.is_update or execute_state.is_delete or execute_state.is_insert:
        stmt = execute_state.statement
        tbl = getattr(stmt, "table", None)
        tname = getattr(tbl, "name", None) if tbl is not None else None
        if not tname:
            return
        sess_info = execute_state.session.info
        sess_info.setdefault("_dirty_tables", set()).add(tname)
        if tname in PUBLIC_CATALOG_TABLES:
            sess_info["_catalog_dirty"] = True
        elif tname == "tour_sessions":
            sess_info["_slots_dirty"] = True
            if not (
                execute_state.is_update
                and execute_state.execution_options.get("skip_catalog_invalidation")
            ):
                sess_info["_catalog_dirty"] = True
        elif tname == "users" and not execute_state.execution_options.get(
            "skip_catalog_invalidation"
        ):
            if execute_state.is_delete:
                sess_info["_catalog_dirty"] = True


@event.listens_for(Session, "after_commit")
def _invalidate_caches_on_commit(session: Session) -> None:
    dirty: set[str] | None = session.info.pop("_dirty_tables", None)
    catalog_dirty: bool = bool(session.info.pop("_catalog_dirty", False))
    slots_dirty: bool = bool(session.info.pop("_slots_dirty", False))
    session.info.pop("_config_dirty", None)
    if catalog_dirty:
        cache_store.invalidate_namespace(PUBLIC_CATALOG_NS)
        cache_store.invalidate_namespace(PUBLIC_SLOTS_NS)
    elif slots_dirty:
        cache_store.invalidate_namespace(PUBLIC_SLOTS_NS)
    if dirty and "system_config" in dirty:
        cache_store.invalidate_namespace(SYSTEM_CONFIG_NS)
    if dirty and (dirty & ADMIN_ANALYTICS_TABLES):
        cache_store.invalidate_namespace(ADMIN_ANALYTICS_NS)


@event.listens_for(Session, "after_rollback")
def _clear_dirty_tables_on_rollback(session: Session) -> None:
    session.info.pop("_dirty_tables", None)
    session.info.pop("_catalog_dirty", None)
    session.info.pop("_slots_dirty", None)
    session.info.pop("_config_dirty", None)


_CLOSE_LIMITERS: WeakKeyDictionary[asyncio.AbstractEventLoop, anyio.CapacityLimiter] = (
    WeakKeyDictionary()
)


def _get_close_limiter() -> anyio.CapacityLimiter:
    loop = asyncio.get_running_loop()
    limiter = _CLOSE_LIMITERS.get(loop)
    if limiter is None:
        limiter = anyio.CapacityLimiter(32)
        _CLOSE_LIMITERS[loop] = limiter
    return limiter


async def _aclose_session(db: Session) -> None:
    if db.in_transaction():
        await anyio.to_thread.run_sync(db.close, limiter=_get_close_limiter())
    else:
        db.close()


def open_oltp_session(*, mark_route: bool = True) -> Session:
    if mark_route:
        mark_db_route("primary")
    return SessionLocal()


def open_read_session(*, mark_route: bool = True) -> Session:
    read_factory = _ensure_read_session_factory()
    if read_factory is not None:
        if mark_route:
            mark_db_route("replica" if get_settings().DATABASE_READ_URL.strip() else "read_pool")
        return read_factory()
    if mark_route:
        mark_db_route("primary")
    return SessionLocal()


def open_admin_session(*, mark_route: bool = True) -> Session:
    admin_factory = _ensure_admin_session_factory()
    if admin_factory is not None:
        if mark_route:
            mark_db_route("admin_role" if get_settings().DATABASE_ADMIN_URL.strip() else "admin_pool")
        return admin_factory()
    if mark_route:
        mark_db_route("primary")
    return SessionLocal()


async def get_db() -> AsyncGenerator[Session, None]:
    """Primary OLTP Read/Write session (Customer/Provider transactions & strong-consistency auth)."""
    db = open_oltp_session()
    try:
        yield db
    finally:
        await _aclose_session(db)


async def get_read_db() -> AsyncGenerator[Session, None]:
    """Read-only session routed to DATABASE_READ_URL Read Replica (Stage 2) or isolated Read pool (Stage 1)."""
    db = open_read_session()
    try:
        yield db
    finally:
        await _aclose_session(db)


async def get_admin_db() -> AsyncGenerator[Session, None]:
    """Admin Read/Write session routed to DATABASE_ADMIN_URL or isolated Admin pool (Stage 1)."""
    db = open_admin_session()
    try:
        yield db
    finally:
        await _aclose_session(db)


def get_db_topology_info() -> dict[str, Any]:
    """Safe, secret-free runtime summary of Stage 1 & Stage 2 DB/cache topology for /health."""
    settings = get_settings()
    primary_host = urlparse(settings.DATABASE_URL.strip()).hostname
    read_raw = settings.DATABASE_READ_URL.strip()
    admin_raw = settings.DATABASE_ADMIN_URL.strip()
    read_host = urlparse(read_raw).hostname if read_raw else None
    return {
        "dialect": engine.dialect.name,
        "read_replica_enabled": bool(read_raw),
        "read_replica_distinct_host": bool(read_host and primary_host and read_host != primary_host),
        "read_pool_isolated": bool(read_engine is not None or read_raw or engine.dialect.name == "postgresql"),
        "admin_pool_isolated": bool(admin_engine is not None or admin_raw or engine.dialect.name == "postgresql"),
        "read_pool_initialized": read_engine is not None,
        "admin_pool_initialized": admin_engine is not None,
        "admin_dedicated_role": bool(admin_raw),
        "oltp_timeout_ms": settings.DB_OLTP_STATEMENT_TIMEOUT_MS,
        "read_timeout_ms": settings.DB_READ_STATEMENT_TIMEOUT_MS,
        "admin_timeout_ms": settings.DB_ADMIN_STATEMENT_TIMEOUT_MS,
        "pool_timeout_seconds": settings.DB_POOL_TIMEOUT_SECONDS,
        "cache_backend": cache_store.backend_name,
        "cache_enabled": settings.CACHE_ENABLED,
        "sync_housekeeping_on_read": settings.sync_housekeeping_on_read,
    }


def ensure_performance_indexes(eng) -> None:
    """Idempotently create Stage 1 composite indexes on existing SQLite and PostgreSQL databases."""
    if eng.dialect.name == "postgresql":
        with eng.connect() as conn:
            existing = {
                row[0]
                for row in conn.execute(
                    text("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'")
                ).fetchall()
            }
        missing_ddls = [
            (idx_name, ddl)
            for ddl in PERF_INDEX_DDL
            for idx_name in (ddl.split("IF NOT EXISTS ", 1)[1].split(" ON ", 1)[0].strip(),)
            if idx_name not in existing
        ]
        if not missing_ddls:
            return
        try:
            with eng.begin() as conn:
                for _idx_name, ddl in missing_ddls:
                    conn.execute(text(ddl))
        except ProgrammingError as exc:
            if _is_insufficient_privilege(exc):
                missing_names = ", ".join(name for name, _ddl in missing_ddls)
                logger.warning(
                    "Performance index creation skipped (insufficient privilege for missing indexes: %s). "
                    "Run %s once as table owner (neondb_owner): %s",
                    missing_names,
                    _OWNER_MIGRATION_SCRIPT,
                    exc,
                )
                return
            raise
        return
    with eng.begin() as conn:
        for ddl in PERF_INDEX_DDL:
            conn.execute(text(ddl))


def init_db(target_engine=None) -> None:
    """Create all tables, composite performance indexes, and append-only triggers on audit_logs."""
    eng = target_engine or engine

    # Import all ORM models so metadata registers every table before create_all.
    from src.ai import models as _ai_models  # noqa: F401
    from src.audit import models as _audit_models  # noqa: F401
    from src.auth import models as _auth_models  # noqa: F401
    from src.booking import models as _booking_models  # noqa: F401
    from src.common import models as _common_models  # noqa: F401
    from src.notification import models as _notification_models  # noqa: F401
    from src.outbox import models as _outbox_models  # noqa: F401
    from src.passport import models as _passport_models  # noqa: F401
    from src.payment import models as _payment_models  # noqa: F401
    from src.tour import models as _tour_models  # noqa: F401

    Base.metadata.create_all(bind=eng)
    _tour_models.ensure_tour_schema(eng)
    _booking_models.ensure_booking_schema(eng)
    ensure_pii_columns_widened(eng)
    ensure_performance_indexes(eng)

    if eng.dialect.name == "sqlite":
        with eng.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
                    BEFORE UPDATE ON audit_logs
                    BEGIN
                        SELECT RAISE(ABORT, 'audit_logs is append-only');
                    END;
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
                    BEFORE DELETE ON audit_logs
                    BEGIN
                        SELECT RAISE(ABORT, 'audit_logs is append-only');
                    END;
                    """
                )
            )
    elif eng.dialect.name == "postgresql":
        with eng.connect() as conn:
            existing_triggers = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT tgname FROM pg_trigger t "
                        "JOIN pg_class c ON c.oid = t.tgrelid "
                        "WHERE c.relname = 'audit_logs' AND NOT t.tgisinternal"
                    )
                ).fetchall()
            }
            has_vec_col = (
                conn.execute(
                    text(
                        "SELECT 1 FROM information_schema.columns "
                        "WHERE table_schema = 'public' AND table_name = 'tour_embeddings' "
                        "AND column_name = 'embedding_vec'"
                    )
                ).first()
                is not None
            )
            has_hnsw_idx = (
                conn.execute(
                    text(
                        "SELECT 1 FROM pg_indexes "
                        "WHERE schemaname = 'public' AND indexname = 'ix_tour_embeddings_vec_hnsw'"
                    )
                ).first()
                is not None
            )
        if not ({"trg_audit_no_update", "trg_audit_no_delete"} <= existing_triggers):
            with eng.begin() as conn:
                conn.execute(
                    text(
                        """
                        CREATE OR REPLACE FUNCTION audit_logs_append_only()
                        RETURNS trigger
                        LANGUAGE plpgsql
                        AS $$
                        BEGIN
                            RAISE EXCEPTION 'audit_logs is append-only';
                        END;
                        $$
                        """
                    )
                )
                conn.execute(text("DROP TRIGGER IF EXISTS trg_audit_no_update ON audit_logs"))
                conn.execute(text("DROP TRIGGER IF EXISTS trg_audit_no_delete ON audit_logs"))
                conn.execute(
                    text(
                        """
                        CREATE TRIGGER trg_audit_no_update
                        BEFORE UPDATE ON audit_logs
                        FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only()
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        CREATE TRIGGER trg_audit_no_delete
                        BEFORE DELETE ON audit_logs
                        FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only()
                        """
                    )
                )
        # Best-effort pgvector setup: falls back cleanly to JSON + Python cosine if unavailable.
        if not has_vec_col:
            try:
                embed_dim = int(get_settings().AI_EMBED_DIM)
                with eng.begin() as conn:
                    conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
                    conn.execute(
                        text(
                            f"ALTER TABLE tour_embeddings ADD COLUMN IF NOT EXISTS embedding_vec vector({embed_dim})"
                        )
                    )
                from src.ai.vector_store import reset_pgvector_cache

                reset_pgvector_cache()
            except Exception as exc:
                logger.warning(
                    "pgvector extension unavailable; using JSON cosine fallback: %s", exc
                )
        # Best-effort HNSW ANN index for pgvector cosine search (dim <= 2000).
        if not has_hnsw_idx:
            try:
                if int(get_settings().AI_EMBED_DIM) <= 2000:
                    with eng.begin() as conn:
                        conn.execute(
                            text(
                                "CREATE INDEX IF NOT EXISTS ix_tour_embeddings_vec_hnsw "
                                "ON tour_embeddings USING hnsw (embedding_vec vector_cosine_ops)"
                            )
                        )
            except Exception as exc:
                logger.debug("pgvector HNSW index skipped: %s", exc)


_PII_COLUMN_SPECS: tuple[tuple[str, str], ...] = (
    ("users", "cccd"),
    ("users", "mfa_secret"),
    ("bookings", "visitor_cccd"),
    ("providers", "bank_account"),
)


def ensure_pii_columns_widened(eng) -> None:
    """Idempotently widen encrypted PII columns to VARCHAR(255) on existing Postgres DBs."""
    if eng.dialect.name != "postgresql":
        return
    to_widen: list[tuple[str, str]] = []
    try:
        with eng.connect() as conn:
            col_lens = {
                (row[0], row[1]): row[2]
                for row in conn.execute(
                    text(
                        "SELECT table_name, column_name, character_maximum_length "
                        "FROM information_schema.columns "
                        "WHERE table_schema = 'public' "
                        "AND table_name IN ('users', 'bookings', 'providers')"
                    )
                ).fetchall()
            }
        to_widen = [
            (tbl, col)
            for tbl, col in _PII_COLUMN_SPECS
            if (tbl, col) in col_lens
            and col_lens[(tbl, col)] is not None
            and int(col_lens[(tbl, col)]) < 255
        ]
        if not to_widen:
            return
        with eng.begin() as conn:
            for tbl, col in to_widen:
                conn.execute(
                    text(f"ALTER TABLE {tbl} ALTER COLUMN {col} TYPE VARCHAR(255)")
                )
    except Exception as exc:
        cols_str = ", ".join(f"{tbl}.{col}" for tbl, col in to_widen) if to_widen else "unknown"
        logger.warning(
            "PII column widening skipped for [%s]. Encrypted PII writes will fail on "
            "narrow columns (e.g. VARCHAR(20)) until widened. Run %s once as table owner "
            "(neondb_owner): %s",
            cols_str,
            _OWNER_MIGRATION_SCRIPT,
            exc,
        )
