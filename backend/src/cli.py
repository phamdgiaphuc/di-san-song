"""Production bootstrap CLI (no demo data).

    python -m src.cli bootstrap --email you@example.vn --phone 09xxxxxxxx --name "Full Name"

Creates tables, reference data (roles, categories, config, refund policies) and the
FIRST super_admin. The password is read from FIRST_SUPER_ADMIN_PASSWORD or prompted,
never taken from argv. Refuses to run once any super_admin exists.
"""
import argparse
import getpass
import os
import sys

from sqlalchemy import text
from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.auth.models import Role, User, UserRole
from src.auth.service import assign_role, normalize_phone
from src.common.db import SessionLocal, init_db
from src.security.crypto import needs_pii_reencryption, reencrypt_pii_value
from src.security.passwords import hash_password
from src.seed import seed_reference_data

MIN_PASSWORD_LENGTH = 12


def create_first_super_admin(db: Session, *, email: str, phone: str, name: str, password: str) -> dict:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    already = (
        db.query(UserRole.user_id)
        .join(Role, Role.id == UserRole.role_id)
        .filter(Role.code == "super_admin")
        .first()
    )
    if already:
        raise ValueError("A super_admin already exists; only a single Super Admin is supported.")

    clean_email = email.strip().lower()
    user = User(
        email=clean_email,
        phone=normalize_phone(phone),
        password_hash=hash_password(password),
        full_name=name.strip(),
        email_verified=True,
        phone_verified=True,
    )
    db.add(user)
    db.flush()
    assign_role(db, user.id, "super_admin")
    write_audit_log(
        db,
        actor_id=user.id,
        action="SUPER_ADMIN_BOOTSTRAP",
        entity_type="user",
        entity_id=user.id,
        new_value={"email": clean_email},
    )
    db.commit()
    return {"user_id": user.id}


_ENCRYPTED_COLUMNS: tuple[tuple[str, str], ...] = (
    ("users", "cccd"),
    ("users", "mfa_secret"),
    ("bookings", "visitor_cccd"),
    ("providers", "bank_account"),
)


def rotate_pii_keys(db: Session) -> dict[str, int]:
    """Re-encrypt all PII/MFA columns under the current primary PII_ENCRYPTION_KEY."""
    counts: dict[str, int] = {}
    total = 0
    for table, col in _ENCRYPTED_COLUMNS:
        rows = db.execute(
            text(f"SELECT id, {col} FROM {table} WHERE {col} IS NOT NULL AND {col} != ''")
        ).fetchall()
        updated = 0
        for row_id, raw_val in rows:
            if needs_pii_reencryption(raw_val):
                new_ct = reencrypt_pii_value(raw_val)
                db.execute(
                    text(f"UPDATE {table} SET {col} = :val WHERE id = :id"),
                    {"val": new_ct, "id": row_id},
                )
                updated += 1
        counts[f"{table}.{col}"] = updated
        total += updated
    db.commit()
    counts["total_reencrypted"] = total
    return counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m src.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    b = sub.add_parser("bootstrap", help="create tables, reference data and the first super_admin")
    b.add_argument("--email", required=True)
    b.add_argument("--phone", required=True)
    b.add_argument("--name", required=True)
    sub.add_parser(
        "rotate-pii",
        help="re-encrypt PII & MFA secrets under current PII_ENCRYPTION_KEY (using PII_PREVIOUS_ENCRYPTION_KEYS)",
    )
    args = parser.parse_args(argv)

    if args.command == "rotate-pii":
        init_db()
        with SessionLocal() as db:
            stats = rotate_pii_keys(db)
        print(f"PII key rotation complete: {stats['total_reencrypted']} field(s) re-encrypted.")
        return 0

    password = os.environ.get("FIRST_SUPER_ADMIN_PASSWORD") or getpass.getpass("Password: ")
    init_db()
    with SessionLocal() as db:
        seed_reference_data(db)
        db.commit()
        try:
            out = create_first_super_admin(db, email=args.email, phone=args.phone, name=args.name, password=password)
        except ValueError as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 1
    print(f"super_admin created: {out['user_id']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
