from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.auth.models import Role, User, UserRole
from src.auth.service import assign_role
from src.common.config import STRICT_ENVS, get_settings
from src.common.db import SessionLocal, init_db
from src.common.models import set_config_value
from src.common.time_utils import (
    utc_now,
)
from src.payment.models import RefundPolicy
from src.security.passwords import hash_password
from src.tour.models import Category
from src.tour.service import CRAFT_TO_CATEGORY
from src.seed_demo.accounts import seed_admin_accounts, seed_customer_accounts
from src.seed_demo.bookings import seed_bookings
from src.seed_demo.engagement import seed_interactions, seed_passport_stamps, seed_reviews
from src.seed_demo.providers import seed_providers
from src.seed_demo.tours import seed_sessions, seed_tours

DEFAULT_SUPER_ADMIN_ID = "user-superadmin-1"
DEFAULT_SUPER_ADMIN_EMAIL = "superadmin1@disansong.vn"
DEFAULT_SUPER_ADMIN_PHONE = "0900000001"
DEFAULT_SUPER_ADMIN_NAME = "Nguyễn Minh Phúc (Super Admin)"
DEFAULT_SUPER_ADMIN_PASSWORD = "Admin@123456"

ROLES_DATA = [
    ("customer", "Khách du lịch", "Đặt tour, thanh toán, hộ chiếu di sản, đánh giá"),
    ("provider", "Làng nghề / Nghệ nhân", "Quản lý tour, khung giờ, quét QR check-in"),
    ("super_admin", "Super Admin (kiêm Analyst)", "Toàn quyền vận hành, kiểm duyệt, hoàn tiền, phân tích & audit"),
]


def seed_reference_data(db: Session) -> None:
    """Idempotent reference data needed in EVERY environment: roles, categories, config, refund policies."""
    if db.query(Role).first() is not None:
        return

    # 1. Roles (3 canonical roles: customer, provider, super_admin)
    for code, name, desc in ROLES_DATA:
        db.add(Role(code=code, name=name, description=desc))
    db.flush()

    # 2. Categories
    for idx, (craft_name, cat_code) in enumerate(CRAFT_TO_CATEGORY.items(), start=1):
        db.add(Category(code=cat_code, name=craft_name, display_order=idx, is_active=True))
    db.flush()

    # 3. System Config & Refund Policies
    configs = [
        ("default_commission_rate", 10),
        ("booking_hold_minutes", 15),
        ("booking_max_pending_holds_per_user", 3),
        ("refund_large_threshold_vnd", 1000000),
        ("refund_preview_ttl_minutes", 15),
        ("checkin_grace_minutes", 60),
        ("unpaid_booking_cleanup_hours", 24),
    ]
    for k, v in configs:
        set_config_value(db, k, v)

    db.add_all(
        [
            RefundPolicy(
                hours_before=48,
                refund_percent=100,
                description="Hủy trước giờ trải nghiệm từ 48 giờ trở lên: hoàn 100%",
                is_default=True,
            ),
            RefundPolicy(
                hours_before=24,
                refund_percent=50,
                description="Hủy trước từ 24 đến dưới 48 giờ: hoàn 50%",
                is_default=True,
            ),
            RefundPolicy(
                hours_before=0,
                refund_percent=0,
                description="Hủy dưới 24 giờ trước giờ trải nghiệm: không hoàn tiền",
                is_default=True,
            ),
        ]
    )
    db.flush()


def seed_clean_superadmin(
    db: Session,
    *,
    email: str = DEFAULT_SUPER_ADMIN_EMAIL,
    phone: str = DEFAULT_SUPER_ADMIN_PHONE,
    full_name: str = DEFAULT_SUPER_ADMIN_NAME,
    password: str = DEFAULT_SUPER_ADMIN_PASSWORD,
) -> User:
    """Idempotent clean bootstrap: default reference data + single super_admin, zero demo accounts."""
    seed_reference_data(db)

    existing_sa = (
        db.query(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .filter(Role.code == "super_admin")
        .first()
    )
    if existing_sa is not None:
        db.commit()
        return existing_sa

    sa = User(
        id=DEFAULT_SUPER_ADMIN_ID,
        email=email.strip().lower(),
        phone=phone,
        password_hash=hash_password(password),
        full_name=full_name,
        email_verified=True,
        phone_verified=True,
        mfa_enabled=False,
        status="active",
    )
    db.add(sa)
    db.flush()
    assign_role(db, sa.id, "super_admin")
    write_audit_log(
        db,
        actor_id=sa.id,
        action="SYSTEM_BOOTSTRAP",
        entity_type="system",
        entity_id="initial",
        new_value={"roles": [r[0] for r in ROLES_DATA], "super_admin": sa.email},
    )
    db.commit()
    return sa


def seed_if_dev(db: Session) -> None:
    """App-startup hook: initializes default reference data and single super_admin only when APP_ENV == 'dev'."""
    if get_settings().APP_ENV == "dev":
        seed_clean_superadmin(db)


def seed_database(db: Session) -> None:
    """Idempotent DEMO seed for automated test fixtures only (fake accounts, tours, bookings). Refuses to run outside dev/test."""
    if get_settings().APP_ENV not in ("dev", "test"):
        raise RuntimeError("seed_database is allowed only when APP_ENV is dev (or test); use src.cli for production bootstrap.")
    if db.query(Role).first() is not None:
        return

    now = utc_now()
    seed_reference_data(db)

    sa1 = seed_admin_accounts(db)
    cust1, cust2 = seed_customer_accounts(db)
    seed_providers(db, now, sa1)
    seed_tours(db, now)
    slot_objs = seed_sessions(db)
    seed_bookings(db, now, cust1, cust2, slot_objs)
    seed_passport_stamps(db, now, cust1)
    seed_reviews(db, now, cust1, cust2)
    seed_interactions(db, now, cust1, sa1)
    write_audit_log(
        db,
        actor_id=sa1.id,
        action="SYSTEM_SEED",
        entity_type="system",
        entity_id="initial",
        new_value={"roles": [r[0] for r in ROLES_DATA]},
    )
    db.commit()


if __name__ == "__main__":
    if get_settings().APP_ENV in STRICT_ENVS:
        raise SystemExit(
            "Refusing to run src.seed in staging/production; use python -m src.cli bootstrap instead."
        )
    init_db()
    with SessionLocal() as session:
        seed_clean_superadmin(session)
    print("Database initialized with default settings and super_admin successfully.")
