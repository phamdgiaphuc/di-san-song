from datetime import timedelta
from sqlalchemy.orm import Session
from src.booking.models import Booking
from src.payment.models import Payment, Refund


def seed_bookings(db: Session, now, cust1, cust2, slot_objs) -> None:
    """Historical and active bookings plus demo refunds."""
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
        seed_slot = slot_objs.get(b["slot_id"])
        bk = Booking(
            id=b["id"],
            code=b["code"],
            user_id=b["user_id"],
            session_id=b["slot_id"],
            tour_id=b["tour_id"],
            provider_id=b["provider_id"],
            slot_date=seed_slot.date if seed_slot else None,
            slot_start_time=seed_slot.start_time if seed_slot else None,
            slot_start_at=seed_slot.start_at if seed_slot else None,
            slot_end_at=seed_slot.end_at if seed_slot else None,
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

    # Seed pending refunds: 1 large (> 1,000,000 -> requires dry-run HMAC) + 1 small (<= 1,000,000)
    db.add_all(
        [
            Refund(
                id="ref-large-late-1",
                booking_id="bk-late-1",
                payment_id="pay-bk-late-1",
                amount=1200000,
                reason="late_payment",
                status="pending",
                notes="Thanh toán đến sau khi hết giữ chỗ 15 phút (cần Dry-run HMAC trước khi Super Admin duyệt).",
            ),
            Refund(
                id="ref-small-demo-1",
                booking_id="bk-hist-2",
                payment_id="pay-bk-hist-2",
                amount=220000,
                reason="customer",
                status="pending",
                requested_by=cust1.id,
                notes="Hoàn tiền 50% hủy suất trước 24-48h (Super Admin duyệt).",
            ),
        ]
    )
