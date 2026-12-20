from collections.abc import Generator
from typing import Any

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


def create_db_engine(database_url: str | None = None):
    url = database_url or get_settings().DATABASE_URL
    # Neon/other Postgres URLs arrive as postgresql:// or postgres://; pin the
    # psycopg3 dialect explicitly so it does not fall back to (absent) psycopg2.
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    connect_args: dict[str, Any] = {}
    engine_kwargs: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    elif url.startswith("postgresql"):
        # Pooled (PgBouncer/Neon) connections can go stale between serverless
        # invocations: validate on checkout and recycle aggressively. Small
        # pool because many short-lived function instances sit in front.
        engine_kwargs = {
            "pool_pre_ping": True,
            "pool_recycle": 240,
            "pool_size": 2,
            "max_overflow": 3,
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

    return eng


engine = create_db_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db(target_engine=None) -> None:
    """Create all tables and install append-only triggers on audit_logs."""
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
        try:
            import logging

            embed_dim = int(get_settings().AI_EMBED_DIM)
            with eng.begin() as conn:
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
                conn.execute(
                    text(
                        f"ALTER TABLE tour_embeddings ADD COLUMN IF NOT EXISTS embedding_vec vector({embed_dim})"
                    )
                )
        except Exception as exc:
            import logging

            logging.getLogger(__name__).warning(
                "pgvector extension unavailable; using JSON cosine fallback: %s", exc
            )
