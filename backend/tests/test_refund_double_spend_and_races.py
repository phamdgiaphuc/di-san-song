"""Regression tests for Issue 2.3: double-refund prevention and atomic refund state transitions."""

from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import update

from src.audit.models import AuditLog
from src.audit.service import verify_audit_chain
from src.booking.models import Booking
from src.common.errors import AppError
from src.common.time_utils import utc_now
from src.payment import service as payment_service
from src.payment.adapter import GatewayRefundResult
from src.payment.models import Payment, Refund
from src.tour.models import TourSession
from tests.conftest import login_admin, login_public

TOUR_1 = "b0000000-0000-4000-8000-000000000001"
_SLOT_SEQ = 0


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_paid_cancelled_refund(
    test_env, *, amount_override: int | None = None, status: str = "pending", attempt: int = 1
) -> tuple[str, str, str]:
    """Create a real paid booking + payment + refund row and return (booking_id, payment_id, refund_id)."""
    global _SLOT_SEQ
    _SLOT_SEQ += 1
    pub = test_env["public"]
    SessionLocal = test_env["SessionLocal"]

    cust = login_public(pub, "0901234567", "password123")
    h_cust = _auth(cust["access_token"])

    with SessionLocal() as db:
        start_at = utc_now() + timedelta(hours=72 + _SLOT_SEQ * 2)
        slot = TourSession(
            id=f"slot-ref23-{uuid.uuid4().hex[:8]}",
            tour_id=TOUR_1,
            date=start_at.strftime("%Y-%m-%d"),
            start_time=f"{start_at.hour:02d}:{start_at.minute:02d}",
            start_at=start_at,
            end_at=start_at + timedelta(hours=2),
            capacity=10,
            booked_count=0,
            status="open",
            is_locked=False,
        )
        db.add(slot)
        db.commit()
        slot_id = slot.id

    bk_res = pub.post(
        "/api/v1/bookings",
        headers={**h_cust, "Idempotency-Key": f"ref23-{uuid.uuid4().hex[:10]}"},
        json={
            "tour_id": TOUR_1,
            "slot_id": slot_id,
            "guests": 1,
            "visitor_name": "Nguyễn Minh Anh",
            "visitor_cccd": "001201012345",
            "visitor_phone": "0901234567",
            "visitor_email": "customer@disansong.vn",
        },
    )
    assert bk_res.status_code == 201, bk_res.text
    bk = bk_res.json()["booking"]
    pay_res = pub.post(f"/api/v1/dev/mock-gateway/{bk['order_ref']}/complete?status=PAID")
    assert pay_res.status_code == 200, pay_res.text

    can_res = pub.post(f"/api/v1/bookings/{bk['id']}/cancel", headers=h_cust)
    assert can_res.status_code == 200, can_res.text

    with SessionLocal() as db:
        pay = db.query(Payment).filter(Payment.booking_id == bk["id"]).one()
        ref = db.query(Refund).filter(Refund.booking_id == bk["id"]).one()
        if amount_override is not None:
            ref.amount = amount_override
        ref.status = status
        ref.attempt = attempt
        db.commit()
        return bk["id"], pay.id, ref.id


def test_process_approved_refunds_commits_processing_before_gateway_and_blocks_overlap(
    test_env, monkeypatch
):
    SessionLocal = test_env["SessionLocal"]
    _bk_id, pay_id, refund_id = _create_paid_cancelled_refund(test_env, status="approved")

    gateway_calls: list[str] = []
    seen_status_in_other_session: list[str] = []
    overlap_results: list[int] = []

    class _SpyAdapter:
        def refund(self, *, refund_request_id: str, payment_reference: str, amount: int, reason: str):
            gateway_calls.append(refund_request_id)
            # Independent DB session MUST observe status == 'processing' already committed BEFORE I/O completes.
            with SessionLocal() as other_db:
                row = other_db.get(Refund, refund_id)
                assert row is not None
                seen_status_in_other_session.append(row.status)
                # Overlapping worker running concurrently must NOT pick up the same refund again.
                overlap_completed = payment_service.process_approved_refunds(other_db)
                overlap_results.append(len(overlap_completed))
            return GatewayRefundResult(outcome="done", gateway_refund_id="GW-COMMIT-FIRST-1")

    monkeypatch.setattr(payment_service, "get_payment_adapter", lambda: _SpyAdapter())

    with SessionLocal() as db:
        completed = payment_service.process_approved_refunds(db)
        assert len(completed) == 1
        assert completed[0].id == refund_id
        assert completed[0].status == "done"
        assert completed[0].gateway_refund_id == "GW-COMMIT-FIRST-1"

        # Simulate a later job failing and rolling back the session after process_approved_refunds returned.
        db.rollback()

    assert gateway_calls == [f"{refund_id}:1"]
    assert seen_status_in_other_session == ["processing"]
    assert overlap_results == [0]

    with SessionLocal() as verify_db:
        row = verify_db.get(Refund, refund_id)
        pay = verify_db.get(Payment, pay_id)
        assert row is not None and row.status == "done"
        assert pay is not None and pay.status == "refunded"
        # Next scheduler tick must not re-call gateway.
        assert payment_service.process_approved_refunds(verify_db) == []
    assert len(gateway_calls) == 1


def test_process_approved_refunds_no_double_refund_on_gateway_error_or_post_io_db_rollback(
    test_env, monkeypatch
):
    SessionLocal = test_env["SessionLocal"]
    _bk1, _pay1, ref_timeout_id = _create_paid_cancelled_refund(test_env, status="approved")
    _bk2, _pay2, ref_ok_id = _create_paid_cancelled_refund(test_env, status="approved")
    _bk3, _pay3, ref_db_fail_id = _create_paid_cancelled_refund(test_env, status="approved")

    calls_by_refund: dict[str, int] = {}

    class _FaultyAdapter:
        def refund(self, *, refund_request_id: str, payment_reference: str, amount: int, reason: str):
            rid = refund_request_id.split(":", 1)[0]
            calls_by_refund[rid] = calls_by_refund.get(rid, 0) + 1
            if rid == ref_timeout_id:
                raise RuntimeError("simulated gateway timeout after remote charge")
            return GatewayRefundResult(outcome="done", gateway_refund_id=f"GW-{rid[:8]}")

    monkeypatch.setattr(payment_service, "get_payment_adapter", lambda: _FaultyAdapter())

    # 1. Gateway exception on ref_timeout_id must keep it in 'processing' (NOT revert to 'approved')
    #    while still completing ref_ok_id cleanly.
    with SessionLocal() as db:
        # Hold ref_db_fail_id back as pending for phase 2
        db.get(Refund, ref_db_fail_id).status = "pending"
        db.commit()

        completed = payment_service.process_approved_refunds(db)
        assert [r.id for r in completed] == [ref_ok_id]

    with SessionLocal() as db:
        assert db.get(Refund, ref_timeout_id).status == "processing"
        assert db.get(Refund, ref_ok_id).status == "done"
        # Re-running scheduler must NEVER re-call gateway for ref_timeout_id!
        assert payment_service.process_approved_refunds(db) == []
    assert calls_by_refund[ref_timeout_id] == 1
    assert calls_by_refund[ref_ok_id] == 1

    # 2. DB failure & rollback AFTER gateway already returned 'done' must leave ref_db_fail_id
    #    in 'processing' (never reverted to 'approved'), preventing a second gateway refund.
    orig_sync = payment_service._sync_payment_refund_status

    def _boom_sync(_db, _payment, _booking_id):
        raise RuntimeError("simulated DB failure after gateway refund")

    monkeypatch.setattr(payment_service, "_sync_payment_refund_status", _boom_sync)

    with SessionLocal() as db:
        db.get(Refund, ref_db_fail_id).status = "approved"
        db.commit()
        with pytest.raises(RuntimeError, match="simulated DB failure"):
            payment_service.process_approved_refunds(db)

    monkeypatch.setattr(payment_service, "_sync_payment_refund_status", orig_sync)

    with SessionLocal() as db:
        assert db.get(Refund, ref_db_fail_id).status == "processing"
        assert payment_service.process_approved_refunds(db) == []
    assert calls_by_refund[ref_db_fail_id] == 1


def test_process_approved_refunds_does_not_overwrite_concurrent_admin_reconcile(
    test_env, monkeypatch
):
    SessionLocal = test_env["SessionLocal"]
    adm = test_env["admin"]
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    admin_id = sa["user"]["id"]

    _bk_id, _pay_id, refund_id = _create_paid_cancelled_refund(test_env, status="approved")

    class _RacingAdapter:
        def refund(self, *, refund_request_id: str, payment_reference: str, amount: int, reason: str):
            # Admin reconciles the committed 'processing' refund before gateway returns.
            with SessionLocal() as admin_db:
                payment_service.reconcile_refund(
                    admin_db,
                    refund_id=refund_id,
                    admin_id=admin_id,
                    outcome="done",
                    gateway_refund_id="GW-MANUAL-ADMIN",
                    reason="Admin đối soát trước khi gateway phản hồi",
                )
                admin_db.commit()
            return GatewayRefundResult(outcome="done", gateway_refund_id="GW-LATE-AUTO")

    monkeypatch.setattr(payment_service, "get_payment_adapter", lambda: _RacingAdapter())

    with SessionLocal() as db:
        completed = payment_service.process_approved_refunds(db)
        assert completed == []

    with SessionLocal() as db:
        row = db.get(Refund, refund_id)
        assert row is not None
        assert row.status == "done"
        assert row.gateway_refund_id == "GW-MANUAL-ADMIN"


def _inject_competing_refund_update_before_claim(db, monkeypatch, *, refund_id: str, competing_values: dict):
    """Intercept the first conditional UPDATE on refunds in `db` and commit a competing transition first."""
    orig_execute = db.execute
    injected = {"done": False}

    def _wrapped_execute(statement, *args, **kwargs):
        tbl = getattr(statement, "table", None)
        if not injected["done"] and getattr(tbl, "name", None) == "refunds":
            injected["done"] = True
            orig_execute(
                update(Refund)
                .where(Refund.id == refund_id)
                .values(**competing_values)
                .execution_options(synchronize_session=False)
            )
            db.commit()
        return orig_execute(statement, *args, **kwargs)

    monkeypatch.setattr(db, "execute", _wrapped_execute)


def test_decide_refund_atomic_update_blocks_concurrent_approve_and_reject_races(
    test_env, monkeypatch
):
    SessionLocal = test_env["SessionLocal"]
    adm = test_env["admin"]
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    admin_id = sa["user"]["id"]

    # Case 1: Concurrent approve wins before second approve reaches UPDATE
    _bk1, _pay1, ref1_id = _create_paid_cancelled_refund(test_env, status="pending")
    with SessionLocal() as db:
        _inject_competing_refund_update_before_claim(
            db,
            monkeypatch,
            refund_id=ref1_id,
            competing_values={"status": "approved", "approved_by": admin_id, "notes": "winner-approve"},
        )
        with pytest.raises(AppError) as exc_info:
            payment_service.decide_refund(
                db,
                refund_id=ref1_id,
                admin_id=admin_id,
                action="approve",
                notes="loser-approve",
            )
        assert exc_info.value.status_code == 409
        assert exc_info.value.code == "BAD_STATE"
        assert "approved" in exc_info.value.message

    with SessionLocal() as db:
        row = db.get(Refund, ref1_id)
        assert row is not None and row.status == "approved" and row.notes == "winner-approve"
        assert (
            db.query(AuditLog)
            .filter(AuditLog.entity_id == ref1_id, AuditLog.action == "REFUND_APPROVE")
            .count()
            == 0
        )

    # Case 2: Concurrent approve wins before reject reaches UPDATE -> booking.refund_amount NOT cleared
    bk2, _pay2, ref2_id = _create_paid_cancelled_refund(test_env, status="pending")
    with SessionLocal() as db:
        orig_refund_amt = db.get(Booking, bk2).refund_amount
        assert orig_refund_amt > 0
        _inject_competing_refund_update_before_claim(
            db,
            monkeypatch,
            refund_id=ref2_id,
            competing_values={"status": "approved", "approved_by": admin_id, "notes": "winner-first"},
        )
        with pytest.raises(AppError) as exc_info:
            payment_service.decide_refund(
                db,
                refund_id=ref2_id,
                admin_id=admin_id,
                action="reject",
                notes="loser-reject",
            )
        assert exc_info.value.status_code == 409
        assert exc_info.value.code == "BAD_STATE"

    with SessionLocal() as db:
        assert db.get(Refund, ref2_id).status == "approved"
        assert db.get(Booking, bk2).refund_amount == orig_refund_amt
        assert (
            db.query(AuditLog)
            .filter(AuditLog.entity_id == ref2_id, AuditLog.action == "REFUND_REJECT")
            .count()
            == 0
        )


def test_reconcile_and_retry_refund_atomic_conditional_update_and_happy_paths(
    test_env, monkeypatch
):
    SessionLocal = test_env["SessionLocal"]
    adm = test_env["admin"]
    sa = login_admin(adm, "admin@disansong.vn", "Admin@123456")
    admin_id = sa["user"]["id"]
    h_sa = _auth(sa["access_token"])

    # 1. reconcile_refund race: competing reconcile already moved processing -> done
    _bk1, _pay1, ref_rec_id = _create_paid_cancelled_refund(test_env, status="processing")
    with SessionLocal() as db:
        _inject_competing_refund_update_before_claim(
            db,
            monkeypatch,
            refund_id=ref_rec_id,
            competing_values={"status": "done", "gateway_refund_id": "GW-WINNER-REC"},
        )
        with pytest.raises(AppError) as exc_info:
            payment_service.reconcile_refund(
                db,
                refund_id=ref_rec_id,
                admin_id=admin_id,
                outcome="done",
                gateway_refund_id="GW-LOSER-REC",
                reason="Đối soát song song bị thua race",
            )
        assert exc_info.value.status_code == 409
        assert exc_info.value.code == "BAD_STATE"

    with SessionLocal() as db:
        row = db.get(Refund, ref_rec_id)
        assert row is not None and row.status == "done" and row.gateway_refund_id == "GW-WINNER-REC"
        assert (
            db.query(AuditLog)
            .filter(AuditLog.entity_id == ref_rec_id, AuditLog.action == "REFUND_RECONCILE")
            .count()
            == 0
        )

    # 2. retry_refund race (including ABA where attempt already incremented to 2 and failed again)
    _bk2, _pay2, ref_retry_id = _create_paid_cancelled_refund(test_env, status="failed", attempt=1)
    with SessionLocal() as db:
        _inject_competing_refund_update_before_claim(
            db,
            monkeypatch,
            refund_id=ref_retry_id,
            competing_values={"status": "failed", "attempt": 2},
        )
        with pytest.raises(AppError) as exc_info:
            payment_service.retry_refund(
                db,
                refund_id=ref_retry_id,
                admin_id=admin_id,
                reason="Thử lại song song bị ABA",
            )
        assert exc_info.value.status_code == 409
        assert exc_info.value.code == "BAD_STATE"

    with SessionLocal() as db:
        row = db.get(Refund, ref_retry_id)
        assert row is not None and row.status == "failed" and row.attempt == 2
        assert (
            db.query(AuditLog)
            .filter(AuditLog.entity_id == ref_retry_id, AuditLog.action == "REFUND_RETRY")
            .count()
            == 0
        )

    # 3. Normal HTTP API happy paths: reconcile processing -> failed -> retry -> pending -> approve -> reconcile done
    bk3, pay3, ref_flow_id = _create_paid_cancelled_refund(test_env, status="processing", attempt=1)
    r_rec_fail = adm.post(
        f"/api/v1/admin/refunds/{ref_flow_id}/reconcile",
        headers=h_sa,
        json={"outcome": "failed", "reason": "Gateway báo thất bại"},
    )
    assert r_rec_fail.status_code == 200, r_rec_fail.text
    assert r_rec_fail.json()["refund"]["status"] == "failed"

    r_retry = adm.post(
        f"/api/v1/admin/refunds/{ref_flow_id}/retry",
        headers=h_sa,
        json={"reason": "Thử lại lần 2"},
    )
    assert r_retry.status_code == 200, r_retry.text
    assert r_retry.json()["refund"]["status"] == "pending"
    assert r_retry.json()["refund"]["attempt"] == 2

    # Second retry while pending -> 409 BAD_STATE
    r_retry_dup = adm.post(
        f"/api/v1/admin/refunds/{ref_flow_id}/retry",
        headers=h_sa,
        json={"reason": "Bấm nhầm lần nữa"},
    )
    assert r_retry_dup.status_code == 409

    # Move back to processing via approve + manual status, then reconcile done
    assert adm.patch(
        f"/api/v1/admin/refunds/{ref_flow_id}", headers=h_sa, json={"action": "approve"}
    ).status_code == 200
    with SessionLocal() as db:
        db.get(Refund, ref_flow_id).status = "processing"
        db.commit()

    r_rec_done = adm.post(
        f"/api/v1/admin/refunds/{ref_flow_id}/reconcile",
        headers=h_sa,
        json={
            "outcome": "done",
            "gateway_refund_id": "GW-MANUAL-OK-2",
            "reason": "Đã xác minh sao kê hoàn tiền",
        },
    )
    assert r_rec_done.status_code == 200, r_rec_done.text
    assert r_rec_done.json()["refund"]["status"] == "done"
    assert r_rec_done.json()["refund"]["gateway_refund_id"] == "GW-MANUAL-OK-2"

    with SessionLocal() as db:
        assert db.get(Booking, bk3).status == "refunded"
        assert db.get(Payment, pay3).status == "refunded"
        assert verify_audit_chain(db)["ok"] is True
