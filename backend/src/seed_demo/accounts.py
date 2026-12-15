from sqlalchemy.orm import Session
from src.auth.models import User
from src.auth.service import assign_role
from src.security.passwords import hash_password


def seed_admin_accounts(db: Session) -> User:
    """Admin accounts (1 content manager + 2 super admins). Returns the first super admin."""
    # 4. Admin Accounts
    sa1 = User(
        id="user-superadmin-1",
        email="superadmin1@disansong.vn",
        phone="0900000001",
        password_hash=hash_password("Admin@123456"),
        full_name="Nguyễn Minh Phúc (Super Admin 1)",
        email_verified=True,
        phone_verified=True,
    )
    sa2 = User(
        id="user-superadmin-2",
        email="superadmin2@disansong.vn",
        phone="0900000002",
        password_hash=hash_password("Admin@123456"),
        full_name="Trần Bảo Ngọc (Super Admin 2)",
        email_verified=True,
        phone_verified=True,
    )
    cm = User(
        id="user-content-1",
        email="content@disansong.vn",
        phone="0900000003",
        password_hash=hash_password("Content@123456"),
        full_name="Lê Hoàng Nam (Content Manager)",
        email_verified=True,
        phone_verified=True,
    )
    db.add_all([sa1, sa2, cm])
    db.flush()
    assign_role(db, sa1.id, "super_admin")
    assign_role(db, sa2.id, "super_admin")
    assign_role(db, cm.id, "content_manager")
    return sa1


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
