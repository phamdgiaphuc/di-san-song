import hashlib
import json
import threading
from datetime import datetime
from typing import Any

from sqlalchemy import desc, text
from sqlalchemy.orm import Session

from src.common.telemetry import get_correlation_id
from src.common.time_utils import ensure_utc, utc_now

from .models import AuditLog

_AUDIT_LOCK = threading.Lock()
GENESIS_HASH = "0" * 64


def _compute_row_hash(
    *,
    prev_hash: str,
    actor_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None,
    old_value: dict[str, Any] | None,
    new_value: dict[str, Any] | None,
    ip_address: str | None,
    user_agent: str | None,
    is_pii_read: bool,
    correlation_id: str | None,
    metadata_json: dict[str, Any] | None,
    created_at: datetime,
) -> str:
    payload = {
        "prev_hash": prev_hash,
        "actor_id": actor_id,
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "old_value": old_value,
        "new_value": new_value,
        "ip_address": ip_address,
        "user_agent": user_agent,
        "is_pii_read": bool(is_pii_read),
        "correlation_id": correlation_id,
        "metadata_json": metadata_json,
        "created_at": ensure_utc(created_at).strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def write_audit_log(
    db: Session,
    *,
    actor_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    old_value: dict[str, Any] | None = None,
    new_value: dict[str, Any] | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
    is_pii_read: bool = False,
    correlation_id: str | None = None,
    metadata_json: dict[str, Any] | None = None,
) -> AuditLog:
    """Append an immutable hash-chained audit entry."""
    eff_corr_id = correlation_id if correlation_id is not None else get_correlation_id()
    with _AUDIT_LOCK:
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": 918273646})
        last_row = db.query(AuditLog).order_by(desc(AuditLog.id)).first()
        prev_hash = last_row.hash if last_row else GENESIS_HASH
        created_at = utc_now()
        row_hash = _compute_row_hash(
            prev_hash=prev_hash,
            actor_id=actor_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            old_value=old_value,
            new_value=new_value,
            ip_address=ip_address,
            user_agent=user_agent,
            is_pii_read=is_pii_read,
            correlation_id=eff_corr_id,
            metadata_json=metadata_json,
            created_at=created_at,
        )
        entry = AuditLog(
            actor_id=actor_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            old_value=old_value,
            new_value=new_value,
            ip_address=ip_address,
            user_agent=user_agent,
            is_pii_read=is_pii_read,
            correlation_id=eff_corr_id,
            metadata_json=metadata_json,
            prev_hash=prev_hash,
            hash=row_hash,
            created_at=created_at,
        )
        db.add(entry)
        db.flush()
        return entry


AUDIT_VERIFY_BATCH_SIZE = 500


def verify_audit_chain(db: Session) -> dict[str, Any]:
    """Verify integrity of the entire SHA-256 hash chain in bounded keyset batches."""
    expected_prev = GENESIS_HASH
    total_checked = 0
    last_id = 0
    while True:
        batch = (
            db.query(AuditLog)
            .filter(AuditLog.id > last_id)
            .order_by(AuditLog.id.asc())
            .limit(AUDIT_VERIFY_BATCH_SIZE)
            .all()
        )
        if not batch:
            break
        for row in batch:
            total_checked += 1
            if row.prev_hash != expected_prev:
                return {"ok": False, "total_checked": total_checked, "broken_id": row.id}
            expected_hash = _compute_row_hash(
                prev_hash=row.prev_hash,
                actor_id=row.actor_id,
                action=row.action,
                entity_type=row.entity_type,
                entity_id=row.entity_id,
                old_value=row.old_value,
                new_value=row.new_value,
                ip_address=row.ip_address,
                user_agent=row.user_agent,
                is_pii_read=row.is_pii_read,
                correlation_id=row.correlation_id,
                metadata_json=row.metadata_json,
                created_at=row.created_at,
            )
            if row.hash != expected_hash:
                return {"ok": False, "total_checked": total_checked, "broken_id": row.id}
            expected_prev = row.hash
            last_id = row.id
            db.expunge(row)
    return {"ok": True, "total_checked": total_checked, "broken_id": None}
