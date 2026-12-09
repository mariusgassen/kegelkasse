"""
Tests for guest requests:
  POST /public/clubs/{slug}/schedule/{sid}/guest-requests   — public, unauthenticated
  GET  /public/clubs/{slug}/schedule/{sid}                  — public single evening
  GET  /guest-requests/                                     — member overview
  POST /guest-requests/{rid}/approve | /reject              — any member decides

The public endpoint triggers mails to every member, so the abuse guards (honeypot, rate limits,
duplicates) get as much attention as the happy path.
"""
from datetime import date, datetime, timedelta, UTC
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from api.v1 import public
from core.push import _user_channels
from models.club import Club, ClubSettings
from models.evening import RegularMember
from models.schedule import GuestRequest, ScheduledEvening, ScheduledEveningGuest
from models.user import User, UserRole

BASE = "/api/v1/public/clubs/test-club/schedule"
SMTP = {"host": "smtp.example.com", "port": 587, "from_address": "kasse@example.com"}


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    public._request_limiter.reset()
    yield
    db.rollback()
    se_ids = [se.id for se in db.query(ScheduledEvening).filter(ScheduledEvening.club_id == club.id)]
    db.query(GuestRequest).filter(GuestRequest.club_id == club.id).delete(synchronize_session=False)
    if se_ids:
        db.query(ScheduledEveningGuest).filter(
            ScheduledEveningGuest.scheduled_evening_id.in_(se_ids)).delete(synchronize_session=False)
    db.query(ScheduledEvening).filter(ScheduledEvening.club_id == club.id).delete(synchronize_session=False)
    # Approving a request creates the guest roster entry right away — remove it with the rest,
    # otherwise the club teardown trips over the dangling reference.
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def public_club(db: Session, club: Club) -> Club:
    db.add(ClubSettings(club_id=club.id, extra={"public_schedule_enabled": True}))
    db.commit()
    return club


def _evening(db: Session, club: Club, days: float = 7, **kw) -> ScheduledEvening:
    se = ScheduledEvening(club_id=club.id, scheduled_at=datetime(2099, 11, 14, 20, 0, tzinfo=UTC)
                          if days is None else datetime.now(UTC) + timedelta(days=days),
                          venue="Altes Schalthaus", **kw)
    db.add(se)
    db.commit()
    db.refresh(se)
    return se


def _payload(**kw) -> dict:
    return {"name": "Anna Gast", "email": "Anna@Example.com", "message": "Komme gern!", **kw}


def _submit(client: TestClient, sid: int, **kw):
    with patch("api.v1.guest_requests.push_to_club") as notify:
        r = client.post(f"{BASE}/{sid}/guest-requests", json=_payload(**kw))
    return r, notify


def _request(db: Session, club: Club, se: ScheduledEvening, **kw) -> GuestRequest:
    req = GuestRequest(club_id=club.id, scheduled_evening_id=se.id, name="Anna Gast",
                       email="anna@example.com", **kw)
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


# ── Public: submit ───────────────────────────────────────────────────────────

class TestSubmitGuestRequest:
    def test_creates_request_and_notifies_members(self, client, db, public_club):
        se = _evening(db, public_club)
        r, notify = _submit(client, se.id)
        assert r.status_code == 202
        assert r.json() == {"ok": True}
        req = db.query(GuestRequest).one()
        assert (req.name, req.email, req.message, req.status) == ("Anna Gast", "anna@example.com",
                                                                   "Komme gern!", "pending")
        notify.assert_called_once()
        args, kwargs = notify.call_args
        assert args[1] == public_club.id
        assert "Anna Gast" in args[3]
        assert args[4] == "/#schedule?requests=1"
        assert kwargs["category"] == "guest_requests"

    def test_no_auth_needed_but_club_must_be_public(self, client, db, club):
        db.add(ClubSettings(club_id=club.id, extra={"public_schedule_enabled": False}))
        db.commit()
        se = _evening(db, club)
        r, notify = _submit(client, se.id)
        assert r.status_code == 404
        notify.assert_not_called()

    @pytest.mark.parametrize("kw", [{"days": -1}, {"is_deleted": True}, {"guest_requests_enabled": False}])
    def test_only_open_upcoming_evenings(self, client, db, public_club, kw):
        se = _evening(db, public_club, **kw)
        r, notify = _submit(client, se.id)
        assert r.status_code == 404
        assert db.query(GuestRequest).count() == 0
        notify.assert_not_called()

    def test_evening_of_other_club_is_404(self, client, db, public_club):
        other = Club(name="Other", slug="other-club")
        db.add(other)
        db.commit()
        try:
            se = _evening(db, other)
            r, _ = _submit(client, se.id)
            assert r.status_code == 404
        finally:
            db.query(ScheduledEvening).filter(ScheduledEvening.club_id == other.id).delete()
            db.delete(other)
            db.commit()

    @pytest.mark.parametrize("kw", [{"email": "not-an-email"}, {"name": ""}, {"name": "x" * 81},
                                    {"message": "x" * 1001}])
    def test_validation(self, client, db, public_club, kw):
        se = _evening(db, public_club)
        r, notify = _submit(client, se.id, **kw)
        assert r.status_code == 422
        notify.assert_not_called()

    def test_honeypot_looks_successful_but_creates_nothing(self, client, db, public_club):
        se = _evening(db, public_club)
        r, notify = _submit(client, se.id, website="http://spam.example")
        assert r.status_code == 202
        assert db.query(GuestRequest).count() == 0
        notify.assert_not_called()

    def test_duplicate_is_not_created_twice(self, client, db, public_club):
        se = _evening(db, public_club)
        _submit(client, se.id)
        r, notify = _submit(client, se.id, email="anna@example.com")
        assert r.status_code == 202
        assert db.query(GuestRequest).count() == 1
        notify.assert_not_called()

    def test_rejected_requester_may_ask_again(self, client, db, public_club):
        se = _evening(db, public_club)
        _request(db, public_club, se, status="rejected")
        _submit(client, se.id)
        assert db.query(GuestRequest).count() == 2

    def test_rate_limit_per_email(self, client, db, public_club):
        evenings = [_evening(db, public_club, days=d) for d in range(1, 6)]
        for se in evenings:
            _submit(client, se.id)
        assert db.query(GuestRequest).count() == 3  # _MAX_REQUESTS_PER_EMAIL

    def test_rate_limit_per_ip(self, client, db, public_club):
        se = _evening(db, public_club)
        for i in range(7):
            _submit(client, se.id, email=f"gast{i}@example.com")
        assert db.query(GuestRequest).count() == 5  # _MAX_REQUESTS_PER_IP

    def test_never_mails_the_submitted_address(self, client, db, public_club):
        se = _evening(db, public_club)
        with patch("api.v1.guest_requests.send_club_email") as send:
            _submit(client, se.id)
        send.assert_not_called()


class TestPublicSingleEvening:
    def test_returns_evening_with_flag(self, client, db, public_club):
        se = _evening(db, public_club, guest_requests_enabled=False)
        r = client.get(f"{BASE}/{se.id}")
        assert r.status_code == 200
        assert r.json()["evening"]["id"] == se.id
        assert r.json()["evening"]["guest_requests_enabled"] is False

    def test_past_evening_is_404(self, client, db, public_club):
        se = _evening(db, public_club, days=-1)
        assert client.get(f"{BASE}/{se.id}").status_code == 404


# ── Members: overview & decisions ───────────────────────────────────────────

class TestGuestRequestOverview:
    def test_requires_login(self, client):
        assert client.get("/api/v1/guest-requests/").status_code == 401

    def test_lists_pending_first(self, client, db, club, auth_headers):
        se = _evening(db, club)
        decided = _request(db, club, se, status="rejected", decided_at=datetime.now(UTC))
        pending = _request(db, club, se)
        r = client.get("/api/v1/guest-requests/", headers=auth_headers)
        assert r.status_code == 200
        body = r.json()
        assert [x["id"] for x in body] == [pending.id, decided.id]
        assert body[0]["venue"] == "Altes Schalthaus"
        assert body[0]["evening_cancelled"] is False

    def test_other_clubs_requests_hidden(self, client, db, club, auth_headers):
        other = Club(name="Other", slug="other-club")
        db.add(other)
        db.commit()
        try:
            se = _evening(db, other)
            _request(db, other, se)
            assert client.get("/api/v1/guest-requests/", headers=auth_headers).json() == []
        finally:
            db.query(GuestRequest).filter(GuestRequest.club_id == other.id).delete()
            db.query(ScheduledEvening).filter(ScheduledEvening.club_id == other.id).delete()
            db.delete(other)
            db.commit()


class TestGuestRequestDecision:
    def _decide(self, client, auth_headers, rid, action, smtp=SMTP):
        with patch("api.v1.guest_requests.get_club_email_config", return_value=smtp), \
             patch("api.v1.guest_requests.send_club_email") as send:
            r = client.post(f"/api/v1/guest-requests/{rid}/{action}", headers=auth_headers)
        return r, send

    def test_member_approves_adds_guest_and_mails(self, client, db, club, user: User, auth_headers):
        se = _evening(db, club, days=None)
        req = _request(db, club, se)
        r, send = self._decide(client, auth_headers, req.id, "approve")
        assert r.status_code == 200
        assert r.json()["status"] == "approved"
        assert r.json()["guest_notified"] is True
        db.refresh(req)
        assert req.decided_by == user.id
        guest = db.query(ScheduledEveningGuest).filter(ScheduledEveningGuest.id == req.guest_id).one()
        assert (guest.scheduled_evening_id, guest.name) == (se.id, "Anna")
        (_, to, subject, text, _html), _ = send.call_args
        assert to == "anna@example.com"
        assert subject == "Du bist dabei: Gastkegeln am 14.11.2099"
        assert "Samstag, 14. November 2099 um 20:00 Uhr" in text
        assert "Ort: Altes Schalthaus" in text

    def test_member_rejects_and_mails(self, client, db, club, auth_headers):
        se = _evening(db, club, days=None)
        req = _request(db, club, se)
        r, send = self._decide(client, auth_headers, req.id, "reject")
        assert r.status_code == 200
        assert r.json()["status"] == "rejected"
        assert db.query(ScheduledEveningGuest).count() == 0
        assert db.query(RegularMember).count() == 0
        assert send.call_args[0][2] == "Deine Anfrage zum Gastkegeln am 14.11.2099"

    def test_approve_saves_guest_as_known_guest(self, client, db, club, auth_headers):
        """Approval creates the roster entry right away, so the guest shows up under
        "Bekannte Gäste" immediately instead of only when the evening starts."""
        se = _evening(db, club)
        req = _request(db, club, se)
        r, _ = self._decide(client, auth_headers, req.id, "approve")
        assert r.status_code == 200
        member = db.query(RegularMember).filter(RegularMember.club_id == club.id).one()
        assert (member.name, member.is_guest, member.is_active) == ("Anna Gast", True, True)
        guest = db.query(ScheduledEveningGuest).one()
        assert guest.regular_member_id == member.id
        listed = client.get("/api/v1/club/regular-members", headers=auth_headers).json()
        assert any(m["id"] == member.id and m["is_guest"] for m in listed)

    def test_approve_sets_first_name_as_nickname_for_new_guest(self, client, db, club, auth_headers):
        se = _evening(db, club)
        req = _request(db, club, se)
        r, _ = self._decide(client, auth_headers, req.id, "approve")
        assert r.status_code == 200
        member = db.query(RegularMember).filter(RegularMember.club_id == club.id).one()
        assert member.nickname == "Anna"
        assert db.query(ScheduledEveningGuest).one().name == "Anna"

    def test_approve_links_same_named_known_guest(self, client, db, club, auth_headers):
        """A known guest with the same full name is linked instead of duplicated (case-insensitive)."""
        se = _evening(db, club)
        req = _request(db, club, se)
        known = RegularMember(club_id=club.id, name="anna gast", nickname="Ännchen",
                               is_guest=True, is_active=True)
        db.add(known)
        db.commit()
        r, _ = self._decide(client, auth_headers, req.id, "approve")
        assert r.status_code == 200
        assert db.query(RegularMember).filter(RegularMember.club_id == club.id).count() == 1
        guest = db.query(ScheduledEveningGuest).one()
        assert guest.regular_member_id == known.id
        assert guest.name == "Ännchen"  # display name of the linked entry

    def test_approve_does_not_match_nickname(self, client, db, club, auth_headers):
        """Matching is on the full name only — a Kegelname that equals the request name must
        not link the request to a different person."""
        se = _evening(db, club)
        req = _request(db, club, se)  # name "Anna Gast"
        known = RegularMember(club_id=club.id, name="Anna Schmidt", nickname="Anna Gast",
                              is_guest=True, is_active=True)
        db.add(known)
        db.commit()
        r, _ = self._decide(client, auth_headers, req.id, "approve")
        assert r.status_code == 200
        assert db.query(RegularMember).filter(RegularMember.club_id == club.id).count() == 2
        guest = db.query(ScheduledEveningGuest).one()
        assert guest.regular_member_id != known.id

    def test_without_smtp_decision_is_saved_but_reported(self, client, db, club, auth_headers):
        req = _request(db, club, _evening(db, club))
        r, send = self._decide(client, auth_headers, req.id, "approve", smtp=None)
        assert r.status_code == 200
        assert r.json()["guest_notified"] is False
        send.assert_not_called()

    def test_failing_smtp_is_reported_not_raised(self, client, db, club, auth_headers):
        req = _request(db, club, _evening(db, club))
        with patch("api.v1.guest_requests.get_club_email_config", return_value=SMTP), \
             patch("api.v1.guest_requests.send_club_email", side_effect=OSError("down")):
            r = client.post(f"/api/v1/guest-requests/{req.id}/reject", headers=auth_headers)
        assert r.status_code == 200
        assert r.json()["guest_notified"] is False

    def test_already_decided_is_400(self, client, db, club, auth_headers):
        req = _request(db, club, _evening(db, club), status="approved")
        r, _ = self._decide(client, auth_headers, req.id, "reject")
        assert r.status_code == 400

    def test_cancelled_evening_can_only_be_rejected(self, client, db, club, auth_headers):
        req = _request(db, club, _evening(db, club, is_deleted=True))
        assert self._decide(client, auth_headers, req.id, "approve")[0].status_code == 400
        assert self._decide(client, auth_headers, req.id, "reject")[0].status_code == 200

    def test_unknown_or_foreign_request_is_404(self, client, auth_headers):
        assert self._decide(client, auth_headers, 999999, "approve")[0].status_code == 404

    def test_requires_login(self, client, db, club):
        req = _request(db, club, _evening(db, club))
        assert client.post(f"/api/v1/guest-requests/{req.id}/approve").status_code == 401


# ── Notification category ───────────────────────────────────────────────────

class TestGuestRequestCategory:
    def test_defaults_to_email(self, user: User):
        user.push_preferences = {}
        assert _user_channels(user, "guest_requests") == ["email"]
        assert _user_channels(user, "schedule") == ["push"]

    def test_member_can_opt_out(self, client, db, user: User, auth_headers):
        r = client.get("/api/v1/push/preferences", headers=auth_headers)
        assert r.json()["guest_requests"] == ["email"]
        r = client.patch("/api/v1/push/preferences", json={"guest_requests": []}, headers=auth_headers)
        assert r.json()["guest_requests"] == []
        db.refresh(user)
        assert _user_channels(user, "guest_requests") == []

    def test_schedule_toggle_round_trips(self, client, db, club, user: User, auth_headers):
        with patch("api.v1.schedule.push_to_club"):
            r = client.post("/api/v1/schedule/", json={"date": "2099-11-14T20:00", "guest_requests_enabled": False},
                            headers=auth_headers)
            assert r.json()["guest_requests_enabled"] is False
            r = client.patch(f"/api/v1/schedule/{r.json()['id']}", json={"guest_requests_enabled": True},
                             headers=auth_headers)
        assert r.json()["guest_requests_enabled"] is True


# ── Backfill migration (071) ────────────────────────────────────────────────

class TestBackfillMigration:
    def test_migration_backfills_unlinked_guests_and_approved_requests(self, db, club):
        from pathlib import Path
        import importlib.util
        from sqlalchemy import text
        path = Path(__file__).resolve().parent.parent / "alembic" / "versions" / "071_backfill_guest_members.py"
        spec = importlib.util.spec_from_file_location("migration_071", path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)

        # Simulate pre-079 schema expected by migration 071
        for col in ("is_committee", "is_auditor", "is_zeugwart"):
            try:
                db.execute(text(f"ALTER TABLE regular_member ADD COLUMN {col} BOOLEAN DEFAULT 0"))
            except Exception:
                pass
        db.commit()

        se = _evening(db, club)
        # 1. Existing planned guest without regular_member_id (legacy row)
        g1 = ScheduledEveningGuest(scheduled_evening_id=se.id, name="Alt-Gast Unverlinkt", regular_member_id=None)
        # 2. Existing planned guest matching an already known guest
        known = RegularMember(club_id=club.id, name="Bekannter Gast", nickname="Beki", is_guest=True, is_active=True)
        db.add(known)
        db.flush()
        g2 = ScheduledEveningGuest(scheduled_evening_id=se.id, name="bekannter gast", regular_member_id=None)
        # 3. Approved guest request without guest_id
        req = GuestRequest(club_id=club.id, scheduled_evening_id=se.id, name="Formular Genehmigt",
                           email="g@test.de", status="approved", guest_id=None)
        db.add_all([g1, g2, req])
        db.commit()

        # Run migration upgrade with mocked op.get_bind()
        with patch.object(migration.op, "get_bind", return_value=db.connection()):
            migration.upgrade()
            db.commit()

        # Verify g1 got a newly created RegularMember
        db.refresh(g1)
        assert g1.regular_member_id is not None
        rm1 = db.get(RegularMember, g1.regular_member_id)
        assert rm1.name == "Alt-Gast Unverlinkt"
        assert rm1.is_guest is True

        # Verify g2 was linked to existing known guest
        db.refresh(g2)
        assert g2.regular_member_id == known.id
        assert g2.name == "Beki"

        # Verify req was created as RegularMember
        rm_req = db.query(RegularMember).filter(
            RegularMember.club_id == club.id, RegularMember.name == "Formular Genehmigt").first()
        assert rm_req is not None
        assert rm_req.is_guest is True

        # Running again is idempotent (no duplicate members)
        with patch.object(migration.op, "get_bind", return_value=db.connection()):
            migration.upgrade()
            db.commit()
        assert db.query(RegularMember).filter(RegularMember.club_id == club.id).count() == 3


# ── Reminder mail before the evening ──

class TestGuestReminders:
    """send_guest_reminders: planned guests with a contact address get one mail N days before."""

    @pytest.fixture()
    def mail_club(self, db: Session, club: Club) -> Club:
        db.add(ClubSettings(club_id=club.id, extra={"email": {"enabled": True, **SMTP}}))
        db.commit()
        db.refresh(club)
        return club

    CFG = {"guest_reminder": {"enabled": True, "days_before": 1}}

    def _guest(self, db, club, se, email="anna@example.com", name="Anna Gast", **member_kw):
        m = RegularMember(club_id=club.id, name=name, is_guest=True, is_active=True, email=email, **member_kw)
        db.add(m)
        db.flush()
        g = ScheduledEveningGuest(scheduled_evening_id=se.id, regular_member_id=m.id, name=name)
        db.add(g)
        db.commit()
        db.refresh(g)
        return g

    def _run(self, db, club, cfg=None):
        from api.v1.guest_requests import send_guest_reminders
        with patch("api.v1.guest_requests.send_club_email") as send:
            n = send_guest_reminders(db, club, cfg or self.CFG, date.today())
        return n, send

    def test_mails_guest_once(self, db: Session, mail_club: Club):
        g = self._guest(db, mail_club, _evening(db, mail_club, days=1))
        n, send = self._run(db, mail_club)
        assert n == 1
        assert send.call_args.args[1] == "anna@example.com"
        assert "Erinnerung" in send.call_args.args[2]
        db.refresh(g)
        assert g.reminded_at is not None
        # a second run (daily job + manual trigger) never mails again
        n, send = self._run(db, mail_club)
        assert n == 0
        send.assert_not_called()

    def test_reaches_hand_added_guest_with_address(self, db: Session, mail_club: Club):
        """Not only accepted requests: any guest on the list with a contact address."""
        self._guest(db, mail_club, _evening(db, mail_club, days=1), email="hand@example.com", name="Hans Hand")
        n, send = self._run(db, mail_club)
        assert n == 1
        assert send.call_args.args[1] == "hand@example.com"

    def test_guest_with_account_is_reached_at_the_login_address(self, db: Session, mail_club: Club):
        g = self._guest(db, mail_club, _evening(db, mail_club, days=1), email=None, name="Konto Gast")
        acct = User(email="konto@example.com", name="Konto Gast", hashed_password="x", role=UserRole.member,
                    club_id=mail_club.id, is_active=True, regular_member_id=g.regular_member_id)
        db.add(acct)
        db.commit()
        try:
            n, send = self._run(db, mail_club)
            assert n == 1
            assert send.call_args.args[1] == "konto@example.com"
        finally:
            db.delete(acct)
            db.commit()

    def test_skips_guest_without_or_with_placeholder_address(self, db: Session, mail_club: Club):
        se = _evening(db, mail_club, days=1)
        self._guest(db, mail_club, se, email=None, name="Ohne Adresse")
        self._guest(db, mail_club, se, email="member_ab12@kegelkasse.internal", name="Platzhalter")
        n, send = self._run(db, mail_club)
        assert n == 0
        send.assert_not_called()

    def test_disabled_sends_nothing(self, db: Session, mail_club: Club):
        self._guest(db, mail_club, _evening(db, mail_club, days=1))
        n, send = self._run(db, mail_club, {"guest_reminder": {"enabled": False}})
        assert n == 0
        send.assert_not_called()

    def test_wrong_day_and_cancelled_evening_are_skipped(self, db: Session, mail_club: Club):
        self._guest(db, mail_club, _evening(db, mail_club, days=3))
        self._guest(db, mail_club, _evening(db, mail_club, days=1, is_deleted=True), name="Abgesagt")
        n, send = self._run(db, mail_club)
        assert n == 0
        send.assert_not_called()

    def test_no_mail_server_sends_nothing_and_keeps_guest_unreminded(self, db: Session, club: Club):
        g = self._guest(db, club, _evening(db, club, days=1))
        n, send = self._run(db, club)
        assert n == 0
        send.assert_not_called()
        db.refresh(g)
        assert g.reminded_at is None

    def test_failed_mail_is_retried_next_run(self, db: Session, mail_club: Club):
        from api.v1.guest_requests import send_guest_reminders
        g = self._guest(db, mail_club, _evening(db, mail_club, days=1))
        with patch("api.v1.guest_requests.send_club_email", side_effect=OSError("smtp down")):
            assert send_guest_reminders(db, mail_club, self.CFG, date.today()) == 0
        db.refresh(g)
        assert g.reminded_at is None
        n, _ = self._run(db, mail_club)
        assert n == 1

    def test_approving_a_request_keeps_the_form_address_for_the_reminder(
            self, client: TestClient, db: Session, mail_club: Club, user: User, auth_headers):
        req = _request(db, mail_club, _evening(db, mail_club, days=1))
        with patch("api.v1.guest_requests.send_club_email"):
            assert client.post(f"/api/v1/guest-requests/{req.id}/approve", headers=auth_headers).status_code == 200
        member = db.query(RegularMember).filter(RegularMember.club_id == mail_club.id).one()
        assert member.email == "anna@example.com"
        n, send = self._run(db, mail_club)
        assert n == 1
        assert send.call_args.args[1] == "anna@example.com"
