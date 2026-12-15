from datetime import timedelta
from sqlalchemy.orm import Session
from src.common.time_utils import (
    get_vn_date_str,
    parse_vn_slot_datetime,
)
from src.tour.models import Tour, TourSession
from src.tour.service import CRAFT_TO_CATEGORY, DEFAULT_IMAGE_BY_CRAFT, slugify


def seed_tours(db: Session, now) -> None:
    """Demo tours."""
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


def seed_sessions(db: Session) -> list[TourSession]:
    """Future tour sessions (dynamic dates). Returns the created sessions."""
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
    return slot_objs
