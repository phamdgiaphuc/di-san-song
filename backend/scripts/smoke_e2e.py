"""End-to-end smoke test for a deployed (or local) API: REPORT steps E1-E3.

    API_URL=https://<api-domain> MOCK_GATEWAY_SECRET=... JOBS_SECRET=... \\
    PROVIDER_PHONE=... PROVIDER_PASSWORD=... TOUR_ID=<approved tour of that provider> \\
    python scripts/smoke_e2e.py [--wait-hold] [--web https://<web-domain>]

E1  register+login customer -> book (hold) -> signed payment webhook -> QR -> provider check-in
    (QR is single-use) -> complete -> passport stamp.
E2  (--wait-hold) a pending booking is left to expire (real hold is 15 min), /internal/run-jobs frees
    it, then a late payment keeps it expired and flags a refund.
E3  (--web) deep links return the SPA and /api goes through the same-origin rewrite.

Payment uses the legitimate path (HMAC-signed webhook), not the dev-only mock-gateway routes.
Creates real rows (a customer, 2 slots, 2 bookings): run it against demo/staging data only.
"""
import argparse
import hashlib
import hmac
import json
import os
import random
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx

VN = timezone(timedelta(hours=7))
failures: list[str] = []


def check(ok: bool, msg: str) -> bool:
    print(("  ok   " if ok else "  FAIL ") + msg)
    if not ok:
        failures.append(msg)
    return ok


def env(name: str) -> str:
    v = os.environ.get(name, "")
    if not v:
        sys.exit(f"missing env var {name}")
    return v


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def sign_paid(secret: str, booking: dict) -> tuple[bytes, dict]:
    payload = {
        "order_ref": booking["order_ref"],
        "transaction_code": f"SMOKE-{uuid.uuid4().hex[:10].upper()}",
        "amount": booking["total_amount"],
        "currency": "VND",
        "status": "PAID",
        "event_type": "payment.paid",
    }
    raw = json.dumps(payload, separators=(",", ":")).encode()
    sig = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return raw, {"X-Webhook-Signature": sig, "Content-Type": "application/json"}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default=os.environ.get("API_URL", ""))
    ap.add_argument("--web", default="")
    ap.add_argument("--wait-hold", action="store_true", help="run E2 (waits for the hold to expire)")
    args = ap.parse_args()
    if not args.api:
        sys.exit("set --api or API_URL")
    hook_secret, tour_id = env("MOCK_GATEWAY_SECRET"), env("TOUR_ID")
    c = httpx.Client(base_url=args.api.rstrip("/"), timeout=30)

    def open_slot(minutes_ahead: int) -> tuple[str, datetime]:
        t = datetime.now(VN) + timedelta(minutes=minutes_ahead)
        for _ in range(10):  # shift a minute on (rare) same-time conflicts from earlier runs
            r = c.post("/api/v1/provider/slots", headers=prov_h, json={
                "tour_id": tour_id, "date": t.strftime("%Y-%m-%d"), "start_time": t.strftime("%H:%M"), "capacity": 5})
            if r.status_code == 409:
                t += timedelta(minutes=1)
                continue
            assert r.status_code == 201, r.text
            return r.json()["slot"]["id"], t.astimezone(timezone.utc)
        raise RuntimeError("could not open a slot")

    def book(slot_id: str, token: str, phone: str, key: str | None = None) -> httpx.Response:
        return c.post("/api/v1/bookings", headers={**auth(token), "Idempotency-Key": key or uuid.uuid4().hex}, json={
            "tour_id": tour_id, "slot_id": slot_id, "guests": 1, "visitor_name": "Smoke Test",
            "visitor_cccd": "001201012345", "visitor_phone": phone})

    print("== setup")
    h = c.get("/health")
    check(h.status_code == 200, f"GET /health -> {h.status_code} {h.text[:80]}")
    phone, pw = "09" + "".join(random.choices("0123456789", k=8)), "Smoke-" + uuid.uuid4().hex[:10]
    r = c.post("/api/v1/auth/register", json={"role": "customer", "name": "Smoke Test", "phone": phone, "password": pw})
    check(r.status_code == 201, f"register customer -> {r.status_code}")
    cust = c.post("/api/v1/auth/login", json={"identifier": phone, "password": pw, "role": "customer"}).json().get("access_token", "")
    prov = c.post("/api/v1/auth/login", json={"identifier": env("PROVIDER_PHONE"), "password": env("PROVIDER_PASSWORD"), "role": "provider"}).json().get("access_token", "")
    if not (check(bool(cust), "customer login") and check(bool(prov), "provider login")):
        return 1
    prov_h = auth(prov)

    print("== E1 customer journey")
    stamps0 = c.get("/api/v1/passport/me", headers=auth(cust)).json().get("total_stamps", 0)
    # Check-in and complete are only allowed during the slot operating window [start_at, end_at],
    # so open a slot that starts in ~2 min and wait for it (the E2 hold wait below overlaps this).
    slot, slot_start = open_slot(2)
    key = uuid.uuid4().hex
    r = book(slot, cust, phone, key)
    if not check(r.status_code == 201, f"book -> {r.status_code} {r.text[:120]}"):
        return 1
    bk = r.json()["booking"]
    check(bk["status"] == "pending" and bk["checkin_token"] is None, "pending, no QR before payment")
    replay = book(slot, cust, phone, key)
    check(replay.status_code == 200 and replay.json().get("idempotent_replay") is True, "same Idempotency-Key replays")
    raw, hdr = sign_paid(hook_secret, bk)
    r = c.post("/api/v1/payments/webhook", content=raw, headers={**hdr, "X-Webhook-Signature": "0" * 64})
    check(r.status_code in (400, 401, 403), f"bad webhook signature rejected -> {r.status_code}")
    r = c.post("/api/v1/payments/webhook", content=raw, headers=hdr)
    check(r.status_code == 200, f"signed webhook accepted -> {r.status_code} {r.text[:100]}")
    bk = c.get(f"/api/v1/bookings/{bk['id']}", headers=auth(cust)).json()["booking"]
    check(bk["status"] == "confirmed" and bool(bk["checkin_token"]), "confirmed + signed QR token issued")
    if args.wait_hold:  # start the hold clock now so the waits overlap
        slot2, _ = open_slot(180)
        bk2 = book(slot2, cust, phone).json()["booking"]
    wait = (slot_start - datetime.now(timezone.utc)).total_seconds() + 2
    if wait > 0:
        print(f"  waiting {wait:.0f}s for the slot to start (check-in & complete require the operating window) ...")
        time.sleep(wait)
    r = c.post("/api/v1/provider/checkin", headers=prov_h, json={"token": bk["checkin_token"]})
    check(r.status_code == 200 and r.json()["booking"]["status"] == "checked_in", f"provider check-in -> {r.status_code}")
    r = c.post("/api/v1/provider/checkin", headers=prov_h, json={"token": bk["checkin_token"]})
    check(r.status_code == 409, f"QR re-scan rejected -> {r.status_code} {r.json().get('code')}")
    r = c.post(f"/api/v1/provider/bookings/{bk['id']}/complete", headers=prov_h)
    check(r.status_code == 200 and r.json()["booking"]["status"] == "completed", f"complete -> {r.status_code}")
    stamps1 = c.get("/api/v1/passport/me", headers=auth(cust)).json().get("total_stamps", 0)
    check(stamps1 == stamps0 + 1, f"passport stamps {stamps0} -> {stamps1}")

    if args.wait_hold:
        print("== E2 hold expiry + late payment")
        wait = (datetime.fromisoformat(bk2["hold_expires_at"]) - datetime.now(timezone.utc)).total_seconds() + 3
        if wait > 0:
            print(f"  waiting {wait:.0f}s for the hold to expire ...")
            time.sleep(min(wait, 1200))
        r = c.post("/internal/run-jobs", headers={"X-Jobs-Secret": env("JOBS_SECRET")})
        check(r.status_code == 200, f"run-jobs -> {r.status_code} {r.text[:120]}")
        bk2 = c.get(f"/api/v1/bookings/{bk2['id']}", headers=auth(cust)).json()["booking"]
        check(bk2["status"] == "expired", f"unpaid booking is now '{bk2['status']}'")
        raw, hdr = sign_paid(hook_secret, bk2)
        r = c.post("/api/v1/payments/webhook", content=raw, headers=hdr)
        bk2 = c.get(f"/api/v1/bookings/{bk2['id']}", headers=auth(cust)).json()["booking"]
        check(bk2["status"] == "expired" and bk2["payment_status"] == "refund_pending",
              f"late payment keeps 'expired', payment_status='{bk2['payment_status']}' (webhook {r.status_code})")
        r = c.post("/internal/run-jobs", headers={"X-Jobs-Secret": "wrong"})
        check(r.status_code == 401, "run-jobs rejects a wrong secret")
    else:
        print("== E2 skipped (use --wait-hold)")

    if args.web:
        print("== E3 web / SPA")
        w = httpx.Client(base_url=args.web.rstrip("/"), timeout=30, follow_redirects=True)
        for path in ("/", "/passport", "/tours/does-not-exist"):
            r = w.get(path)
            check(r.status_code == 200 and "<div id=\"root\"" in r.text, f"GET web{path} -> SPA {r.status_code}")
        r = w.get("/api/v1/tours")
        check(r.status_code == 200 and "application/json" in r.headers.get("content-type", ""), f"web /api/v1/tours via rewrite -> {r.status_code}")

    print(f"\n{'FAILED: ' + str(len(failures)) if failures else 'ALL CHECKS PASSED'}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
