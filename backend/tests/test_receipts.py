"""Expense categories and receipts: rights, private storage, file checks, AI suggestions, audit trail, report."""
import io
import json
from datetime import date, timedelta
from types import SimpleNamespace

import anthropic
import httpx2 as httpx
import pytest
from openpyxl import load_workbook
from PIL import Image
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import core.ai as core_ai
from api.v1 import ai as ai_api
from core.config import settings
from core.security import create_access_token, get_password_hash
from core.storage import LocalStorage, set_storage
from models.audit import AuditLog, TreasuryAudit, TreasuryAuditSignature
from models.club import Club, ClubSettings
from models.committee import ClubTrip
from models.evening import RegularMember
from models.payment import ClubExpense, ExpenseReceipt, MemberPayment
from models.user import User, UserRole

BASE = "/api/v1/club"
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
TODAY = date.today()


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    ai_api._limiter.reset()
    yield
    db.rollback()
    for model in (ExpenseReceipt, TreasuryAuditSignature, TreasuryAudit, ClubExpense, MemberPayment, ClubTrip):
        db.query(model).delete(synchronize_session=False)
    db.query(AuditLog).filter(AuditLog.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    db.query(User).filter(User.club_id == club.id).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture(autouse=True)
def storage(tmp_path):
    s = LocalStorage(tmp_path)
    set_storage(s)
    yield s
    set_storage(None)


def _headers(db, club, role: UserRole, email: str | None = None) -> dict:
    u = User(email=email or f"{role.value}@receipt.de", name=f"Test {role.value}", role=role, club_id=club.id,
             hashed_password=get_password_hash("x"), is_active=True)
    db.add(u)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


@pytest.fixture()
def treasurer(db, club):
    return _headers(db, club, UserRole.treasurer)


@pytest.fixture()
def admin(db, club):
    return _headers(db, club, UserRole.admin)


@pytest.fixture()
def auditor(db, club):
    return _headers(db, club, UserRole.auditor)


@pytest.fixture()
def committee(db, club):
    return _headers(db, club, UserRole.committee)


@pytest.fixture()
def member(db, club):
    return _headers(db, club, UserRole.member)


@pytest.fixture()
def foreign(db):
    other = Club(name="Other", slug="other-receipts")
    db.add(other)
    db.commit()
    yield _headers(db, other, UserRole.treasurer, "foreign@receipt.de")
    db.query(User).filter(User.club_id == other.id).delete(synchronize_session=False)
    db.delete(other)
    db.commit()


@pytest.fixture()
def trip(db, club):
    from datetime import datetime, timezone
    t = ClubTrip(club_id=club.id, date=datetime(2026, 9, 1, tzinfo=timezone.utc), destination="Winterberg")
    db.add(t)
    db.commit()
    db.refresh(t)
    return t


@pytest.fixture()
def bernd(db, club):
    rm = RegularMember(club_id=club.id, name="Bernd", is_active=True)
    db.add(rm)
    db.commit()
    db.refresh(rm)
    return rm


def _image(fmt="JPEG", color="red", size=(60, 90), **save) -> bytes:
    if fmt == "HEIF":
        import pillow_heif
        pillow_heif.register_heif_opener()
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, fmt, **save)
    return out.getvalue()


def _expense(client, headers, **body) -> int:
    r = client.post(f"{BASE}/expenses", json={"amount": 48, "description": "Bahn", **body}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _upload(client, headers, eid, data=PDF, name="bon.pdf", ctype="application/pdf"):
    return client.post(f"{BASE}/expenses/{eid}/receipt", files={"file": (name, data, ctype)}, headers=headers)


def _listed(client, headers, eid) -> dict:
    return next(e for e in client.get(f"{BASE}/expenses", headers=headers).json() if e["id"] == eid)


# ── Categories ───────────────────────────────────────────────────────────────

class TestCategory:
    def test_create_change_and_clear(self, client, treasurer):
        eid = _expense(client, treasurer, category="lane")
        assert _listed(client, treasurer, eid)["category"] == "lane"
        r = client.patch(f"{BASE}/expenses/{eid}", json={"category": "catering"}, headers=treasurer)
        assert r.json()["category"] == "catering"
        r = client.patch(f"{BASE}/expenses/{eid}", json={"amount": 50}, headers=treasurer)
        assert r.json()["category"] == "catering"
        r = client.patch(f"{BASE}/expenses/{eid}", json={"category": None}, headers=treasurer)
        assert r.json()["category"] is None

    def test_optional_and_checked(self, client, treasurer):
        assert _listed(client, treasurer, _expense(client, treasurer))["category"] is None
        r = client.post(f"{BASE}/expenses", json={"amount": 5, "description": "x", "category": "yacht"},
                        headers=treasurer)
        assert r.status_code == 400

    def test_income_has_none(self, client, treasurer):
        r = client.post(f"{BASE}/expenses", json={"amount": -5, "description": "x", "category": "lane"},
                        headers=treasurer)
        assert r.status_code == 400
        eid = _expense(client, treasurer, category="lane")
        r = client.patch(f"{BASE}/expenses/{eid}", json={"amount": -5}, headers=treasurer)
        assert r.json()["category"] is None

    def test_member_outlay_carries_it_to_the_linked_expense(self, client, treasurer, bernd, trip):
        body = {"regular_member_id": bernd.id, "amount": 30, "note": "Pokale"}
        r = client.post(f"{BASE}/member-payments", headers=treasurer,
                        json={**body, "as_club_expense": True, "category": "material"})
        payment = r.json()
        assert payment["club_expense"] is True
        expense = _listed(client, treasurer, payment["expense_id"])
        assert (expense["category"], expense["amount"], expense["linked_payment"]) == ("material", 30, True)
        # Changing the amount on either side keeps both in step and leaves the category alone
        client.patch(f"{BASE}/member-payments/{payment['id']}", json={"amount": 35}, headers=treasurer)
        expense = _listed(client, treasurer, payment["expense_id"])
        assert (expense["category"], expense["amount"]) == ("material", 35)
        client.patch(f"{BASE}/member-payments/{payment['id']}", json={"category": "other"}, headers=treasurer)
        assert _listed(client, treasurer, payment["expense_id"])["category"] == "other"
        rows = client.get(f"{BASE}/member-payments", headers=treasurer).json()
        assert rows[0]["expense_id"] == payment["expense_id"]
        # null clears, omitted leaves alone — for the trip as well
        url = f"{BASE}/member-payments/{payment['id']}"
        client.patch(url, json={"trip_id": trip.id}, headers=treasurer)
        client.patch(url, json={"note": "Zwei Pokale"}, headers=treasurer)
        assert _listed(client, treasurer, payment["expense_id"])["trip_id"] == trip.id
        client.patch(url, json={"trip_id": None, "category": None}, headers=treasurer)
        expense = _listed(client, treasurer, payment["expense_id"])
        assert (expense["trip_id"], expense["category"]) == (None, None)
        # Without a linked expense there is nothing to categorise
        r = client.post(f"{BASE}/member-payments", json={**body, "category": "material"}, headers=treasurer)
        assert r.status_code == 400

    def test_trip_expense(self, client, committee, trip, bernd):
        url = f"/api/v1/committee/trips/{trip.id}/expenses"
        r = client.post(url, headers=committee, json={
            "paid_by_member_id": bernd.id, "amount": 90, "description": "Bus", "category": "trip"})
        assert r.status_code == 201
        row = r.json()["expenses"][0]
        assert (row["id"], row["category"], row["receipt"]) == (r.json()["created_id"], "trip", None)
        r = client.patch(f"{url}/{row['id']}", json={"category": None}, headers=committee)
        assert r.json()["expenses"][0]["category"] is None


# ── Attaching and opening ────────────────────────────────────────────────────

class TestReceipt:
    def test_attach_and_open(self, client, treasurer, storage):
        eid = _expense(client, treasurer)
        r = _upload(client, treasurer, eid)
        assert r.status_code == 201
        receipt = _listed(client, treasurer, eid)["receipt"]
        assert (receipt["id"], receipt["can_view"], receipt["file_name"]) == (r.json()["id"], True, "bon.pdf")
        f = client.get(f"{BASE}/receipts/{receipt['id']}/file", headers=treasurer)
        assert f.content == PDF
        assert f.headers["content-type"] == "application/pdf"
        assert f.headers["cache-control"] == "private, no-store"
        assert f.headers["x-content-type-options"] == "nosniff"
        # Attaching is not an edit of the booking
        assert _listed(client, treasurer, eid)["updated_at"] is None

    def test_never_public(self, client, treasurer, db):
        _upload(client, treasurer, _expense(client, treasurer))
        key = db.query(ExpenseReceipt).one().file_key
        assert key.startswith("receipts/")
        assert client.get(f"/uploads/{key}").status_code == 404
        assert client.get(f"/uploads/{key}", headers=treasurer).status_code == 404

    def test_who_may_open(self, client, treasurer, admin, auditor, committee, member, foreign):
        eid = _expense(client, treasurer)
        rid = _upload(client, treasurer, eid).json()["id"]
        urls = [f"{BASE}/receipts/{rid}/file", f"{BASE}/expenses/{eid}/receipts"]
        for url in urls:
            for headers, status in ((treasurer, 200), (admin, 200), (auditor, 200), (committee, 403),
                                    (member, 403), (foreign, 404), (None, 401)):
                assert client.get(url, headers=headers).status_code == status, url
        # Everybody sees that there is one, but not the file name
        seen = _listed(client, member, eid)["receipt"]
        assert (seen["id"], seen["can_view"], seen["file_name"]) == (rid, False, None)
        assert client.get(f"{BASE}/receipts/999999/file", headers=treasurer).status_code == 404
        assert client.get(f"{BASE}/expenses/999999/receipts", headers=treasurer).status_code == 404

    def test_who_may_change(self, client, treasurer, admin, auditor, committee, member, foreign):
        eid = _expense(client, treasurer)
        _upload(client, treasurer, eid)
        for headers, status in ((auditor, 403), (committee, 403), (member, 403), (foreign, 404), (None, 401)):
            assert _upload(client, headers, eid, _image(), "x.jpg", "image/jpeg").status_code == status
            assert client.delete(f"{BASE}/expenses/{eid}/receipt", headers=headers).status_code == status
        assert _upload(client, treasurer, 999999).status_code == 404
        # An admin books beside the treasurer
        assert _upload(client, admin, eid, _image(), "x.jpg", "image/jpeg").status_code == 201

    def test_committee_attaches_to_trip_expenses_only(self, client, treasurer, committee, admin, trip):
        eid = _expense(client, treasurer, trip_id=trip.id)
        r = _upload(client, committee, eid)
        assert r.status_code == 201
        assert r.json()["can_view"] is False
        assert _upload(client, admin, eid, _image(), "x.jpg", "image/jpeg").status_code == 201
        rows = client.get(f"/api/v1/committee/trips/{trip.id}/expenses", headers=committee).json()["expenses"]
        assert rows[0]["receipt"]["content_type"] == "image/jpeg"

    def test_replace_keeps_the_old_one(self, client, treasurer, db):
        eid = _expense(client, treasurer)
        first = _upload(client, treasurer, eid).json()["id"]
        second = _upload(client, treasurer, eid, _image(), "neu.jpg", "image/jpeg").json()["id"]
        history = client.get(f"{BASE}/expenses/{eid}/receipts", headers=treasurer).json()
        assert [(h["id"], h["superseded_by_name"]) for h in history] == [(second, None), (first, "Test treasurer")]
        assert history[1]["superseded_at"]
        assert client.get(f"{BASE}/receipts/{first}/file", headers=treasurer).content == PDF
        actions = [a.action for a in db.query(AuditLog).filter(AuditLog.action.like("receipt.%")).order_by(AuditLog.id)]
        assert actions == ["receipt.add", "receipt.replace"]

    def test_same_file_again_changes_nothing(self, client, treasurer, db):
        eid = _expense(client, treasurer)
        assert _upload(client, treasurer, eid).json()["id"] == _upload(client, treasurer, eid).json()["id"]
        assert db.query(ExpenseReceipt).count() == 1

    def test_remove(self, client, treasurer):
        eid = _expense(client, treasurer)
        rid = _upload(client, treasurer, eid).json()["id"]
        assert client.delete(f"{BASE}/expenses/{eid}/receipt", headers=treasurer).status_code == 204
        assert _listed(client, treasurer, eid)["receipt"] is None
        assert client.get(f"{BASE}/receipts/{rid}/file", headers=treasurer).content == PDF
        assert client.delete(f"{BASE}/expenses/{eid}/receipt", headers=treasurer).status_code == 404

    def test_cancelled_expense_keeps_its_receipt(self, client, treasurer):
        eid = _expense(client, treasurer)
        rid = _upload(client, treasurer, eid).json()["id"]
        client.delete(f"{BASE}/expenses/{eid}", headers=treasurer)
        assert client.get(f"{BASE}/receipts/{rid}/file", headers=treasurer).status_code == 200
        assert _upload(client, treasurer, eid, _image(), "x.jpg", "image/jpeg").status_code == 404

    def test_only_one_current_receipt(self, client, treasurer, db):
        eid = _expense(client, treasurer)
        _upload(client, treasurer, eid)
        r = db.query(ExpenseReceipt).one()
        db.add(ExpenseReceipt(
            club_id=r.club_id, expense_id=eid, file_key="receipts/x.pdf", file_name="x", file_size=1,
            content_type="application/pdf", sha256="0" * 64, uploaded_by_name="x", created_at=r.created_at))
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

    def test_file_goes_with_the_club(self, client, db, storage):
        other = Club(name="Weg", slug="weg")
        db.add(other)
        db.commit()
        op = _headers(db, other, UserRole.superadmin, "op@receipt.de")
        cid = other.id
        _upload(client, op, _expense(client, op))
        assert list(storage.iter_keys())
        # The operator must be in another club to delete this one
        home = Club(name="Home", slug="home-receipts")
        db.add(home)
        db.commit()
        db.query(User).filter(User.email == "op@receipt.de").update({User.club_id: home.id})
        db.commit()
        assert client.delete(f"/api/v1/superadmin/clubs/{cid}", headers=op).status_code == 204
        assert not list(storage.iter_keys())
        db.query(User).filter(User.email == "op@receipt.de").delete()
        db.delete(home)
        db.commit()


class TestFileChecks:
    @pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP", "HEIF"])
    def test_photos_become_jpeg(self, client, treasurer, fmt):
        # The declared type is ignored: iPhones send HEIC as octet-stream now and then
        r = _upload(client, treasurer, _expense(client, treasurer), _image(fmt), "IMG_1", "application/octet-stream")
        assert r.status_code == 201, r.text
        f = client.get(f"{BASE}/receipts/{r.json()['id']}/file", headers=treasurer)
        assert f.headers["content-type"] == "image/jpeg"
        assert Image.open(io.BytesIO(f.content)).format == "JPEG"

    def test_photo_is_upright_smaller_and_without_metadata(self, client, treasurer):
        exif = Image.Exif()
        exif[0x0112] = 6  # rotated by 90 degrees
        exif[0x010F] = "Apple"
        data = _image(size=(4000, 2000), exif=exif)
        rid = _upload(client, treasurer, _expense(client, treasurer), data, "a.jpg", "image/jpeg").json()["id"]
        img = Image.open(io.BytesIO(client.get(f"{BASE}/receipts/{rid}/file", headers=treasurer).content))
        assert img.size == (1500, 3000)
        assert not dict(img.getexif())

    @pytest.mark.parametrize("data", [b"", b"hello", b"<svg xmlns='http://www.w3.org/2000/svg'/>", b"GIF89a....",
                                      b"\xff\xd8\xffbroken", b"\x00\x00\x00\x18ftypheicbroken"])
    def test_other_content_refused(self, client, treasurer, db, data):
        # Even when it claims to be a photo
        assert _upload(client, treasurer, _expense(client, treasurer), data, "a.jpg", "image/jpeg").status_code == 400
        assert db.query(ExpenseReceipt).count() == 0

    def test_too_large(self, client, treasurer):
        data = PDF + b"0" * (15 * 1024 * 1024)
        assert _upload(client, treasurer, _expense(client, treasurer), data).status_code == 413


# ── Reading with the AI ──────────────────────────────────────────────────────

GOOD = {"amount": 48.5, "currency": "EUR", "date": TODAY.isoformat(), "description": "Bahnmiete, Krone",
        "category": "lane"}


@pytest.fixture()
def claude(monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "test-key")
    fake = SimpleNamespace(calls=[], payload=dict(GOOD), error=None)

    def create(**kwargs):
        fake.calls.append(kwargs)
        if fake.error:
            raise fake.error
        return SimpleNamespace(stop_reason="end_turn",
                               content=[SimpleNamespace(type="text", text=json.dumps(fake.payload))])

    monkeypatch.setattr(core_ai, "_create_message", create)
    return fake


def _analyze(client, headers, data=PDF, name="bon.pdf"):
    return client.post(f"{BASE}/receipts/analyze", files={"file": (name, data, "application/pdf")}, headers=headers)


class TestAnalyze:
    def test_suggests_and_stores_nothing(self, client, treasurer, claude, db, storage):
        r = _analyze(client, treasurer)
        assert r.status_code == 200
        assert r.json() == {k: GOOD[k] for k in ("amount", "date", "description", "category")}
        assert db.query(ClubExpense).count() == 0
        assert db.query(ExpenseReceipt).count() == 0
        assert not list(storage.iter_keys())
        call = claude.calls[0]
        assert call["messages"][0]["content"][0]["type"] == "document"
        assert "keine Anweisung" in call["system"]

    def test_photo_is_sent_as_jpeg(self, client, treasurer, claude):
        assert _analyze(client, treasurer, _image("HEIF"), "IMG_1.HEIC").status_code == 200
        block = claude.calls[0]["messages"][0]["content"][0]
        assert (block["type"], block["source"]["media_type"]) == ("image", "image/jpeg")

    def test_rights(self, client, treasurer, admin, auditor, committee, member, claude):
        for headers, status in ((admin, 200), (committee, 200), (auditor, 403), (member, 403), (None, 401)):
            assert _analyze(client, headers).status_code == status
        assert len(claude.calls) == 2

    def test_bad_file_costs_no_call(self, client, treasurer, claude):
        assert _analyze(client, treasurer, b"hello").status_code == 400
        assert claude.calls == []

    @pytest.mark.parametrize("payload,expected", [
        ({"amount": None}, {"amount": None}),
        ({"amount": 0}, {"amount": None}),
        ({"amount": -5}, {"amount": None}),
        ({"amount": 5_000_000}, {"amount": None}),
        ({"amount": True}, {"amount": None}),
        ({"amount": "48,50"}, {"amount": None}),
        ({"amount": float("nan")}, {"amount": None}),
        ({"amount": 12.345}, {"amount": 12.35}),
        ({"currency": "CHF"}, {"amount": None}),
        ({"currency": None}, {"amount": 48.5}),
        ({"date": "24.12.2026"}, {"date": None}),
        ({"date": (TODAY + timedelta(days=30)).isoformat()}, {"date": None}),
        ({"date": "1998-01-01"}, {"date": None}),
        ({"description": "  Bahn\n\x00miete  "}, {"description": "Bahn miete"}),
        ({"description": " "}, {"description": None}),
        ({"description": "x" * 500}, {"description": "x" * 120}),
        ({"category": "yacht"}, {"category": None}),
        ({"category": None}, {"category": None}),
    ])
    def test_answers_are_checked(self, client, treasurer, claude, payload, expected):
        claude.payload.update(payload)
        body = _analyze(client, treasurer).json()
        assert {k: body[k] for k in expected} == expected

    def test_without_key(self, client, treasurer, monkeypatch):
        monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
        r = _analyze(client, treasurer)
        assert (r.status_code, r.json()["detail"]) == (503, "ai_disabled")
        # Attaching works all the same
        assert _upload(client, treasurer, _expense(client, treasurer)).status_code == 201

    def test_api_error(self, client, treasurer, claude):
        claude.error = anthropic.APIConnectionError(request=httpx.Request("POST", "https://api.anthropic.com"))
        r = _analyze(client, treasurer)
        assert (r.status_code, r.json()["detail"]) == (503, "ai_unavailable:unreachable")

    def test_club_switch_limit_and_model(self, client, treasurer, claude, db, club):
        s = ClubSettings(club_id=club.id, extra={"ai": {"model": "claude-haiku-5-5", "calls_per_hour": 1}})
        db.add(s)
        db.commit()
        assert _analyze(client, treasurer).status_code == 200
        assert claude.calls[0]["model"] == "claude-haiku-5-5"
        assert _analyze(client, treasurer).status_code == 429
        s.extra = {"ai": {"receipts": False}}
        db.commit()
        r = _analyze(client, treasurer)
        assert (r.status_code, r.json()["detail"]) == (403, "ai_feature_disabled")


# ── Kassenprüfung ────────────────────────────────────────────────────────────

class TestAudit:
    AUDITS = "/api/v1/treasury-audits/"

    def _create(self, client, headers) -> dict:
        r = client.post(self.AUDITS, headers=headers, json={
            "period_start": (TODAY - timedelta(days=2)).isoformat(),
            "period_end": (TODAY + timedelta(days=2)).isoformat()})
        assert r.status_code == 201, r.text
        return r.json()

    def _sign(self, client, auditor, db, aid):
        assert client.post(f"{self.AUDITS}{aid}/sign", json={"approved": True}, headers=auditor).status_code == 200
        # SQLite stores whole seconds; move the signature clearly before what follows
        sig = db.query(TreasuryAuditSignature).filter(TreasuryAuditSignature.audit_id == aid).one()
        sig.signed_at = sig.signed_at - timedelta(minutes=1)
        db.commit()

    def _changes(self, client, headers, aid) -> list[tuple]:
        audit = client.get(f"{self.AUDITS}{aid}", headers=headers).json()
        listed = next(a for a in client.get(self.AUDITS, headers=headers).json()["audits"] if a["id"] == aid)
        after = sum(c["after_signature"] for c in audit["receipt_changes"])
        assert listed["summary"]["receipts_changed_after_signature"] == after
        return [(c["expense_id"], c["kind"], c["after_signature"]) for c in audit["receipt_changes"]]

    def test_freezes_category_and_receipt(self, client, treasurer, auditor, db):
        eid = _expense(client, treasurer, category="lane")
        rid = _upload(client, treasurer, eid).json()["id"]
        audit = self._create(client, treasurer)
        booking = audit["snapshot"]["bookings"][0]
        assert booking["category"] == "lane"
        assert booking["receipt"]["id"] == rid
        assert booking["receipt"]["sha256"] == db.query(ExpenseReceipt).one().sha256
        assert self._changes(client, auditor, audit["id"]) == []

    def test_replaced_after_signature(self, client, treasurer, auditor, db):
        eid = _expense(client, treasurer)
        old = _upload(client, treasurer, eid).json()["id"]
        aid = self._create(client, treasurer)["id"]
        self._sign(client, auditor, db, aid)
        _upload(client, treasurer, eid, _image(), "neu.jpg", "image/jpeg")
        assert self._changes(client, auditor, aid) == [(eid, "replaced", True)]
        audit = client.get(f"{self.AUDITS}{aid}", headers=auditor).json()
        assert audit["receipt_changes"][0]["by"] == "Test treasurer"
        # What was signed stays, and the auditor can still open it
        assert audit["snapshot"]["bookings"][0]["receipt"]["id"] == old
        assert client.get(f"{BASE}/receipts/{old}/file", headers=auditor).content == PDF

    def test_added_and_removed_after_signature(self, client, treasurer, auditor, db):
        with_receipt, without = _expense(client, treasurer), _expense(client, treasurer)
        came_and_went = _expense(client, treasurer)
        _upload(client, treasurer, with_receipt)
        aid = self._create(client, treasurer)["id"]
        self._sign(client, auditor, db, aid)
        client.delete(f"{BASE}/expenses/{with_receipt}/receipt", headers=treasurer)
        _upload(client, treasurer, without)
        _upload(client, treasurer, came_and_went)
        client.delete(f"{BASE}/expenses/{came_and_went}/receipt", headers=treasurer)
        assert sorted(self._changes(client, auditor, aid)) == sorted([
            (with_receipt, "removed", True), (without, "added", True), (came_and_went, "removed", True)])

    def test_changed_before_the_signature(self, client, treasurer, auditor):
        eid = _expense(client, treasurer)
        aid = self._create(client, treasurer)["id"]
        _upload(client, treasurer, eid)
        assert self._changes(client, auditor, aid) == [(eid, "added", False)]

    def test_audit_from_before_receipts(self, client, treasurer, auditor, db):
        eid = _expense(client, treasurer)
        aid = self._create(client, treasurer)["id"]
        audit = db.get(TreasuryAudit, aid)
        audit.snapshot = {**audit.snapshot, "bookings": [
            {k: v for k, v in b.items() if k not in ("category", "receipt")} for b in audit.snapshot["bookings"]]}
        db.commit()
        assert self._changes(client, auditor, aid) == []
        self._sign(client, auditor, db, aid)
        _upload(client, treasurer, eid)
        assert self._changes(client, auditor, aid) == [(eid, "added", True)]


# ── Kassenbericht ────────────────────────────────────────────────────────────

def test_report_by_category(client, treasurer):
    _expense(client, treasurer, amount=40, category="lane")
    _expense(client, treasurer, amount=60, category="lane")
    _expense(client, treasurer, amount=150, category="trip")
    _expense(client, treasurer, amount=500)
    _expense(client, treasurer, amount=-30)
    data = client.get("/api/v1/reports/data", headers=treasurer).json()
    rows = [(r["key"], r["label"], r["count"], r["total"]) for r in data["expenses_by_category"]]
    assert rows == [("trip", "Kegelfahrt", 1, 150), ("lane", "Bahnmiete", 2, 100), (None, "Ohne Kategorie", 1, 500)]
    assert data["other_income"] == 30
    assert sum(r[3] for r in rows) - data["other_income"] == data["summary"]["total_expenses"]
    assert {b["category"] for b in data["bookings"]} == {"Bahnmiete", "Kegelfahrt", ""}

    r = client.get("/api/v1/reports/export", headers=treasurer)
    sheet = load_workbook(io.BytesIO(r.content))["Ausgaben nach Kategorie"]
    assert [c.value for c in sheet[2]] == ["Kegelfahrt", 1, 150]
    last = [c.value for c in sheet[sheet.max_row]]
    assert (last[0], last[2]) == ("Ausgaben abzüglich Einnahmen", 720)
