"""P0 slice C: public/private serializers, ranking snapshot, interaction anti-spam, tour revisions."""
import pytest

from src.auth.models import User
from src.passport.models import Interaction, WeeklyRanking
from src.passport.service import compute_weekly_rankings
from src.tour.models import Provider, Tour, TourRevision
from tests.conftest import login_admin, login_public

PRIVATE_PROVIDER_KEYS = {"user_id", "phone", "commission_rate", "verification_notes", "bank_name", "bank_account", "bank_owner"}
PROVIDER_ID = "a0000000-0000-4000-8000-000000000001"


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def _approved_provider_login(test_env):
    with test_env["SessionLocal"]() as s:
        p = s.query(Provider).filter(Provider.verification_status == "approved").first()
        return p.id, s.get(User, p.user_id).phone


# ---------------- public vs private serializers ----------------
def test_public_endpoints_hide_private_provider_fields(test_env):
    pub = test_env["public"]
    catalog = pub.get("/api/v1/catalog").json()
    assert catalog["providers"]
    for p in catalog["providers"]:
        assert not (PRIVATE_PROVIDER_KEYS & set(p)), set(p)
    assert not (PRIVATE_PROVIDER_KEYS & set(pub.get(f"/api/v1/providers/{PROVIDER_ID}").json()["provider"]))
    for e in pub.get("/api/v1/rankings").json()["entries"]:
        assert not (PRIVATE_PROVIDER_KEYS & set(e["provider"]))
    tour = catalog["tours"][0]
    assert "review_notes" not in tour
    detail = pub.get(f"/api/v1/tours/{tour['id']}").json()
    assert "review_notes" not in detail["tour"]
    assert not (PRIVATE_PROVIDER_KEYS & set(detail["provider"]))


def test_non_public_tours_and_providers_are_404_publicly(test_env):
    pub = test_env["public"]
    with test_env["SessionLocal"]() as s:
        tour = s.query(Tour).filter(Tour.status == "published").first()
        tid = tour.id
        for status in ("draft", "pending_review", "suspended"):
            tour.status = status
            s.commit()
            assert pub.get(f"/api/v1/tours/{tid}").status_code == 404, status
        tour.status = "published"
        tour.is_active = False
        s.commit()
        assert pub.get(f"/api/v1/tours/{tid}").status_code == 404
        prov = s.get(Provider, tour.provider_id)
        tour.is_active = True
        prov.verification_status = "pending"
        s.commit()
        assert pub.get(f"/api/v1/tours/{tid}").status_code == 404
        assert pub.get(f"/api/v1/providers/{prov.id}").status_code == 404


def test_owner_still_sees_private_fields_and_notes(test_env):
    pub = test_env["public"]
    _pid, phone = _approved_provider_login(test_env)
    tok = login_public(pub, phone, "provider123")["access_token"]
    me = pub.get("/api/v1/provider/me", headers=_auth(tok)).json()
    assert {"phone", "commission_rate", "bank_account"} <= set(me["provider"])
    assert all("review_notes" in t for t in me["tours"])


# ---------------- rankings: read-only snapshot ----------------
def test_get_rankings_never_writes(test_env):
    pub = test_env["public"]
    with test_env["SessionLocal"]() as s:
        compute_weekly_rankings(s)
        s.commit()
        before = {(r.subject_id, r.computed_at, r.total_score) for r in s.query(WeeklyRanking).all()}
        scores_before = {p.id: (p.community_score, p.experience_score) for p in s.query(Provider).all()}
    assert pub.get("/api/v1/rankings").status_code == 200
    with test_env["SessionLocal"]() as s:
        after = {(r.subject_id, r.computed_at, r.total_score) for r in s.query(WeeklyRanking).all()}
        scores_after = {p.id: (p.community_score, p.experience_score) for p in s.query(Provider).all()}
    assert before == after and scores_before == scores_after


def test_rankings_are_served_from_snapshot_not_live_data(test_env):
    pub = test_env["public"]
    first = pub.get("/api/v1/rankings").json()["entries"]
    with test_env["SessionLocal"]() as s:
        for r in s.query(WeeklyRanking).all():
            r.total_score = 9999.0 if r.subject_id == PROVIDER_ID else r.total_score
        s.commit()
    entries = pub.get("/api/v1/rankings").json()["entries"]
    top = next(e for e in entries if e["provider"]["id"] == PROVIDER_ID)
    assert top["weekly_score"] == 9999.0
    assert len(entries) == len(first)


# ---------------- interaction anti-spam ----------------
def _like(pub, tok, provider_id=PROVIDER_ID, action="like"):
    return pub.post("/api/v1/interactions", headers=_auth(tok), json={"provider_id": provider_id, "action_type": action})


def test_repeated_like_is_deduped_per_user_provider_week(test_env):
    pub = test_env["public"]
    res = pub.post("/api/v1/auth/register", json={"name": "Khach Moi", "phone": "0922000001", "password": "password123"})
    tok = res.json()["access_token"]
    uid = res.json()["user"]["id"]
    results = [_like(pub, tok).json() for _ in range(5)]
    assert results[0]["counted"] is True and all(r["counted"] is False for r in results[1:])
    with test_env["SessionLocal"]() as s:
        n = s.query(Interaction).filter(Interaction.user_id == uid, Interaction.action_type == "like").count()
    assert n == 1


def test_provider_cannot_interact_with_itself(test_env):
    pub = test_env["public"]
    pid, phone = _approved_provider_login(test_env)
    tok = login_public(pub, phone, "provider123")["access_token"]
    res = _like(pub, tok, provider_id=pid)
    assert res.status_code == 403 and res.json()["code"] == "SELF_INTERACTION"


def test_interactions_only_on_approved_active_providers(test_env):
    pub = test_env["public"]
    tok = login_public(pub, "0901234567", "password123")["access_token"]
    with test_env["SessionLocal"]() as s:
        s.get(Provider, PROVIDER_ID).verification_status = "pending"
        s.commit()
    assert _like(pub, tok).status_code == 404


def test_interaction_rate_limit_per_user_per_hour(test_env):
    pub = test_env["public"]
    tok = login_public(pub, "0901234567", "password123")["access_token"]
    with test_env["SessionLocal"]() as s:
        ids = [p.id for p in s.query(Provider).filter(Provider.verification_status == "approved").all()]
    statuses = []
    for i in range(40):
        statuses.append(_like(pub, tok, provider_id=ids[i % len(ids)], action=["like", "follow", "share", "comment", "click"][i % 5]).status_code)
    assert 429 in statuses


# ---------------- published tour edit => pending revision ----------------
def _published_tour_of_provider(test_env):
    with test_env["SessionLocal"]() as s:
        t = s.query(Tour).filter(Tour.status == "published").first()
        return t.id, t.title, t.price_per_person, s.get(User, s.get(Provider, t.provider_id).user_id).phone


def test_editing_published_tour_creates_revision_and_keeps_live_version(test_env):
    pub = test_env["public"]
    tid, title, price, phone = _published_tour_of_provider(test_env)
    tok = login_public(pub, phone, "provider123")["access_token"]
    res = pub.patch(
        f"/api/v1/provider/tours/{tid}",
        headers=_auth(tok),
        json={"title": "Tiêu đề mới chờ duyệt", "price_per_person": price + 50000},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["tour"]["title"] == title and body["tour"]["price_per_person"] == price  # original untouched
    assert body["tour"]["status"] == "pending_review"
    assert body["revision"]["status"] == "pending"
    # Hidden from Users while waiting for Admin review
    assert pub.get(f"/api/v1/tours/{tid}").status_code == 404
    cat_ids = [t["id"] for t in pub.get("/api/v1/catalog").json()["tours"]]
    assert tid not in cat_ids
    # Editing again while pending_review is rejected
    res_again = pub.patch(
        f"/api/v1/provider/tours/{tid}",
        headers=_auth(tok),
        json={"title": "Tiêu đề lần hai"},
    )
    assert res_again.status_code == 409
    with test_env["SessionLocal"]() as s:
        pend = s.query(TourRevision).filter(TourRevision.tour_id == tid, TourRevision.status == "pending").all()
        assert len(pend) == 1
        assert pend[0].previous_status == "published"
        assert pend[0].payload["title"] == "Tiêu đề mới chờ duyệt"
        assert pend[0].payload["price_per_person"] == price + 50000


def test_draft_tour_is_still_edited_in_place(test_env):
    pub = test_env["public"]
    tid, _t, _p, phone = _published_tour_of_provider(test_env)
    with test_env["SessionLocal"]() as s:
        s.get(Tour, tid).status = "draft"
        s.commit()
    tok = login_public(pub, phone, "provider123")["access_token"]
    res = pub.patch(f"/api/v1/provider/tours/{tid}", headers=_auth(tok), json={"title": "Sửa trực tiếp bản nháp"})
    assert res.json()["tour"]["title"] == "Sửa trực tiếp bản nháp" and "revision" not in res.json()


@pytest.mark.parametrize("decision", ["approve", "reject"])
def test_admin_reviews_revision(test_env, decision):
    pub, adm = test_env["public"], test_env["admin"]
    tid, title, price, phone = _published_tour_of_provider(test_env)
    tok = login_public(pub, phone, "provider123")["access_token"]
    pub.patch(f"/api/v1/provider/tours/{tid}", headers=_auth(tok), json={"title": "Bản sửa được duyệt", "price_per_person": price + 1000})
    cm = login_admin(adm, "admin@disansong.vn", "Admin@123456")["access_token"]
    h = {**_auth(cm)}
    body = {"action": decision, "notes": "ly do" if decision == "reject" else None}
    res = adm.post(f"/api/v1/admin/tours/{tid}/revision", headers=h, json=body)
    assert res.status_code == 200, res.text
    live_res = pub.get(f"/api/v1/tours/{tid}")
    assert live_res.status_code == 200
    live = live_res.json()["tour"]
    assert live["status"] == "published"
    if decision == "approve":
        assert live["title"] == "Bản sửa được duyệt" and live["price_per_person"] == price + 1000
    else:
        assert live["title"] == title and live["price_per_person"] == price
    # nothing left pending; reviewing again is a conflict
    assert adm.post(f"/api/v1/admin/tours/{tid}/revision", headers={**_auth(cm)}, json=body).status_code == 409


def test_provider_cannot_review_revision(test_env):
    pub = test_env["public"]
    tid, _t, _p, phone = _published_tour_of_provider(test_env)
    tok = login_public(pub, phone, "provider123")["access_token"]
    assert test_env["admin"].post(f"/api/v1/admin/tours/{tid}/revision", headers=_auth(tok), json={"action": "approve"}).status_code in (401, 403)
