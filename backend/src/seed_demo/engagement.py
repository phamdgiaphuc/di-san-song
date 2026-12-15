import uuid
from datetime import timedelta
from sqlalchemy.orm import Session
from src.common.time_utils import (
    get_current_week_start_vn,
)
from src.passport.models import Interaction, PassportStamp, Review
from src.passport.service import compute_weekly_rankings


def seed_passport_stamps(db: Session, now, cust1) -> None:
    """Passport stamps for customer 1."""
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


def seed_reviews(db: Session, now, cust1, cust2) -> None:
    """Demo reviews."""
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


def seed_interactions(db: Session, now, cust1, sa1) -> None:
    """Sample interactions for the weekly ranking."""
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
    db.commit()
