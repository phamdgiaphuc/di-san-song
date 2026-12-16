from sqlalchemy.orm import Session
from src.auth.models import User
from src.auth.service import assign_role
from src.security.passwords import hash_password


def seed_admin_accounts(db: Session) -> User:
    """Single Super Admin account for dev/test demo seeding."""
    sa = User(
        id="user-superadmin-1",
        email="admin@disansong.vn",
        phone="0900000001",
        password_hash=hash_password("Admin@123456"),
        full_name="Nguyễn Minh Phúc (Super Admin)",
        email_verified=True,
        phone_verified=True,
    )
    db.add(sa)
    db.flush()
    assign_role(db, sa.id, "super_admin")
    return sa


def seed_customer_accounts(db: Session) -> tuple[User, User]:
    """Two demo customers."""
    # 5. Customer Accounts
    cust1 = User(
        id="user-visitor-1",
        email="minhanh@example.vn",
        phone="0901234567",
        password_hash=hash_password("password123"),
        full_name="Nguyễn Minh Anh",
        cccd="001201012345",
        email_verified=True,
        phone_verified=True,
    )
    cust2 = User(
        id="user-visitor-2",
        email="thuha@example.vn",
        phone="0977112233",
        password_hash=hash_password("password123"),
        full_name="Lê Thu Hà",
        cccd="001199007788",
        email_verified=True,
        phone_verified=True,
    )
    db.add_all([cust1, cust2])
    db.flush()
    assign_role(db, cust1.id, "customer")
    assign_role(db, cust2.id, "customer")
    return cust1, cust2
