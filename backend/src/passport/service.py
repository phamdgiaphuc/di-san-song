from collections import Counter, defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from src.auth.models import User
from src.common.errors import AppError
from src.common.time_utils import ensure_utc, get_current_week_start_vn, to_utc_iso, utc_now
from src.tour.models import Provider, Tour
from src.tour.service import get_provider_stamp_stats_map, serialize_provider

from .models import Interaction, PassportStamp, Review, WeeklyRanking

INTERACTION_WEIGHTS = {
    "like": 1.0,
    "comment": 2.0,
    "share": 5.0,
    "follow": 3.0,
    "click": 0.5,
}
# Anti-spam: max COUNTED interactions per (user, provider, action, week); extra ones are ignored.
INTERACTION_WEEKLY_CAPS = {"like": 1, "follow": 1, "share": 1, "comment": 3, "click": 5}
MAX_COUNTED_INTERACTIONS_PER_HOUR = 20


def handle_booking_completed_event(db: Session, payload: dict[str, Any]) -> None:
    """Outbox consumer: award exactly 1 PassportStamp to booking.user_id on completion."""
    booking_id = payload.get("booking_id")
    user_id = payload.get("user_id")
    provider_id = payload.get("provider_id")
    tour_id = payload.get("tour_id")
    if not (booking_id and user_id and provider_id and tour_id):
        return

    if db.query(PassportStamp).filter(PassportStamp.booking_id == booking_id).first():
        return

    from src.booking.models import Booking

    # A stamp is proof of on-site attendance: only a booking that was checked in AND completed earns one.
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking or booking.user_id != user_id or booking.status != "completed" or booking.checked_in_at is None:
        return

    provider = db.query(Provider).filter(Provider.id == provider_id).first()
    tour = db.query(Tour).filter(Tour.id == tour_id).first()
    if not provider or not tour:
        return

    db.add(
        PassportStamp(
            user_id=user_id,
            provider_id=provider.id,
            tour_id=tour.id,
            booking_id=booking_id,
            title=provider.stamp_title or provider.business_name,
            village=provider.business_name,
            craft=tour.craft,
            geo_verified=False,
            stamped_at=utc_now(),
        )
    )
    db.flush()


def compute_passport_summary(db: Session, user_id: str) -> dict[str, Any]:
    stamps = (
        db.query(PassportStamp)
        .filter(PassportStamp.user_id == user_id)
        .order_by(PassportStamp.stamped_at.desc())
        .all()
    )
    total_stamps = len(stamps)
    distinct_crafts = len({s.craft for s in stamps})

    if total_stamps >= 20:
        level = "legend"
        level_label = "Huyền thoại Di sản"
    elif total_stamps >= 5:
        level = "ambassador"
        level_label = "Đại sứ Di sản Sống"
    else:
        level = "explorer"
        level_label = "Người khám phá"

    from src.booking.models import Booking, VOUCHER_CONSUMING_STATUSES

    used_vouchers = sorted(
        {
            str(code).strip().upper()
            for (code,) in db.query(Booking.voucher_code)
            .filter(
                Booking.user_id == user_id,
                Booking.voucher_code.is_not(None),
                Booking.status.in_(VOUCHER_CONSUMING_STATUSES),
            )
            .all()
            if code
        }
    )
    used_voucher_set = set(used_vouchers)

    earned_vouchers: list[str] = []
    if distinct_crafts >= 3:
        earned_vouchers.append("DISAN10")
    if total_stamps >= 5:
        earned_vouchers.append("DISAN15")
    unlocked_vouchers = [v for v in earned_vouchers if v not in used_voucher_set]

    badges = [
        {
            "id": "badge-starter",
            "title": "Khách hành trình đầu tiên",
            "description": "Hoàn tất buổi học đầu tiên và nhận con dấu làng nghề.",
            "requirement_label": "1 con dấu",
            "unlocked": total_stamps >= 1,
            "progress_current": min(1, total_stamps),
            "progress_target": 1,
            "reward_code": None,
            "reward_used": False,
        },
        {
            "id": "badge-apprentice",
            "title": "Nghệ nhân tập sự",
            "description": "Khám phá đủ 3 nghề thủ công khác nhau để mở khóa mã giảm 10%.",
            "requirement_label": "3 nghề khác nhau",
            "unlocked": distinct_crafts >= 3,
            "progress_current": min(3, distinct_crafts),
            "progress_target": 3,
            "reward_code": "DISAN10" if distinct_crafts >= 3 else None,
            "reward_used": "DISAN10" in used_voucher_set,
        },
        {
            "id": "badge-ambassador",
            "title": "Đại sứ Di sản Sống",
            "description": "Sưu tầm từ 5 con dấu làng nghề trở lên để mở khóa mã giảm 15%.",
            "requirement_label": "5 con dấu",
            "unlocked": total_stamps >= 5,
            "progress_current": min(5, total_stamps),
            "progress_target": 5,
            "reward_code": "DISAN15" if total_stamps >= 5 else None,
            "reward_used": "DISAN15" in used_voucher_set,
        },
    ]

    return {
        "level": level,
        "level_label": level_label,
        "total_stamps": total_stamps,
        "distinct_crafts": distinct_crafts,
        "unlocked_vouchers": unlocked_vouchers,
        "used_vouchers": used_vouchers,
        "badges": badges,
        "stamps": [
            {
                "id": s.id,
                "visitor_id": s.user_id,
                "provider_id": s.provider_id,
                "tour_id": s.tour_id,
                "booking_id": s.booking_id,
                "title": s.title,
                "village": s.village,
                "craft": s.craft,
                "geo_verified": s.geo_verified,
                "stamped_at": to_utc_iso(s.stamped_at),
            }
            for s in stamps
        ],
    }


def validate_voucher_for_user(
    db: Session, user_id: str, voucher_code: str | None
) -> tuple[str | None, int]:
    """Validate DISAN10 / DISAN15 against user's earned passport stamps."""
    if not voucher_code or not voucher_code.strip():
        return None, 0
    code = voucher_code.strip().upper()
    from src.booking.models import VOUCHER_CONSUMING_STATUSES, Booking

    if code in ("DISAN10", "DISAN15") and (
        db.query(Booking)
        .filter(
            Booking.user_id == user_id,
            Booking.voucher_code == code,
            Booking.status.in_(VOUCHER_CONSUMING_STATUSES),
        )
        .first()
    ):
        raise AppError(409, "VOUCHER_ALREADY_USED", f"Mã {code} chỉ được dùng 1 lần cho mỗi tài khoản.")
    summary = compute_passport_summary(db, user_id)
    if code == "DISAN10":
        if "DISAN10" not in summary["unlocked_vouchers"]:
            raise AppError(
                400,
                "VALIDATION_ERROR",
                "Mã DISAN10 yêu cầu sưu tầm ít nhất 3 nghề thủ công khác nhau trong Hộ chiếu Di sản.",
            )
        return "DISAN10", 10
    if code == "DISAN15":
        if "DISAN15" not in summary["unlocked_vouchers"]:
            raise AppError(
                400,
                "VALIDATION_ERROR",
                "Mã DISAN15 yêu cầu tối thiểu 5 con dấu trong Hộ chiếu Di sản.",
            )
        return "DISAN15", 15
    raise AppError(400, "VALIDATION_ERROR", f"Mã ưu đãi '{code}' không hợp lệ.")


def record_provider_interaction(
    db: Session, *, user_id: str, provider_id: str, action_type: str
) -> dict[str, Any]:
    if action_type not in INTERACTION_WEIGHTS:
        raise AppError(422, "VALIDATION_ERROR", "Loại tương tác không hợp lệ.")
    provider = db.query(Provider).filter(Provider.id == provider_id).first()
    owner = db.query(User).filter(User.id == provider.user_id).first() if provider else None
    if (
        not provider
        or provider.verification_status != "approved"
        or not provider.is_active
        or not owner
        or owner.status != "active"
        or owner.deleted_at is not None
    ):
        raise AppError(404, "NOT_FOUND", "Không tìm thấy làng nghề.")
    if provider.user_id == user_id:
        raise AppError(403, "SELF_INTERACTION", "Làng nghề không thể tự tương tác với chính mình.")

    week_start = get_current_week_start_vn()
    already = (
        db.query(Interaction)
        .filter(
            Interaction.user_id == user_id,
            Interaction.subject_type == "provider",
            Interaction.subject_id == provider_id,
            Interaction.action_type == action_type,
            Interaction.week_start == week_start,
        )
        .count()
    )
    if already >= INTERACTION_WEEKLY_CAPS[action_type]:
        return {"ok": True, "counted": False, "week_start": week_start, "weight": 0.0}

    last_hour = (
        db.query(Interaction)
        .filter(Interaction.user_id == user_id, Interaction.created_at >= utc_now() - timedelta(hours=1))
        .count()
    )
    if last_hour >= MAX_COUNTED_INTERACTIONS_PER_HOUR:
        raise AppError(429, "RATE_LIMITED", "Bạn tương tác quá nhanh. Vui lòng thử lại sau.")

    item = Interaction(
        user_id=user_id,
        subject_type="provider",
        subject_id=provider_id,
        action_type=action_type,
        weight=INTERACTION_WEIGHTS[action_type],
        week_start=week_start,
        created_at=utc_now(),
    )
    db.add(item)
    db.commit()
    return {"ok": True, "counted": True, "week_start": week_start, "weight": item.weight}


def compute_weekly_rankings(
    db: Session, week_start: str | None = None
) -> list[dict[str, Any]]:
    """Compute PRD FR-010 weekly ranking: Total = 0.4 * Social + 0.6 * Experience + anti-cheat flags."""
    from src.booking.models import Booking

    target_week = week_start or get_current_week_start_vn()
    providers = (
        db.query(Provider)
        .join(User, User.id == Provider.user_id)
        .filter(
            Provider.verification_status == "approved",
            Provider.is_active.is_(True),
            User.status == "active",
            User.deleted_at.is_(None),
        )
        .all()
    )
    active_provider_ids = {p.id for p in providers}
    # Purge stale snapshot entries for providers that are no longer active/approved.
    stale_q = db.query(WeeklyRanking).filter(
        WeeklyRanking.subject_type == "provider",
        WeeklyRanking.week_start == target_week,
    )
    if active_provider_ids:
        stale_q = stale_q.filter(~WeeklyRanking.subject_id.in_(active_provider_ids))
    stale_q.delete(synchronize_session=False)
    reviews_all = (
        db.query(Review)
        .join(User, User.id == Review.user_id)
        .filter(User.deleted_at.is_(None))
        .all()
    )
    completed_all = (
        db.query(Booking)
        .join(User, User.id == Booking.user_id)
        .filter(Booking.status == "completed", User.deleted_at.is_(None))
        .all()
    )
    interactions_week = (
        db.query(Interaction)
        .join(User, User.id == Interaction.user_id)
        .filter(
            Interaction.subject_type == "provider",
            Interaction.week_start == target_week,
            User.deleted_at.is_(None),
        )
        .all()
    )

    rev_by_prov: dict[str, list[Review]] = defaultdict(list)
    for r in reviews_all:
        rev_by_prov[r.provider_id].append(r)

    comp_by_prov: dict[str, int] = Counter(b.provider_id for b in completed_all)
    inter_by_prov: dict[str, list[Interaction]] = defaultdict(list)
    for it in interactions_week:
        inter_by_prov[it.subject_id].append(it)

    computed_rows: list[tuple[Provider, float, float, float, float, int, int, list[str]]] = []
    now = utc_now()
    for p in providers:
        prov_revs = rev_by_prov[p.id]
        review_count = len(prov_revs)
        avg_rating = (
            round(sum(r.rating for r in prov_revs) / review_count, 2)
            if review_count > 0
            else 0.0
        )
        completed_count = comp_by_prov[p.id]

        prov_interactions = inter_by_prov[p.id]
        # Social score = like*1 + comment*2 + share*5 + follow*3 + click*0.5
        social_score = round(sum(i.weight for i in prov_interactions), 2)
        # Experience score (FR-010): rating*2 + reviews*1 + completion*1
        experience_score = round(avg_rating * 2.0 + review_count * 1.0 + completed_count * 1.0, 2)
        total_score = round(0.4 * social_score + 0.6 * experience_score, 2)

        # Anti-cheat heuristics
        flags: list[str] = []
        user_24h_counts = Counter(
            i.user_id
            for i in prov_interactions
            if (now - ensure_utc(i.created_at)) <= timedelta(hours=24)
        )
        if any(cnt > 10 for cnt in user_24h_counts.values()):
            flags.append("HIGH_FREQUENCY_USER_INTERACTION")

        five_stars = sorted(
            [ensure_utc(r.created_at) for r in prov_revs if r.rating == 5]
        )
        for idx in range(len(five_stars) - 2):
            if (five_stars[idx + 2] - five_stars[idx]) <= timedelta(minutes=10):
                flags.append("BURST_5STAR_REVIEWS")
                break

        if social_score >= 30 and completed_count == 0:
            flags.append("SOCIAL_WITHOUT_COMPLETIONS")

        computed_rows.append(
            (p, social_score, experience_score, total_score, avg_rating, review_count, completed_count, flags)
        )

    computed_rows.sort(key=lambda x: (x[3], x[6], x[4]), reverse=True)

    existing_by_provider = {
        row.subject_id: row
        for row in db.query(WeeklyRanking)
        .filter(
            WeeklyRanking.subject_type == "provider",
            WeeklyRanking.week_start == target_week,
        )
        .all()
    }

    stamp_map = get_provider_stamp_stats_map(db, active_provider_ids)
    result: list[dict[str, Any]] = []
    for pos, (p, social, exp_s, total, avg_r, rev_cnt, comp_cnt, flags) in enumerate(
        computed_rows, start=1
    ):
        existing = existing_by_provider.get(p.id)
        if existing:
            existing.social_score = social
            existing.experience_score = exp_s
            existing.total_score = total
            existing.rank_position = pos
            existing.avg_rating = avg_r
            existing.review_count = rev_cnt
            existing.completed_bookings = comp_cnt
            existing.anti_cheat_flags = flags
            existing.computed_at = now
        else:
            db.add(
                WeeklyRanking(
                    subject_type="provider",
                    subject_id=p.id,
                    week_start=target_week,
                    social_score=social,
                    experience_score=exp_s,
                    total_score=total,
                    rank_position=pos,
                    avg_rating=avg_r,
                    review_count=rev_cnt,
                    completed_bookings=comp_cnt,
                    anti_cheat_flags=flags,
                    computed_at=now,
                )
            )
        new_comm = int(round(social))
        new_exp = int(round(exp_s))
        if p.community_score != new_comm:
            p.community_score = new_comm
        if p.experience_score != new_exp:
            p.experience_score = new_exp
        result.append(
            {
                "rank": pos,
                "week_start": target_week,
                "provider": serialize_provider(p, stamp_stats=stamp_map.get(p.id)),
                "social_score": social,
                "experience_score": exp_s,
                "weekly_score": total,
                "avg_rating": avg_r,
                "review_count": rev_cnt,
                "completed_bookings": comp_cnt,
                "anti_cheat_flags": flags,
            }
        )

    db.flush()
    return result


def get_ranking_snapshot(db: Session, week_start: str | None = None) -> dict[str, Any]:
    """Read-only leaderboard from the stored weekly snapshot (never recomputes or writes)."""
    target_week = week_start or get_current_week_start_vn()
    def _query_week(wk: str):
        return (
            db.query(WeeklyRanking, Provider)
            .join(Provider, Provider.id == WeeklyRanking.subject_id)
            .join(User, User.id == Provider.user_id)
            .filter(
                WeeklyRanking.subject_type == "provider",
                WeeklyRanking.week_start == wk,
                Provider.verification_status == "approved",
                Provider.is_active.is_(True),
                User.status == "active",
                User.deleted_at.is_(None),
            )
            .order_by(WeeklyRanking.rank_position.asc())
            .all()
        )

    rows = _query_week(target_week)
    if not rows and week_start is None:
        latest_week = (
            db.query(WeeklyRanking.week_start)
            .filter(WeeklyRanking.subject_type == "provider")
            .order_by(WeeklyRanking.week_start.desc())
            .first()
        )
        if latest_week and latest_week[0] != target_week:
            target_week = latest_week[0]
            rows = _query_week(target_week)
    stamp_map = get_provider_stamp_stats_map(db, [p.id for _, p in rows])
    entries = [
        {
            "rank": r.rank_position,
            "week_start": target_week,
            "provider": serialize_provider(p, stamp_stats=stamp_map.get(p.id)),
            "social_score": r.social_score,
            "experience_score": r.experience_score,
            "weekly_score": r.total_score,
            "avg_rating": r.avg_rating,
            "review_count": r.review_count,
            "completed_bookings": r.completed_bookings,
            "anti_cheat_flags": r.anti_cheat_flags or [],
        }
        for r, p in rows
    ]
    return {"week_start": target_week, "entries": entries}


def refresh_rankings_if_stale(db: Session, max_age_minutes: int = 10) -> bool:
    """Scheduler hook: recompute the current week's snapshot when missing or older than max_age."""
    week = get_current_week_start_vn()
    newest = (
        db.query(WeeklyRanking.computed_at)
        .filter(WeeklyRanking.week_start == week)
        .order_by(WeeklyRanking.computed_at.desc())
        .first()
    )
    if newest and utc_now() - ensure_utc(newest[0]) < timedelta(minutes=max_age_minutes):
        return False
    compute_weekly_rankings(db, week_start=week)
    return True


def serialize_review(r: Review) -> dict[str, Any]:
    return {
        "id": r.id,
        "booking_id": r.booking_id,
        "tour_id": r.tour_id,
        "provider_id": r.provider_id,
        "visitor_id": r.user_id,
        "visitor_name": r.visitor_name,
        "rating": r.rating,
        "comment": r.comment,
        "provider_reply": r.provider_reply,
        "replied_at": to_utc_iso(r.replied_at),
        "created_at": to_utc_iso(r.created_at),
    }


def list_public_reviews(
    db: Session,
    *,
    tour_id: str | None = None,
    provider_id: str | None = None,
    limit: int | None = None,
    offset: int = 0,
) -> list[dict[str, Any]]:
    """Return public reviews belonging only to active approved providers and non-deleted users."""
    owner_user = aliased(User)
    author_user = aliased(User)
    query = (
        db.query(Review)
        .join(Provider, Provider.id == Review.provider_id)
        .join(owner_user, owner_user.id == Provider.user_id)
        .join(author_user, author_user.id == Review.user_id)
        .filter(
            Provider.verification_status == "approved",
            Provider.is_active.is_(True),
            owner_user.status == "active",
            owner_user.deleted_at.is_(None),
            author_user.status != "deleted",
            author_user.deleted_at.is_(None),
        )
    )
    if tour_id:
        query = query.filter(Review.tour_id == tour_id)
    if provider_id:
        query = query.filter(Review.provider_id == provider_id)
    query = query.order_by(Review.created_at.desc())
    if offset:
        query = query.offset(offset)
    if limit is not None:
        query = query.limit(limit)
    rows = query.all()
    return [serialize_review(r) for r in rows]


def submit_review(
    db: Session,
    *,
    booking_id: str,
    user_id: str,
    user_name: str,
    rating: int,
    comment: str,
) -> dict[str, Any]:
    from src.booking.models import Booking

    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đơn đặt suất.")
    if booking.user_id != user_id:
        raise AppError(403, "NOT_OWNER", "Bạn chỉ có thể đánh giá đơn đặt của chính mình.")
    if booking.status not in ("checked_in", "completed"):
        raise AppError(409, "BAD_STATE", "Chỉ khách đã check-in tại làng nghề mới có thể đánh giá.")
    if db.query(Review).filter(Review.booking_id == booking.id).first():
        raise AppError(409, "CONFLICT", "Bạn đã gửi đánh giá cho buổi trải nghiệm này.")
    if not (1 <= rating <= 5):
        raise AppError(422, "VALIDATION_ERROR", "Số sao đánh giá phải từ 1 đến 5.")
    clean_comment = comment.strip()
    if not clean_comment:
        raise AppError(422, "VALIDATION_ERROR", "Vui lòng nhập nội dung đánh giá.")

    review = Review(
        booking_id=booking.id,
        tour_id=booking.tour_id,
        provider_id=booking.provider_id,
        user_id=user_id,
        visitor_name=user_name,
        rating=rating,
        comment=clean_comment,
        created_at=utc_now(),
    )
    db.add(review)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(409, "CONFLICT", "Bạn đã gửi đánh giá cho buổi trải nghiệm này.") from exc
    db.refresh(review)
    return serialize_review(review)


def reply_to_review(
    db: Session, *, review_id: str, provider: Provider, reply_text: str
) -> dict[str, Any]:
    review = db.query(Review).filter(Review.id == review_id).first()
    if not review:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy đánh giá.")
    if review.provider_id != provider.id:
        raise AppError(403, "NOT_OWNER", "Bạn chỉ có thể phản hồi đánh giá thuộc làng nghề của mình.")
    clean = reply_text.strip()
    if not clean:
        raise AppError(422, "VALIDATION_ERROR", "Nội dung phản hồi không được để trống.")
    review.provider_reply = clean
    review.replied_at = utc_now()
    db.commit()
    db.refresh(review)
    return serialize_review(review)
