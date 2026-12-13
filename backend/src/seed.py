import uuid
from datetime import timedelta

from sqlalchemy.orm import Session

from src.audit.service import write_audit_log
from src.auth.models import Role, User
from src.auth.service import assign_role
from src.booking.models import Booking
from src.common.config import get_settings
from src.common.db import SessionLocal, init_db
from src.common.models import set_config_value
from src.common.time_utils import (
    get_current_week_start_vn,
    get_vn_date_str,
    parse_vn_slot_datetime,
    utc_now,
)
from src.passport.models import Interaction, PassportStamp, Review
from src.passport.service import compute_weekly_rankings
from src.payment.models import Payment, Refund, RefundPolicy
from src.security.passwords import hash_password
from src.tour.models import Category, Provider, Tour, TourSession
from src.tour.service import CRAFT_TO_CATEGORY, DEFAULT_IMAGE_BY_CRAFT, slugify

SUPER_ADMIN_1_SECRET = "JBSWY3DPEHPK3PXP"
SUPER_ADMIN_2_SECRET = "KRSXG5CTMVRXEZLU"
CONTENT_MGR_SECRET = "MZXW6YTBOI2G433S"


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

    # 4. Admin Accounts (MFA enabled)
    sa1 = User(
        id="user-superadmin-1",
        email="superadmin1@disansong.vn",
        phone="0900000001",
        password_hash=hash_password("Admin@123456"),
        full_name="Nguyễn Minh Phúc (Super Admin 1)",
        mfa_enabled=True,
        mfa_secret=SUPER_ADMIN_1_SECRET,
        email_verified=True,
        phone_verified=True,
    )
    sa2 = User(
        id="user-superadmin-2",
        email="superadmin2@disansong.vn",
        phone="0900000002",
        password_hash=hash_password("Admin@123456"),
        full_name="Trần Bảo Ngọc (Super Admin 2)",
        mfa_enabled=True,
        mfa_secret=SUPER_ADMIN_2_SECRET,
        email_verified=True,
        phone_verified=True,
    )
    cm = User(
        id="user-content-1",
        email="content@disansong.vn",
        phone="0900000003",
        password_hash=hash_password("Content@123456"),
        full_name="Lê Hoàng Nam (Content Manager)",
        mfa_enabled=True,
        mfa_secret=CONTENT_MGR_SECRET,
        email_verified=True,
        phone_verified=True,
    )
    db.add_all([sa1, sa2, cm])
    db.flush()
    assign_role(db, sa1.id, "super_admin")
    assign_role(db, sa2.id, "super_admin")
    assign_role(db, cm.id, "content_manager")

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

    # 6. Providers & Provider Users
    providers_seed = [
        {
            "pid": "a0000000-0000-4000-8000-000000000001",
            "uid": "user-provider-1",
            "email": "xuonggomhung@example.vn",
            "phone": "0987654321",
            "name": "Xưởng gốm Hùng",
            "artisan": "Nghệ nhân Nguyễn Văn Hùng",
            "craft": "Gốm",
            "address": "Bát Tràng, Gia Lâm, Hà Nội",
            "province": "Hà Nội",
            "bio": "Hơn 35 năm giữ lửa lò gốm cổ Bát Tràng, hướng dẫn khách chuốt gốm trên bàn xoay truyền thống và vẽ men lam thủ công.",
            "bank_name": "Vietcombank",
            "bank_account": "0011004567890",
            "bank_owner": "NGUYEN VAN HUNG",
            "stamp_title": "Bát Tràng",
            "stamp_loc": "Gia Lâm, Hà Nội",
            "status": "approved",
        },
        {
            "pid": "a0000000-0000-4000-8000-000000000004",
            "uid": "user-provider-2",
            "email": "vanphuc@example.vn",
            "phone": "0912345678",
            "name": "Khung cửi Vạn Phúc",
            "artisan": "Nghệ nhân Trần Thị Lan",
            "craft": "Dệt",
            "address": "Vạn Phúc, Hà Đông, Hà Nội",
            "province": "Hà Nội",
            "bio": "Gia đình 3 đời dệt lụa tơ tằm Vạn Phúc trên khung cửi gỗ truyền thống, chia sẻ kỹ thuật mắc cửi và dệt hoa văn cổ.",
            "bank_name": "MB Bank",
            "bank_account": "089911223344",
            "bank_owner": "TRAN THI LAN",
            "stamp_title": "Vạn Phúc",
            "stamp_loc": "Hà Đông, Hà Nội",
            "status": "approved",
        },
        {
            "pid": "a0000000-0000-4000-8000-000000000003",
            "uid": "user-provider-3",
            "email": "langchuong@example.vn",
            "phone": "0934567890",
            "name": "Nón làng Chuông",
            "artisan": "Nghệ nhân Lê Thị Mận",
            "craft": "Nón lá",
            "address": "Làng Chuông, Thanh Oai, Hà Nội",
            "province": "Hà Nội",
            "bio": "Không gian trải nghiệm chằm nón lá bên sân đình làng Chuông: chọn lá gồi, vào khuôn tre và khâu hoàn thiện chiếc nón.",
            "bank_name": "Techcombank",
            "bank_account": "1903456789012",
            "bank_owner": "LE THI MAN",
            "stamp_title": "Làng Chuông",
            "stamp_loc": "Thanh Oai, Hà Nội",
            "status": "approved",
        },
        {
            "pid": "a0000000-0000-4000-8000-000000000002",
            "uid": "user-provider-4",
            "email": "tohexuanla@example.vn",
            "phone": "0945678901",
            "name": "Nhà tò he Xuân La",
            "artisan": "Nghệ nhân Đặng Văn Hậu",
            "craft": "Tò he",
            "address": "Xuân La, Phú Xuyên, Hà Nội",
            "province": "Hà Nội",
            "bio": "Gìn giữ nghề nặn tò he bằng bột gạo nếp nhuộm màu tự nhiên từ lá gấc, nghệ, hoa hòe.",
            "bank_name": "BIDV",
            "bank_account": "2151000889900",
            "bank_owner": "DANG VAN HAU",
            "stamp_title": "Xuân La",
            "stamp_loc": "Phú Xuyên, Hà Nội",
            "status": "approved",
        },
        {
            "pid": "a0000000-0000-4000-8000-000000000005",
            "uid": "user-provider-5",
            "email": "gomthanhha@example.vn",
            "phone": "0966778899",
            "name": "Lò gốm Thanh Hà",
            "artisan": "Nghệ nhân Phạm Thị Nga",
            "craft": "Gốm",
            "address": "Thanh Hà, Hội An, Quảng Nam",
            "province": "Quảng Nam",
            "bio": "Nằm bên bờ sông Thu Bồn, lò gốm Thanh Hà đón khách tìm hiểu quy trình chuốt đất nung và nung lò củi truyền thống.",
            "bank_name": "VietinBank",
            "bank_account": "108001234567",
            "bank_owner": "PHAM THI NGA",
            "stamp_title": "Thanh Hà",
            "stamp_loc": "Hội An, Quảng Nam",
            "status": "approved",
        },
        {
            "pid": "a0000000-0000-4000-8000-000000000006",
            "uid": "user-provider-6",
            "email": "tranhdongho@example.vn",
            "phone": "0971234567",
            "name": "Xưởng tranh Đông Hồ Thuận Thành",
            "artisan": "Nghệ nhân Nguyễn Đăng Chế",
            "craft": "Tranh dân gian",
            "address": "Song Hồ, Thuận Thành, Bắc Ninh",
            "province": "Bắc Ninh",
            "bio": "Trải nghiệm in ván khắc gỗ trên giấy điệp lấp lánh vỏ sò, dùng màu tự nhiên từ hoa hòe, than tre, sỏi son.",
            "bank_name": "Vietcombank",
            "bank_account": "0351000987654",
            "bank_owner": "NGUYEN DANG CHE",
            "stamp_title": "Đông Hồ",
            "stamp_loc": "Thuận Thành, Bắc Ninh",
            "status": "approved",
        },
        {
            "pid": "a0000000-0000-4000-8000-000000000009",
            "uid": "user-provider-9",
            "email": "sonmaihathai@example.vn",
            "phone": "0974567890",
            "name": "Sơn mài Hạ Thái",
            "artisan": "Nghệ nhân Đỗ Trọng Quý",
            "craft": "Sơn mài",
            "address": "Duyên Thái, Thường Tín, Hà Nội",
            "province": "Hà Nội",
            "bio": "Khám phá nghệ thuật sơn then, cẩn vỏ trứng, thếp bạc và mài nước tạo chiều sâu óng ả đặc trưng của sơn mài Việt.",
            "bank_name": "Techcombank",
            "bank_account": "1902233445566",
            "bank_owner": "DO TRONG QUY",
            "stamp_title": "Hạ Thái",
            "stamp_loc": "Thường Tín, Hà Nội",
            "status": "approved",
        },
        {
            "pid": "a0000000-0000-4000-8000-000000000014",
            "uid": "user-provider-pending",
            "email": "denlonghoian@example.vn",
            "phone": "0955112233",
            "name": "Xưởng Đèn Lồng Phố Cổ",
            "artisan": "Nghệ nhân Huỳnh Văn Ba",
            "craft": "Mây tre đan",
            "address": "Minh An, Hội An, Quảng Nam",
            "province": "Quảng Nam",
            "bio": "Xưởng mới đăng ký chờ Content Manager / Super Admin duyệt hồ sơ đối tác.",
            "bank_name": "ACB",
            "bank_account": "889900112233",
            "bank_owner": "HUYNH VAN BA",
            "stamp_title": "Hội An",
            "stamp_loc": "Quảng Nam",
            "status": "pending",
        },
    ]

    for p in providers_seed:
        u = User(
            id=p["uid"],
            email=p["email"],
            phone=p["phone"],
            password_hash=hash_password("provider123"),
            full_name=p["name"],
            email_verified=True,
            phone_verified=True,
        )
        db.add(u)
        db.flush()
        assign_role(db, u.id, "provider")
        db.add(
            Provider(
                id=p["pid"],
                user_id=u.id,
                business_name=p["name"],
                artisan_name=p["artisan"],
                craft=p["craft"],
                address=p["address"],
                province=p["province"],
                phone=p["phone"],
                bio=p["bio"],
                verification_status=p["status"],
                verified_by=sa1.id if p["status"] == "approved" else None,
                verified_at=now if p["status"] == "approved" else None,
                bank_name=p["bank_name"],
                bank_account=p["bank_account"],
                bank_owner=p["bank_owner"],
                commission_rate=10,
                stamp_title=p["stamp_title"],
                stamp_location=p["stamp_loc"],
            )
        )
    db.flush()

    # 7. Tours
    tours_seed = [
        {
            "id": "b0000000-0000-4000-8000-000000000001",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "title": "Một buổi làm gốm trên bàn xoay",
            "craft": "Gốm",
            "duration": 150,
            "price": 250000,
            "cap": 15,
            "desc": "Tự tay nhào đất sét cao lanh, định tâm và chuốt một chiếc bát hoặc cốc trên bàn xoay cùng nghệ nhân Xưởng gốm Hùng.",
            "highlights": [
                "Bao gồm đất sét, tạp dề và dụng cụ chuốt gốm",
                "Nghệ nhân hướng dẫn trực tiếp nhóm nhỏ tối đa 15 khách",
                "Mang về 1 sản phẩm gốm mộc hoặc gửi nung men tùy chọn",
            ],
            "img": "/src/assets/images/hero_pottery_wheel_1796378784366.jpg",
            "status": "published",
            "gd_min": 4,
            "gd_pct": 10,
            "addons": [
                {"id": "addon-bt-glaze", "name": "Nung & tráng men hỏa biến hoàn chỉnh", "price": 50000, "description": "Xưởng nung lò 1.250°C trong 5 ngày."},
                {"id": "addon-bt-ship", "name": "Đóng hộp chống sốc & giao tận nhà", "price": 35000, "description": "Gửi bưu điện kèm mã vận đơn."},
            ],
        },
        {
            "id": "b0000000-0000-4000-8000-000000000002",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "title": "Vẽ men lam trên gốm mộc",
            "craft": "Gốm",
            "duration": 120,
            "price": 300000,
            "cap": 12,
            "desc": "Học cách pha màu oxit coban truyền thống và đi nét bút lông tre họa tiết hoa sen trên cốt gốm mộc Bát Tràng.",
            "highlights": [
                "Thực hành 2 phôi gốm mộc cao cấp",
                "Bao gồm chi phí tráng men bóng và nung lò 1.250°C",
                "Tặng trà sen Bát Tràng trong lúc chờ khô nét vẽ",
            ],
            "img": "/src/assets/images/tour_men_lam_ceramic_1796378783935.jpg",
            "status": "published",
            "gd_min": 3,
            "gd_pct": 8,
            "addons": [{"id": "addon-ml-giftbox", "name": "Hộp quà gỗ lót lụa & thiệp nghệ nhân", "price": 45000}],
        },
        {
            "id": "b0000000-0000-4000-8000-000000000003",
            "provider_id": "a0000000-0000-4000-8000-000000000002",
            "title": "Nặn tò he cùng nghệ nhân",
            "craft": "Tò he",
            "duration": 90,
            "price": 120000,
            "cap": 20,
            "desc": "Trải nghiệm trộn bột gạo tẻ - gạo nếp, nhuộm màu tự nhiên và nặn các linh vật dân gian trên que tre cùng nghệ nhân làng Xuân La.",
            "highlights": [
                "Bột màu tự nhiên từ gấc, nghệ, lá dứa an toàn cho trẻ nhỏ",
                "Hoàn thiện 3–4 tác phẩm tò he mang về",
                "Nghe kể tích trò dân gian Bắc Bộ",
            ],
            "img": "/src/assets/images/tour_to_he_xuan_la_1796378784539.jpg",
            "status": "published",
        },
        {
            "id": "b0000000-0000-4000-8000-000000000004",
            "provider_id": "a0000000-0000-4000-8000-000000000003",
            "title": "Khâu một chiếc nón lá",
            "craft": "Nón lá",
            "duration": 180,
            "price": 180000,
            "cap": 12,
            "desc": "Tìm hiểu đủ 16 vành nón truyền thống, chọn lá nón đã là phẳng và tự tay khâu từng mũi cước đều tăm tắp dưới hiên nhà cổ làng Chuông.",
            "highlights": [
                "Bộ khung 16 vành tre vót tay chuẩn làng Chuông",
                "Tự chọn quai lụa và mang thành phẩm nón lá về",
            ],
            "img": "/src/assets/images/tour_non_la_chuong_1796378784413.jpg",
            "status": "published",
        },
        {
            "id": "b0000000-0000-4000-8000-000000000005",
            "provider_id": "a0000000-0000-4000-8000-000000000004",
            "title": "Dệt lụa trên khung cửi gỗ",
            "craft": "Dệt",
            "duration": 120,
            "price": 220000,
            "cap": 10,
            "desc": "Ngồi vào khung cửi gỗ trăm năm tuổi, tự tay phóng thoi đưa sợi tơ tằm qua từng nhịp dập go tại làng lụa Vạn Phúc.",
            "highlights": [
                "Trải nghiệm ươm tơ, quay sợi và phóng thoi trực tiếp",
                "Tặng 1 khăn tay lụa tơ tằm nhuộm tự nhiên",
            ],
            "img": "/src/assets/images/tour_van_phuc_silk_1796378785401.jpg",
            "status": "published",
        },
        {
            "id": "b0000000-0000-4000-8000-000000000006",
            "provider_id": "a0000000-0000-4000-8000-000000000005",
            "title": "Gốm đất nung bên sông Thu Bồn",
            "craft": "Gốm",
            "duration": 120,
            "price": 200000,
            "cap": 15,
            "desc": "Chuốt gốm bằng bàn xoay đạp chân kiểu Quảng Nam cổ truyền, tạo hình bình hoa đất nung bên lò bầu cổ ven sông Thu Bồn.",
            "highlights": [
                "Trải nghiệm bàn xoay đạp chân truyền thống miền Trung",
                "Tặng kèm 1 con giáp đất nung làm kỷ niệm",
            ],
            "img": "/src/assets/images/tour_thanh_ha_kiln_1796378784281.jpg",
            "status": "published",
        },
        {
            "id": "b0000000-0000-4000-8000-000000000007",
            "provider_id": "a0000000-0000-4000-8000-000000000006",
            "title": "In ván khắc gỗ tranh dân gian Đông Hồ",
            "craft": "Tranh dân gian",
            "duration": 120,
            "price": 190000,
            "cap": 16,
            "desc": "Tự tay quét phẩm màu tự nhiên lên ván gỗ thị và ép lên giấy điệp óng ánh để hoàn thiện bộ tranh Vinh Hoa – Phú Quý.",
            "highlights": [
                "In trực tiếp từ ván khắc gỗ truyền thống nhiều lớp màu",
                "Mang về 2 bức tranh Đông Hồ trên giấy điệp thật",
            ],
            "img": None,
            "status": "published",
        },
        {
            "id": "b0000000-0000-4000-8000-000000000010",
            "provider_id": "a0000000-0000-4000-8000-000000000009",
            "title": "Khảm vỏ trứng & mài tranh sơn mài Hạ Thái",
            "craft": "Sơn mài",
            "duration": 180,
            "price": 320000,
            "cap": 12,
            "desc": "Thực hành gắn vỏ trứng vịt, rắc bạc lá và mài nước lộ sắc sơn then – son đỏ trên phôi vóc sơn mài Hạ Thái.",
            "highlights": [
                "Thực hành trọn công đoạn khảm trứng & mài lộ vân sơn",
                "Mang về 1 chiếc đĩa hoặc khay sơn mài hoàn chỉnh",
            ],
            "img": None,
            "status": "published",
            "gd_min": 4,
            "gd_pct": 10,
            "addons": [{"id": "addon-ht-lacquer", "name": "Phủ sơn bóng hoàn thiện & gửi chuyển phát", "price": 60000}],
        },
        {
            "id": "b0000000-0000-4000-8000-000000000015",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "title": "Workshop Nặn ấm trà Tử Sa Bát Tràng (Chờ duyệt)",
            "craft": "Gốm",
            "duration": 180,
            "price": 450000,
            "cap": 8,
            "desc": "Lớp chuyên sâu tạo hình ấm trà thủ công từ đất sét Tử Sa và khắc chữ thư pháp lên thân ấm.",
            "highlights": ["Tối đa 8 khách mỗi suất", "Tặng kèm hộp gỗ đựng ấm"],
            "img": "/src/assets/images/hero_pottery_wheel_1796378784366.jpg",
            "status": "pending_review",
        },
    ]

    for t in tours_seed:
        db.add(
            Tour(
                id=t["id"],
                provider_id=t["provider_id"],
                category_id=CRAFT_TO_CATEGORY[t["craft"]],
                craft=t["craft"],
                title=t["title"],
                slug=f"{slugify(t['title'])}-{t['id'][-4:]}",
                description=t["desc"],
                price_per_person=t["price"],
                max_capacity=t["cap"],
                duration_minutes=t["duration"],
                status=t["status"],
                is_active=True,
                image_url=t.get("img") or DEFAULT_IMAGE_BY_CRAFT.get(t["craft"]),
                highlights=t["highlights"],
                addons=t.get("addons", []),
                group_discount_min_guests=t.get("gd_min"),
                group_discount_percent=t.get("gd_pct"),
                published_at=now if t["status"] == "published" else None,
            )
        )
    db.flush()

    # 8. Dynamic Future Sessions (NO hardcoded past dates!)
    slots_spec = [
        ("slot-1", "b0000000-0000-4000-8000-000000000001", 2, "09:00", 15, 150),
        ("slot-2", "b0000000-0000-4000-8000-000000000001", 3, "14:00", 15, 150),
        ("slot-3", "b0000000-0000-4000-8000-000000000001", 7, "09:00", 15, 150),
        ("slot-4", "b0000000-0000-4000-8000-000000000001", 10, "09:00", 15, 150),
        ("slot-5", "b0000000-0000-4000-8000-000000000002", 1, "09:30", 12, 120),
        ("slot-6", "b0000000-0000-4000-8000-000000000002", 5, "14:00", 12, 120),
        ("slot-7", "b0000000-0000-4000-8000-000000000003", 2, "09:00", 20, 90),
        ("slot-8", "b0000000-0000-4000-8000-000000000004", 4, "08:30", 12, 180),
        ("slot-9", "b0000000-0000-4000-8000-000000000005", 2, "10:00", 10, 120),
        ("slot-10", "b0000000-0000-4000-8000-000000000006", 4, "09:00", 15, 120),
        ("slot-11", "b0000000-0000-4000-8000-000000000007", 3, "09:00", 16, 120),
        ("slot-12", "b0000000-0000-4000-8000-000000000010", 5, "09:30", 12, 180),
        # Historical past slot for completed bookings
        ("slot-hist", "b0000000-0000-4000-8000-000000000001", -5, "09:00", 30, 150),
    ]
    slot_objs: dict[str, TourSession] = {}
    for sid, tid, day_off, stime, cap, dur in slots_spec:
        d_str = get_vn_date_str(day_off)
        start_at = parse_vn_slot_datetime(d_str, stime)
        end_at = start_at + timedelta(minutes=dur)
        s = TourSession(
            id=sid,
            tour_id=tid,
            date=d_str,
            start_time=stime,
            start_at=start_at,
            end_at=end_at,
            capacity=cap,
            booked_count=0,
            status="done" if day_off < 0 else "open",
            is_locked=False,
        )
        db.add(s)
        slot_objs[sid] = s
    db.flush()

    # 9. Seed Bookings (historical + active workflow states + dual-approval demo refunds)
    bookings_seed = [
        # Confirmed booking (ready for Provider QR check-in demo)
        {
            "id": "bk-101",
            "code": "DSS-849201",
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-1",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "user_id": cust1.id,
            "name": cust1.full_name,
            "cccd": cust1.cccd,
            "phone": cust1.phone,
            "guests": 2,
            "total": 600000,
            "status": "confirmed",
            "created_at": now - timedelta(days=1),
            "paid_at": now - timedelta(days=1) + timedelta(minutes=3),
            "jti": "11111111-1111-4111-8111-111111111101",
        },
        # Pending payment booking (active 15m hold, waiting for webhook OR Super Admin confirm)
        {
            "id": "bk-102",
            "code": "DSS-831044",
            "tour_id": "b0000000-0000-4000-8000-000000000002",
            "slot_id": "slot-5",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "user_id": cust2.id,
            "name": cust2.full_name,
            "cccd": cust2.cccd,
            "phone": cust2.phone,
            "guests": 4,
            "total": 1104000,
            "status": "pending",
            "created_at": now - timedelta(minutes=2),
            "hold_expires_at": now + timedelta(minutes=13),
        },
        # Checked-in booking (ready for Provider Complete -> Stamp)
        {
            "id": "bk-103",
            "code": "DSS-810577",
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-2",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "user_id": cust1.id,
            "name": cust1.full_name,
            "cccd": cust1.cccd,
            "phone": cust1.phone,
            "guests": 2,
            "total": 500000,
            "status": "checked_in",
            "created_at": now - timedelta(days=2),
            "paid_at": now - timedelta(days=2),
            "checked_in_at": now - timedelta(hours=2),
            "jti": "11111111-1111-4111-8111-111111111103",
        },
        # Completed bookings across recent months (real revenue history for Analytics)
        {
            "id": "bk-hist-1",
            "code": "DSS-792011",
            "tour_id": "b0000000-0000-4000-8000-000000000001",
            "slot_id": "slot-hist",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "user_id": cust1.id,
            "name": cust1.full_name,
            "cccd": cust1.cccd,
            "phone": cust1.phone,
            "guests": 3,
            "total": 900000,
            "status": "completed",
            "created_at": now - timedelta(days=7),
            "paid_at": now - timedelta(days=7),
            "checked_in_at": now - timedelta(days=5),
            "completed_at": now - timedelta(days=5),
        },
        {
            "id": "bk-hist-2",
            "code": "DSS-781422",
            "tour_id": "b0000000-0000-4000-8000-000000000005",
            "slot_id": "slot-9",
            "provider_id": "a0000000-0000-4000-8000-000000000004",
            "user_id": cust1.id,
            "name": cust1.full_name,
            "cccd": cust1.cccd,
            "phone": cust1.phone,
            "guests": 2,
            "total": 440000,
            "status": "completed",
            "created_at": now - timedelta(days=34),
            "paid_at": now - timedelta(days=34),
            "checked_in_at": now - timedelta(days=32),
            "completed_at": now - timedelta(days=32),
        },
        {
            "id": "bk-hist-3",
            "code": "DSS-770133",
            "tour_id": "b0000000-0000-4000-8000-000000000010",
            "slot_id": "slot-12",
            "provider_id": "a0000000-0000-4000-8000-000000000009",
            "user_id": cust1.id,
            "name": cust1.full_name,
            "cccd": cust1.cccd,
            "phone": cust1.phone,
            "guests": 4,
            "total": 1280000,
            "status": "completed",
            "created_at": now - timedelta(days=63),
            "paid_at": now - timedelta(days=63),
            "checked_in_at": now - timedelta(days=61),
            "completed_at": now - timedelta(days=61),
        },
        {
            "id": "bk-hist-4",
            "code": "DSS-760444",
            "tour_id": "b0000000-0000-4000-8000-000000000007",
            "slot_id": "slot-11",
            "provider_id": "a0000000-0000-4000-8000-000000000006",
            "user_id": cust2.id,
            "name": cust2.full_name,
            "cccd": cust2.cccd,
            "phone": cust2.phone,
            "guests": 5,
            "total": 950000,
            "status": "completed",
            "created_at": now - timedelta(days=92),
            "paid_at": now - timedelta(days=92),
            "checked_in_at": now - timedelta(days=90),
            "completed_at": now - timedelta(days=90),
        },
        # Expired booking with late_payment large refund (1,200,000 VND -> Dual Approval demo!)
        {
            "id": "bk-late-1",
            "code": "DSS-750555",
            "tour_id": "b0000000-0000-4000-8000-000000000002",
            "slot_id": "slot-6",
            "provider_id": "a0000000-0000-4000-8000-000000000001",
            "user_id": cust2.id,
            "name": cust2.full_name,
            "cccd": cust2.cccd,
            "phone": cust2.phone,
            "guests": 4,
            "total": 1200000,
            "status": "expired",
            "created_at": now - timedelta(hours=3),
            "hold_expires_at": now - timedelta(hours=2, minutes=45),
            "paid_at": now - timedelta(hours=2),
        },
    ]

    for b in bookings_seed:
        bk = Booking(
            id=b["id"],
            code=b["code"],
            user_id=b["user_id"],
            session_id=b["slot_id"],
            tour_id=b["tour_id"],
            provider_id=b["provider_id"],
            visitor_name=b["name"],
            visitor_cccd=b["cccd"] or "001201012345",
            visitor_phone=b["phone"] or "0901234567",
            status=b["status"],
            guest_count=b["guests"],
            total_price=b["total"],
            idempotency_key=f"seed-{b['id']}",
            request_hash=f"seed-hash-{b['id']}",
            hold_expires_at=b.get("hold_expires_at", b["created_at"] + timedelta(minutes=15)),
            checkin_jti=b.get("jti"),
            checkin_jti_used=(b["status"] in ("checked_in", "completed")),
            paid_at=b.get("paid_at"),
            checked_in_at=b.get("checked_in_at"),
            completed_at=b.get("completed_at"),
            craft_status="crafting" if b["status"] == "checked_in" else "none",
            created_at=b["created_at"],
        )
        db.add(bk)
        db.flush()

        pay_status = "paid" if b["status"] in ("confirmed", "checked_in", "completed", "expired") else "pending"
        pay = Payment(
            id=f"pay-{b['id']}",
            booking_id=bk.id,
            gateway="mock",
            order_ref=f"ORD-SEED-{b['code']}",
            transaction_code=f"TXN-{b['code']}" if pay_status == "paid" else None,
            amount=b["total"],
            currency="VND",
            status=pay_status,
            payment_url=f"http://localhost:3000/dev/mock-pay?order_ref=ORD-SEED-{b['code']}" if pay_status == "pending" else None,
            paid_at=b.get("paid_at"),
        )
        db.add(pay)

        if b["status"] in ("pending", "confirmed", "checked_in", "completed", "no_show"):
            slot = slot_objs[b["slot_id"]]
            slot.booked_count += b["guests"]
            if slot.booked_count >= slot.capacity and slot.status == "open":
                slot.status = "full"

    db.flush()

    # Seed pending refunds: 1 large (> 1,000,000 -> dual approval) + 1 small (<= 1,000,000 -> single approval)
    db.add_all(
        [
            Refund(
                id="ref-large-late-1",
                booking_id="bk-late-1",
                payment_id="pay-bk-late-1",
                amount=1200000,
                reason="late_payment",
                status="pending",
                notes="Thanh toán đến sau khi hết giữ chỗ 15 phút (cần 2 Super Admin duyệt).",
            ),
            Refund(
                id="ref-small-demo-1",
                booking_id="bk-hist-2",
                payment_id="pay-bk-hist-2",
                amount=220000,
                reason="customer",
                status="pending",
                requested_by=cust1.id,
                notes="Hoàn tiền 50% hủy suất trước 24-48h (1 Super Admin duyệt).",
            ),
        ]
    )

    # 10. Passport Stamps for Customer 1 (3 distinct crafts -> unlocks DISAN10!)
    db.add_all(
        [
            PassportStamp(
                id="stamp-seed-1",
                user_id=cust1.id,
                provider_id="a0000000-0000-4000-8000-000000000001",
                tour_id="b0000000-0000-4000-8000-000000000001",
                booking_id="bk-hist-1",
                title="Bát Tràng",
                village="Xưởng gốm Hùng",
                craft="Gốm",
                stamped_at=now - timedelta(days=5),
            ),
            PassportStamp(
                id="stamp-seed-2",
                user_id=cust1.id,
                provider_id="a0000000-0000-4000-8000-000000000004",
                tour_id="b0000000-0000-4000-8000-000000000005",
                booking_id="bk-hist-2",
                title="Vạn Phúc",
                village="Khung cửi Vạn Phúc",
                craft="Dệt",
                stamped_at=now - timedelta(days=32),
            ),
            PassportStamp(
                id="stamp-seed-3",
                user_id=cust1.id,
                provider_id="a0000000-0000-4000-8000-000000000009",
                tour_id="b0000000-0000-4000-8000-000000000010",
                booking_id="bk-hist-3",
                title="Hạ Thái",
                village="Sơn mài Hạ Thái",
                craft="Sơn mài",
                stamped_at=now - timedelta(days=61),
            ),
        ]
    )

    # 11. Reviews
    db.add_all(
        [
            Review(
                id="rev-1",
                booking_id="bk-hist-1",
                tour_id="b0000000-0000-4000-8000-000000000001",
                provider_id="a0000000-0000-4000-8000-000000000001",
                user_id=cust1.id,
                visitor_name=cust1.full_name,
                rating=5,
                comment="Chú Hùng hướng dẫn chuốt gốm trên bàn xoay rất kiên nhẫn. Lần đầu tự tay làm được chiếc bát men lam mang về!",
                provider_reply="Cảm ơn Minh Anh đã ghé xưởng! Hẹn bạn quay lại nhận thành phẩm sau khi ra lò nhé.",
                replied_at=now - timedelta(days=4),
                created_at=now - timedelta(days=4),
            ),
            Review(
                id="rev-2",
                booking_id="bk-hist-2",
                tour_id="b0000000-0000-4000-8000-000000000005",
                provider_id="a0000000-0000-4000-8000-000000000004",
                user_id=cust1.id,
                visitor_name=cust1.full_name,
                rating=5,
                comment="Khung cửi gỗ nghe tiếng lách cách rất thư thái, cô Lan chỉ cách phân biệt lụa tơ tằm thật cực dễ hiểu.",
                created_at=now - timedelta(days=30),
            ),
            Review(
                id="rev-3",
                booking_id="bk-hist-3",
                tour_id="b0000000-0000-4000-8000-000000000010",
                provider_id="a0000000-0000-4000-8000-000000000009",
                user_id=cust1.id,
                visitor_name=cust1.full_name,
                rating=5,
                comment="Mài nước tranh sơn mài Hạ Thái thấy lớp vỏ trứng và bạc lá hiện ra rất kỳ công và đáng nhớ.",
                created_at=now - timedelta(days=60),
            ),
            Review(
                id="rev-4",
                booking_id="bk-hist-4",
                tour_id="b0000000-0000-4000-8000-000000000007",
                provider_id="a0000000-0000-4000-8000-000000000006",
                user_id=cust2.id,
                visitor_name=cust2.full_name,
                rating=4,
                comment="In tranh giấy điệp rất thú vị, màu sắc tự nhiên từ hoa hòe và vỏ sò đẹp mắt.",
                created_at=now - timedelta(days=88),
            ),
        ]
    )

    # 12. Sample Interactions for Weekly Ranking
    wk = get_current_week_start_vn()
    for pid, actions in [
        ("a0000000-0000-4000-8000-000000000001", [("share", 5.0), ("follow", 3.0), ("like", 1.0)]),
        ("a0000000-0000-4000-8000-000000000004", [("follow", 3.0), ("like", 1.0)]),
        ("a0000000-0000-4000-8000-000000000006", [("share", 5.0), ("click", 0.5)]),
        ("a0000000-0000-4000-8000-000000000009", [("like", 1.0), ("comment", 2.0)]),
    ]:
        for act, wt in actions:
            db.add(
                Interaction(
                    id=str(uuid.uuid4()),
                    user_id=cust1.id,
                    subject_type="provider",
                    subject_id=pid,
                    action_type=act,
                    weight=wt,
                    week_start=wk,
                    created_at=now,
                )
            )
    db.flush()

    compute_weekly_rankings(db, week_start=wk)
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
