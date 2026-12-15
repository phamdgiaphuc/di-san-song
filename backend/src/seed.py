from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.auth.models import Role
from src.common.config import get_settings
from src.common.db import SessionLocal, init_db
from src.common.models import set_config_value
from src.common.time_utils import (
    utc_now,
)
from src.payment.models import RefundPolicy
from src.tour.models import Category
from src.tour.service import CRAFT_TO_CATEGORY
from src.seed_demo.accounts import seed_admin_accounts, seed_customer_accounts
from src.seed_demo.bookings import seed_bookings
from src.seed_demo.engagement import seed_interactions, seed_passport_stamps, seed_reviews
from src.seed_demo.providers import seed_providers
from src.seed_demo.tours import seed_sessions, seed_tours


ROLES_DATA = [
    ("customer", "Khách du lịch", "Đặt tour, thanh toán, hộ chiếu di sản, đánh giá"),
    ("provider", "Làng nghề / Nghệ nhân", "Quản lý tour, khung giờ, quét QR check-in"),
    ("content_manager", "Kiểm duyệt nội dung", "Duyệt hồ sơ làng nghề, duyệt tour, khóa tài khoản"),
    ("super_admin", "Super Admin (kiêm Analyst)", "Toàn quyền vận hành, hoàn tiền dual-approval, phân tích & audit"),
]


def seed_reference_data(db: Session) -> None:
    """Idempotent reference data needed in EVERY environment: roles, categories, config, refund policies."""
    if db.query(Role).first() is not None:
        return

    # 1. Roles (4 canonical roles: Analyst merged into Super Admin)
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


def seed_if_dev(db: Session) -> None:
    """App-startup hook: demo data is seeded only when APP_ENV == "dev"."""
    if get_settings().APP_ENV == "dev":
        seed_database(db)


def seed_database(db: Session) -> None:
    """Idempotent DEMO seed (fake accounts, tours, bookings). Refuses to run outside dev/test."""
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
    init_db()
    with SessionLocal() as session:
        seed_database(session)
    print("Database initialized and seeded successfully.")
