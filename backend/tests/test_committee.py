"""Tests for committee endpoints — announcements, trips, and polls."""
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from core.security import create_access_token, get_password_hash
from models.user import User, UserRole
from models.evening import Evening, EveningPlayer, RegularMember
from models.penalty import PenaltyLog, PenaltyMode
from models.comment import Comment, ItemReaction
from models.committee import ClubAnnouncement, ClubTrip, ClubPoll, PollOption, PollVote, TripRsvp
from models.schedule import ScheduledEvening


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def admin_user(db, club):
    u = User(
        email="committeeadmin@test.de",
        name="Committee Admin",
        username="committeeadmin",
        hashed_password=get_password_hash("adminpass"),
        role=UserRole.admin,
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u


@pytest.fixture()
def admin_headers(admin_user):
    token = create_access_token({"sub": str(admin_user.id)})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def cleanup(db, club):
    yield
    # poll children first
    poll_ids = [p.id for p in db.query(ClubPoll).filter(ClubPoll.club_id == club.id).all()]
    if poll_ids:
        db.query(PollVote).filter(PollVote.poll_id.in_(poll_ids)).delete(synchronize_session=False)
        db.query(PollOption).filter(PollOption.poll_id.in_(poll_ids)).delete(synchronize_session=False)
    db.query(Comment).filter(Comment.parent_type.in_(("announcement", "trip"))).delete(synchronize_session=False)
    db.query(ItemReaction).filter(ItemReaction.parent_type.in_(("announcement", "trip"))).delete(synchronize_session=False)
    db.query(ClubPoll).filter(ClubPoll.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubAnnouncement).filter(ClubAnnouncement.club_id == club.id).delete(synchronize_session=False)
    db.query(TripRsvp).delete(synchronize_session=False)
    db.query(ClubTrip).filter(ClubTrip.club_id == club.id).delete(synchronize_session=False)
    db.query(ScheduledEvening).filter(ScheduledEvening.club_id == club.id).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.commit()


# ---------------------------------------------------------------------------
# GET /api/v1/committee/announcements
# ---------------------------------------------------------------------------

class TestListAnnouncements:
    def test_empty_list(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/committee/announcements", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_returns_announcement(self, client: TestClient, db, club, admin_user, auth_headers):
        ann = ClubAnnouncement(
            club_id=club.id,
            title="Test Announcement",
            text="Hello club!",
            created_by=admin_user.id,
        )
        db.add(ann)
        db.commit()
        resp = client.get("/api/v1/committee/announcements", headers=auth_headers)
        data = resp.json()
        assert len(data) == 1
        assert data[0]["title"] == "Test Announcement"

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/committee/announcements")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# POST /api/v1/committee/announcements
# ---------------------------------------------------------------------------

class TestCreateAnnouncement:
    def test_admin_can_create(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/announcements", json={
            "title": "New Event",
            "text": "Details here",
        }, headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["title"] == "New Event"
        assert data["text"] == "Details here"

    def test_member_can_create_and_delete_own(self, client: TestClient, auth_headers):
        resp = client.post("/api/v1/committee/announcements", json={"title": "Von Mitglied"}, headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json()["can_edit"] is True
        aid = resp.json()["id"]
        assert client.delete(f"/api/v1/committee/announcements/{aid}", headers=auth_headers).status_code == 204

    def test_list_flags_can_edit_only_for_own(self, client: TestClient, db, club, admin_user, auth_headers):
        db.add(ClubAnnouncement(club_id=club.id, title="Admin-Post", created_by=admin_user.id))
        db.commit()
        data = client.get("/api/v1/committee/announcements", headers=auth_headers).json()
        assert data[0]["can_edit"] is False
        assert "updated_at" in data[0]

    def test_requires_auth(self, client: TestClient):
        resp = client.post("/api/v1/committee/announcements", json={"title": "X"})
        assert resp.status_code == 401

    def test_title_only_is_valid(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/announcements", json={
            "title": "Title Only",
        }, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["text"] is None

    def test_list_includes_activity_counts(self, client: TestClient, auth_headers, admin_headers):
        aid = client.post("/api/v1/committee/announcements", json={"title": "Aktiv"}, headers=admin_headers).json()["id"]
        tid = client.post("/api/v1/committee/trips", json={"date": "2030-05-01T10:00", "destination": "Harz"}, headers=admin_headers).json()["id"]
        client.post(f"/api/v1/comments/announcement/{aid}", json={"text": "Bin dabei"}, headers=auth_headers)
        client.post(f"/api/v1/comments/item-reaction/trip/{tid}", json={"emoji": "❤️"}, headers=auth_headers)

        anns = client.get("/api/v1/committee/announcements", headers=auth_headers).json()
        assert anns[0]["comment_count"] == 1
        assert anns[0]["reaction_count"] == 0
        assert anns[0]["last_activity_at"] is not None

        trips = client.get("/api/v1/committee/trips", headers=auth_headers).json()
        assert trips[0]["comment_count"] == 0
        assert trips[0]["reaction_count"] == 1
        assert trips[0]["last_activity_at"] is not None


# ---------------------------------------------------------------------------
# DELETE /api/v1/committee/announcements/{aid}
# ---------------------------------------------------------------------------

class TestScheduledAnnouncements:
    URL = "/api/v1/committee/announcements"
    LATER = "2099-01-05T20:00:00+01:00"

    @pytest.fixture()
    def post(self, client: TestClient, auth_headers) -> dict:
        return client.post(self.URL, json={"title": "Bald", "text": "Alt", "publish_at": self.LATER},
                           headers=auth_headers).json()

    def test_only_the_author_sees_it(self, client: TestClient, post, auth_headers, admin_headers):
        assert post["publish_at"] == "2099-01-05T19:00:00+00:00"
        assert client.get(self.URL, headers=auth_headers).json() == []
        assert [a["id"] for a in client.get(f"{self.URL}/scheduled", headers=auth_headers).json()] == [post["id"]]
        assert client.get(f"{self.URL}/scheduled", headers=admin_headers).json() == []
        aid = post["id"]
        assert client.patch(f"{self.URL}/{aid}", json={"title": "x"}, headers=admin_headers).status_code == 404
        assert client.delete(f"{self.URL}/{aid}", headers=admin_headers).status_code == 404
        assert client.post(f"/api/v1/comments/announcement/{aid}", json={"text": "x"},
                           headers=admin_headers).status_code == 404
        assert client.get(f"{self.URL}/scheduled").status_code in (401, 403)

    def test_change_then_publish_now(self, client: TestClient, post, auth_headers, admin_headers):
        url = f"{self.URL}/{post['id']}"
        r = client.patch(url, json={"text": "Neu", "publish_at": "2098-01-01T10:00:00Z"}, headers=auth_headers)
        assert (r.json()["title"], r.json()["text"], r.json()["publish_at"]) == (
            "Bald", "Neu", "2098-01-01T10:00:00+00:00")
        assert client.patch(url, json={"publish_at": None}, headers=auth_headers).json()["publish_at"] is None
        assert [a["text"] for a in client.get(self.URL, headers=admin_headers).json()] == ["Neu"]
        assert client.patch(url, json={"text": "x"}, headers=auth_headers).status_code == 404

    def test_a_past_time_publishes_at_once(self, client: TestClient, auth_headers):
        r = client.post(self.URL, json={"title": "Jetzt", "publish_at": "2020-01-01T10:00:00Z"}, headers=auth_headers)
        assert r.json()["publish_at"] is None
        assert len(client.get(self.URL, headers=auth_headers).json()) == 1

    def test_author_can_delete_it(self, client: TestClient, post, auth_headers):
        assert client.delete(f"{self.URL}/{post['id']}", headers=auth_headers).status_code == 204
        assert client.get(f"{self.URL}/scheduled", headers=auth_headers).json() == []


class TestDeleteAnnouncement:
    def test_admin_can_delete(self, client: TestClient, db, club, admin_user, admin_headers):
        ann = ClubAnnouncement(
            club_id=club.id,
            title="To Delete",
            created_by=admin_user.id,
        )
        db.add(ann)
        db.commit()
        resp = client.delete(f"/api/v1/committee/announcements/{ann.id}", headers=admin_headers)
        assert resp.status_code == 204
        db.refresh(ann)
        assert ann.is_deleted is True

    def test_member_cannot_delete(self, client: TestClient, db, club, admin_user, auth_headers):
        ann = ClubAnnouncement(
            club_id=club.id,
            title="Protected",
            created_by=admin_user.id,
        )
        db.add(ann)
        db.commit()
        resp = client.delete(f"/api/v1/committee/announcements/{ann.id}", headers=auth_headers)
        assert resp.status_code == 403

    def test_nonexistent_returns_404(self, client: TestClient, admin_headers):
        resp = client.delete("/api/v1/committee/announcements/99999", headers=admin_headers)
        assert resp.status_code == 404

    def test_deleted_announcement_not_in_list(self, client: TestClient, db, club, admin_user, admin_headers, auth_headers):
        ann = ClubAnnouncement(
            club_id=club.id,
            title="Hide Me",
            created_by=admin_user.id,
        )
        db.add(ann)
        db.commit()
        client.delete(f"/api/v1/committee/announcements/{ann.id}", headers=admin_headers)
        resp = client.get("/api/v1/committee/announcements", headers=auth_headers)
        assert all(a["title"] != "Hide Me" for a in resp.json())


# ---------------------------------------------------------------------------
# GET /api/v1/committee/trips
# ---------------------------------------------------------------------------

class TestListTrips:
    def test_empty_list(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/committee/trips", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_returns_trip(self, client: TestClient, db, club, admin_user, auth_headers):
        from datetime import datetime, UTC
        trip = ClubTrip(
            club_id=club.id,
            date=datetime(2025, 8, 10, 10, 0, tzinfo=UTC),
            destination="Hamburg",
            created_by=admin_user.id,
        )
        db.add(trip)
        db.commit()
        resp = client.get("/api/v1/committee/trips", headers=auth_headers)
        data = resp.json()
        assert len(data) == 1
        assert data[0]["destination"] == "Hamburg"

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/committee/trips")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# POST /api/v1/committee/trips
# ---------------------------------------------------------------------------

class TestCreateTrip:
    def test_admin_can_create_trip(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "2025-09-15T10:00",
            "destination": "Berlin",
            "note": "Fun trip!",
        }, headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["destination"] == "Berlin"
        assert data["note"] == "Fun trip!"

    def test_member_cannot_create_trip(self, client: TestClient, auth_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "2025-09-15T10:00",
            "destination": "Unauthorized",
        }, headers=auth_headers)
        assert resp.status_code == 403

    def test_invalid_date_format_returns_400(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "not-a-date",
            "destination": "Nowhere",
        }, headers=admin_headers)
        assert resp.status_code == 400


class TestTripEndDate:
    def test_create_with_end_date(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "2025-09-15", "end_date": "2025-09-17", "destination": "Prag",
        }, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["end_date"] == "2025-09-17T00:00"

    def test_end_date_defaults_to_null(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "2025-09-15", "destination": "Wien",
        }, headers=admin_headers)
        assert resp.json()["end_date"] is None

    def test_same_day_end_date_is_allowed(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "2025-09-15T10:00", "end_date": "2025-09-15", "destination": "Bonn",
        }, headers=admin_headers)
        assert resp.status_code == 200

    def test_end_before_start_is_rejected(self, client: TestClient, db, club, admin_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "2025-09-15", "end_date": "2025-09-14", "destination": "Nope",
        }, headers=admin_headers)
        assert resp.status_code == 400
        assert db.query(ClubTrip).filter(ClubTrip.club_id == club.id).count() == 0

    def test_invalid_end_date_format_returns_400(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/trips", json={
            "date": "2025-09-15", "end_date": "garbage", "destination": "Nope",
        }, headers=admin_headers)
        assert resp.status_code == 400

    def test_patch_sets_and_clears_end_date(self, client: TestClient, db, club, admin_user, admin_headers):
        trip = TestUpdateTrip()._create_trip(db, club, admin_user)
        url = f"/api/v1/committee/trips/{trip.id}"
        resp = client.patch(url, json={"end_date": "2025-08-12"}, headers=admin_headers)
        assert resp.json()["end_date"] == "2025-08-12T00:00"
        resp = client.patch(url, json={"end_date": ""}, headers=admin_headers)
        assert resp.status_code == 200 and resp.json()["end_date"] is None

    def test_patch_rejects_range_that_would_end_before_start(self, client: TestClient, db, club, admin_user,
                                                             admin_headers):
        trip = TestUpdateTrip()._create_trip(db, club, admin_user)  # starts 2025-08-10
        url = f"/api/v1/committee/trips/{trip.id}"
        client.patch(url, json={"end_date": "2025-08-12"}, headers=admin_headers)
        # moving the start past the existing end must fail and leave the trip untouched
        resp = client.patch(url, json={"date": "2025-08-20"}, headers=admin_headers)
        assert resp.status_code == 400
        db.expire_all()
        assert db.get(ClubTrip, trip.id).date.date().isoformat() == "2025-08-10"

    def test_listing_includes_end_date(self, client: TestClient, db, club, admin_user, admin_headers):
        trip = TestUpdateTrip()._create_trip(db, club, admin_user)
        client.patch(f"/api/v1/committee/trips/{trip.id}", json={"end_date": "2025-08-11"}, headers=admin_headers)
        listed = client.get("/api/v1/committee/trips", headers=admin_headers).json()
        assert listed[0]["end_date"] == "2025-08-11T00:00"


# ---------------------------------------------------------------------------
# PATCH /api/v1/committee/trips/{tid}
# ---------------------------------------------------------------------------

class TestUpdateTrip:
    def _create_trip(self, db, club, admin_user):
        from datetime import datetime, UTC
        trip = ClubTrip(
            club_id=club.id,
            date=datetime(2025, 8, 10, 10, 0, tzinfo=UTC),
            destination="Old Destination",
            created_by=admin_user.id,
        )
        db.add(trip)
        db.commit()
        db.refresh(trip)
        return trip

    def test_admin_can_update_destination(self, client: TestClient, db, club, admin_user, admin_headers):
        trip = self._create_trip(db, club, admin_user)
        resp = client.patch(f"/api/v1/committee/trips/{trip.id}", json={
            "destination": "Munich",
        }, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["destination"] == "Munich"

    def test_patch_sets_updated_at(self, client: TestClient, db, club, admin_user, admin_headers):
        trip = ClubTrip(club_id=club.id, date=datetime(2030, 1, 1, tzinfo=UTC), destination="Alt", created_by=admin_user.id)
        db.add(trip)
        db.commit()
        assert client.get("/api/v1/committee/trips", headers=admin_headers).json()[0]["updated_at"] is None
        resp = client.patch(f"/api/v1/committee/trips/{trip.id}", json={"destination": "Neu"}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["updated_at"] is not None

    def test_member_cannot_update(self, client: TestClient, db, club, admin_user, auth_headers):
        trip = self._create_trip(db, club, admin_user)
        resp = client.patch(f"/api/v1/committee/trips/{trip.id}", json={
            "destination": "Hacked",
        }, headers=auth_headers)
        assert resp.status_code == 403

    def test_nonexistent_returns_404(self, client: TestClient, admin_headers):
        resp = client.patch("/api/v1/committee/trips/99999", json={"destination": "X"}, headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# DELETE /api/v1/committee/trips/{tid}
# ---------------------------------------------------------------------------

class TestDeleteTrip:
    def _create_trip(self, db, club, admin_user):
        from datetime import datetime, UTC
        trip = ClubTrip(
            club_id=club.id,
            date=datetime(2025, 8, 10, 10, 0, tzinfo=UTC),
            destination="Trip to Delete",
            created_by=admin_user.id,
        )
        db.add(trip)
        db.commit()
        db.refresh(trip)
        return trip

    def test_admin_can_delete_trip(self, client: TestClient, db, club, admin_user, admin_headers):
        trip = self._create_trip(db, club, admin_user)
        resp = client.delete(f"/api/v1/committee/trips/{trip.id}", headers=admin_headers)
        assert resp.status_code == 204
        db.refresh(trip)
        assert trip.is_deleted is True

    def test_member_cannot_delete_trip(self, client: TestClient, db, club, admin_user, auth_headers):
        trip = self._create_trip(db, club, admin_user)
        resp = client.delete(f"/api/v1/committee/trips/{trip.id}", headers=auth_headers)
        assert resp.status_code == 403

    def test_nonexistent_returns_404(self, client: TestClient, admin_headers):
        resp = client.delete("/api/v1/committee/trips/99999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# GET /api/v1/committee/members
# ---------------------------------------------------------------------------

class TestListCommitteeMembers:
    def test_returns_committee_members_only(self, client: TestClient, db, club, auth_headers):
        non_committee = RegularMember(club_id=club.id, name="Normal")
        committee = RegularMember(club_id=club.id, name="Committee Person")
        db.add_all([non_committee, committee])
        db.flush()
        cu = User(
            email="committeeperson@test.de",
            name="Committee Person",
            hashed_password=get_password_hash("x"),
            roles=[UserRole.committee.value, UserRole.member.value],
            club_id=club.id,
            regular_member_id=committee.id,
            is_active=True,
        )
        db.add(cu)
        db.commit()
        resp = client.get("/api/v1/committee/members", headers=auth_headers)
        assert resp.status_code == 200
        names = [m["name"] for m in resp.json()]
        assert "Committee Person" in names
        assert "Normal" not in names

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/committee/members")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _create_poll(db, club, admin_user, mode="single", is_closed=False):
    poll = ClubPoll(
        club_id=club.id,
        title="Wohin fahren wir?",
        text="Bitte abstimmen",
        mode=mode,
        is_closed=is_closed,
        created_by=admin_user.id,
    )
    db.add(poll)
    db.flush()
    opts = [
        PollOption(poll_id=poll.id, text="Berlin", sort_order=0),
        PollOption(poll_id=poll.id, text="Hamburg", sort_order=1),
        PollOption(poll_id=poll.id, text="München", sort_order=2),
    ]
    for o in opts:
        db.add(o)
    db.commit()
    db.refresh(poll)
    return poll, opts


# ---------------------------------------------------------------------------
# GET /api/v1/committee/polls
# ---------------------------------------------------------------------------

class TestListPolls:
    def test_empty_list(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/committee/polls", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_returns_poll_with_options(self, client: TestClient, db, club, admin_user, auth_headers):
        _create_poll(db, club, admin_user)
        resp = client.get("/api/v1/committee/polls", headers=auth_headers)
        data = resp.json()
        assert len(data) == 1
        assert data[0]["title"] == "Wohin fahren wir?"
        assert len(data[0]["options"]) == 3
        assert data[0]["options"][0]["text"] == "Berlin"
        assert data[0]["options"][0]["vote_count"] == 0
        assert data[0]["options"][0]["voted_by_me"] is False

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/committee/polls")
        assert resp.status_code == 401

    def test_deleted_poll_not_listed(self, client: TestClient, db, club, admin_user, auth_headers, admin_headers):
        poll, _ = _create_poll(db, club, admin_user)
        client.delete(f"/api/v1/committee/polls/{poll.id}", headers=admin_headers)
        resp = client.get("/api/v1/committee/polls", headers=auth_headers)
        assert resp.json() == []


# ---------------------------------------------------------------------------
# POST /api/v1/committee/polls
# ---------------------------------------------------------------------------

class TestCreatePoll:
    def test_admin_can_create_single(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/polls", json={
            "title": "Neue Frage",
            "mode": "single",
            "options": ["Ja", "Nein"],
        }, headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["title"] == "Neue Frage"
        assert data["mode"] == "single"
        assert len(data["options"]) == 2
        assert data["is_closed"] is False

    def test_admin_can_create_multi(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/polls", json={
            "title": "Was esst ihr?",
            "mode": "multi",
            "options": ["Pizza", "Pasta", "Salat"],
        }, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["mode"] == "multi"

    def test_member_can_create_and_manage_own(self, client: TestClient, auth_headers):
        resp = client.post("/api/v1/committee/polls", json={
            "title": "Von Mitglied",
            "mode": "single",
            "options": ["A", "B"],
        }, headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json()["can_edit"] is True
        pid = resp.json()["id"]
        assert client.patch(f"/api/v1/committee/polls/{pid}", json={"is_closed": True},
                            headers=auth_headers).status_code == 200
        assert client.delete(f"/api/v1/committee/polls/{pid}", headers=auth_headers).status_code == 204

    def test_requires_auth(self, client: TestClient):
        resp = client.post("/api/v1/committee/polls", json={
            "title": "X", "mode": "single", "options": ["A", "B"],
        })
        assert resp.status_code == 401

    def test_invalid_mode_returns_400(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/polls", json={
            "title": "X",
            "mode": "invalid",
            "options": ["A", "B"],
        }, headers=admin_headers)
        assert resp.status_code == 400

    def test_too_few_options_returns_400(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/polls", json={
            "title": "X",
            "mode": "single",
            "options": ["Only one"],
        }, headers=admin_headers)
        assert resp.status_code == 400

    def test_empty_option_text_returns_400(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/committee/polls", json={
            "title": "X",
            "mode": "single",
            "options": ["Valid", "   "],
        }, headers=admin_headers)
        assert resp.status_code == 400


# ---------------------------------------------------------------------------
# PATCH /api/v1/committee/polls/{pid}
# ---------------------------------------------------------------------------

class TestUpdatePoll:
    def test_admin_can_close_poll(self, client: TestClient, db, club, admin_user, admin_headers):
        poll, _ = _create_poll(db, club, admin_user)
        resp = client.patch(f"/api/v1/committee/polls/{poll.id}", json={"is_closed": True}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["is_closed"] is True

    def test_admin_can_reopen_poll(self, client: TestClient, db, club, admin_user, admin_headers):
        poll, _ = _create_poll(db, club, admin_user, is_closed=True)
        resp = client.patch(f"/api/v1/committee/polls/{poll.id}", json={"is_closed": False}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["is_closed"] is False

    def test_member_cannot_update(self, client: TestClient, db, club, admin_user, auth_headers):
        poll, _ = _create_poll(db, club, admin_user)
        resp = client.patch(f"/api/v1/committee/polls/{poll.id}", json={"is_closed": True}, headers=auth_headers)
        assert resp.status_code == 403

    def test_nonexistent_returns_404(self, client: TestClient, admin_headers):
        resp = client.patch("/api/v1/committee/polls/99999", json={"is_closed": True}, headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# DELETE /api/v1/committee/polls/{pid}
# ---------------------------------------------------------------------------

class TestDeletePoll:
    def test_admin_can_delete(self, client: TestClient, db, club, admin_user, admin_headers):
        poll, _ = _create_poll(db, club, admin_user)
        resp = client.delete(f"/api/v1/committee/polls/{poll.id}", headers=admin_headers)
        assert resp.status_code == 204
        db.refresh(poll)
        assert poll.is_deleted is True

    def test_member_cannot_delete(self, client: TestClient, db, club, admin_user, auth_headers):
        poll, _ = _create_poll(db, club, admin_user)
        resp = client.delete(f"/api/v1/committee/polls/{poll.id}", headers=auth_headers)
        assert resp.status_code == 403

    def test_nonexistent_returns_404(self, client: TestClient, admin_headers):
        resp = client.delete("/api/v1/committee/polls/99999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# POST /api/v1/committee/polls/{pid}/vote
# ---------------------------------------------------------------------------

class TestCastVote:
    def test_member_can_vote_single(self, client: TestClient, db, club, admin_user, user, auth_headers):
        poll, opts = _create_poll(db, club, admin_user)
        resp = client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                           json={"option_ids": [opts[0].id]}, headers=auth_headers)
        assert resp.status_code == 204
        # Check vote reflected in list
        data = client.get("/api/v1/committee/polls", headers=auth_headers).json()
        voted_opt = next(o for o in data[0]["options"] if o["id"] == opts[0].id)
        assert voted_opt["vote_count"] == 1
        assert voted_opt["voted_by_me"] is True

    def test_member_can_vote_multi(self, client: TestClient, db, club, admin_user, user, auth_headers):
        poll, opts = _create_poll(db, club, admin_user, mode="multi")
        resp = client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                           json={"option_ids": [opts[0].id, opts[1].id]}, headers=auth_headers)
        assert resp.status_code == 204

    def test_single_poll_rejects_multiple_options(self, client: TestClient, db, club, admin_user, auth_headers):
        poll, opts = _create_poll(db, club, admin_user, mode="single")
        resp = client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                           json={"option_ids": [opts[0].id, opts[1].id]}, headers=auth_headers)
        assert resp.status_code == 400

    def test_cannot_vote_on_closed_poll(self, client: TestClient, db, club, admin_user, auth_headers):
        poll, opts = _create_poll(db, club, admin_user, is_closed=True)
        resp = client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                           json={"option_ids": [opts[0].id]}, headers=auth_headers)
        assert resp.status_code == 400

    def test_invalid_option_returns_400(self, client: TestClient, db, club, admin_user, auth_headers):
        poll, _ = _create_poll(db, club, admin_user)
        resp = client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                           json={"option_ids": [99999]}, headers=auth_headers)
        assert resp.status_code == 400

    def test_revoting_replaces_previous_vote(self, client: TestClient, db, club, admin_user, user, auth_headers):
        poll, opts = _create_poll(db, club, admin_user)
        client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                    json={"option_ids": [opts[0].id]}, headers=auth_headers)
        client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                    json={"option_ids": [opts[1].id]}, headers=auth_headers)
        data = client.get("/api/v1/committee/polls", headers=auth_headers).json()
        poll_data = data[0]
        opt0 = next(o for o in poll_data["options"] if o["id"] == opts[0].id)
        opt1 = next(o for o in poll_data["options"] if o["id"] == opts[1].id)
        assert opt0["vote_count"] == 0
        assert opt1["vote_count"] == 1
        assert opt1["voted_by_me"] is True

    def test_requires_auth(self, client: TestClient, db, club, admin_user):
        poll, opts = _create_poll(db, club, admin_user)
        resp = client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                           json={"option_ids": [opts[0].id]})
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# DELETE /api/v1/committee/polls/{pid}/vote
# ---------------------------------------------------------------------------

class TestRetractVote:
    def test_member_can_retract(self, client: TestClient, db, club, admin_user, user, auth_headers):
        poll, opts = _create_poll(db, club, admin_user)
        client.post(f"/api/v1/committee/polls/{poll.id}/vote",
                    json={"option_ids": [opts[0].id]}, headers=auth_headers)
        resp = client.delete(f"/api/v1/committee/polls/{poll.id}/vote", headers=auth_headers)
        assert resp.status_code == 204
        data = client.get("/api/v1/committee/polls", headers=auth_headers).json()
        assert all(o["vote_count"] == 0 for o in data[0]["options"])
        assert all(not o["voted_by_me"] for o in data[0]["options"])

    def test_retract_on_closed_returns_400(self, client: TestClient, db, club, admin_user, auth_headers):
        poll, opts = _create_poll(db, club, admin_user, is_closed=True)
        resp = client.delete(f"/api/v1/committee/polls/{poll.id}/vote", headers=auth_headers)
        assert resp.status_code == 400

    def test_nonexistent_poll_returns_404(self, client: TestClient, auth_headers):
        resp = client.delete("/api/v1/committee/polls/99999/vote", headers=auth_headers)
        assert resp.status_code == 404

    def test_requires_auth(self, client: TestClient, db, club, admin_user):
        poll, _ = _create_poll(db, club, admin_user)
        resp = client.delete(f"/api/v1/committee/polls/{poll.id}/vote")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Date polls — create and turn a date into an evening / Kegelfahrt
# ---------------------------------------------------------------------------

class TestDatePolls:
    def _create(self, client, headers, date_options=None, **extra):
        return client.post("/api/v1/committee/polls", json={
            "title": "Wann?", "mode": "multi",
            "date_options": date_options or [
                {"date": "2027-05-21", "end_date": "2027-05-23"}, {"date": "2027-02-12"}],
            **extra,
        }, headers=headers)

    def _adopt(self, client, headers, poll, index, **body):
        return client.post(
            f"/api/v1/committee/polls/{poll['id']}/options/{poll['options'][index]['id']}/adopt",
            json=body, headers=headers)

    def test_create_sorts_dates(self, client: TestClient, auth_headers):
        resp = self._create(client, auth_headers)
        assert resp.status_code == 200
        poll = resp.json()
        assert poll["is_date_poll"] is True
        assert [(o["date"], o["end_date"]) for o in poll["options"]] == [
            ("2027-02-12", None), ("2027-05-21", "2027-05-23")]
        assert poll["options"][1]["text"] == "21.05.2027 – 23.05.2027"

    def test_text_poll_is_no_date_poll(self, client: TestClient, auth_headers):
        poll = client.post("/api/v1/committee/polls", json={
            "title": "Essen?", "options": ["Pizza", "Pasta"]}, headers=auth_headers).json()
        assert poll["is_date_poll"] is False
        assert self._adopt(client, auth_headers, poll, 0, target="evening").status_code == 400

    @pytest.mark.parametrize("date_options", [
        [{"date": "2027-02-12"}],
        [{"date": "2027-02-12"}, {"date": "2027-02-12", "end_date": "2027-02-12"}],
        [{"date": "2027-02-12", "end_date": "2027-02-11"}, {"date": "2027-03-12"}],
    ])
    def test_invalid_dates(self, client: TestClient, auth_headers, date_options):
        assert self._create(client, auth_headers, date_options).status_code == 400

    def test_options_and_dates_are_exclusive(self, client: TestClient, auth_headers):
        assert self._create(client, auth_headers, options=["A", "B"]).status_code == 400

    def test_adopt_as_evening_closes_poll(self, client: TestClient, db, auth_headers):
        poll = self._create(client, auth_headers).json()
        resp = self._adopt(client, auth_headers, poll, 0, target="evening", time="19:30", venue="Gasthaus")
        assert resp.status_code == 200
        data = resp.json()
        assert data["is_closed"] is True
        evening = db.get(ScheduledEvening, data["options"][0]["scheduled_evening_id"])
        assert evening.scheduled_at.strftime("%Y-%m-%dT%H:%M") == "2027-02-12T19:30"
        assert evening.venue == "Gasthaus"
        assert self._adopt(client, auth_headers, poll, 0, target="evening").status_code == 409
        # Deleting the evening frees the date again
        assert client.delete(f"/api/v1/schedule/{evening.id}", headers=auth_headers).status_code == 204
        assert client.get("/api/v1/committee/polls", headers=auth_headers).json()[0]["options"][0]["scheduled_evening_id"] is None
        assert self._adopt(client, auth_headers, poll, 0, target="evening").status_code == 200

    def test_adopt_as_trip(self, client: TestClient, db, admin_headers):
        poll = self._create(client, admin_headers).json()
        assert self._adopt(client, admin_headers, poll, 1, target="trip").status_code == 400
        resp = self._adopt(client, admin_headers, poll, 1, target="trip", destination="Willingen")
        assert resp.status_code == 200
        trip = db.get(ClubTrip, resp.json()["options"][1]["trip_id"])
        assert (trip.destination, trip.date.date().isoformat(), trip.end_date.date().isoformat()) == (
            "Willingen", "2027-05-21", "2027-05-23")

    def test_member_cannot_create_trip_from_own_poll(self, client: TestClient, auth_headers):
        poll = self._create(client, auth_headers).json()
        assert self._adopt(client, auth_headers, poll, 1, target="trip", destination="X").status_code == 403

    def test_member_cannot_adopt_foreign_poll(self, client: TestClient, auth_headers, admin_headers):
        poll = self._create(client, admin_headers).json()
        assert self._adopt(client, auth_headers, poll, 0, target="evening").status_code == 403

    def test_not_found_and_auth(self, client: TestClient, auth_headers):
        poll = self._create(client, auth_headers).json()
        url = f"/api/v1/committee/polls/{poll['id']}/options/99999/adopt"
        assert client.post(url, json={"target": "evening"}, headers=auth_headers).status_code == 404
        assert client.post("/api/v1/committee/polls/99999/options/1/adopt",
                           json={"target": "evening"}, headers=auth_headers).status_code == 404
        assert client.post(url, json={"target": "evening"}).status_code == 401


# ---------------------------------------------------------------------------
# Trip answers — /api/v1/committee/trips/{tid}/rsvp, /rsvp/member/{mid}, /rsvps
# ---------------------------------------------------------------------------

TRIPS = "/api/v1/committee/trips"


class TestTripRsvp:
    @pytest.fixture()
    def members(self, db, club, user):
        rows = [RegularMember(club_id=club.id, name=n, is_active=True) for n in ("Anna", "Bernd", "Clara")]
        db.add_all(rows)
        db.commit()
        user.regular_member_id = rows[0].id
        db.commit()
        yield rows
        user.regular_member_id = None
        db.commit()

    @pytest.fixture()
    def committee_headers(self, second_user, db):
        second_user.set_roles([UserRole.member, UserRole.committee])
        db.commit()
        return {"Authorization": f"Bearer {create_access_token({'sub': str(second_user.id)})}"}

    @pytest.fixture()
    def foreign_trip(self, db):
        from models.club import Club
        other = Club(name="Other", slug="other-trip-rsvp")
        db.add(other)
        db.commit()
        trip = ClubTrip(club_id=other.id, date=datetime.now(UTC) + timedelta(days=5), destination="Geheim")
        db.add(trip)
        db.commit()
        yield trip
        db.query(RegularMember).filter(RegularMember.club_id == other.id).delete(synchronize_session=False)
        db.query(ClubTrip).filter(ClubTrip.club_id == other.id).delete(synchronize_session=False)
        db.delete(other)
        db.commit()

    def _trip(self, db, club, start=10, end=None) -> ClubTrip:
        now = datetime.now(UTC)
        trip = ClubTrip(club_id=club.id, date=now + timedelta(days=start), destination="Prag",
                        end_date=now + timedelta(days=end) if end is not None else None)
        db.add(trip)
        db.commit()
        return trip

    def _listed(self, client, headers, trip):
        return next(t for t in client.get(TRIPS, headers=headers).json() if t["id"] == trip.id)

    def _answers(self, client, headers, trip):
        resp = client.get(f"{TRIPS}/{trip.id}/rsvps", headers=headers)
        assert resp.status_code == 200
        return {r["name"]: r["status"] for r in resp.json()}

    def test_no_answer_is_its_own_state(self, client, db, club, members, auth_headers):
        trip = self._trip(db, club)
        listed = self._listed(client, auth_headers, trip)
        assert (listed["attending_count"], listed["absent_count"], listed["open_count"]) == (0, 0, 3)
        assert listed["my_rsvp"] is None and listed["rsvp_open"] is True
        assert self._answers(client, auth_headers, trip) == {"Anna": None, "Bernd": None, "Clara": None}

    def test_answer_and_change_it(self, client, db, club, members, auth_headers):
        trip = self._trip(db, club)
        for status, counts in (("attending", (1, 0, 2)), ("absent", (0, 1, 2))):
            resp = client.post(f"{TRIPS}/{trip.id}/rsvp", json={"status": status}, headers=auth_headers)
            assert resp.status_code == 200 and resp.json() == {"status": status}
            listed = self._listed(client, auth_headers, trip)
            assert listed["my_rsvp"] == status
            assert (listed["attending_count"], listed["absent_count"], listed["open_count"]) == counts
        assert db.query(TripRsvp).filter(TripRsvp.trip_id == trip.id).count() == 1

    @pytest.mark.parametrize("status", ["", "maybe", None])
    def test_answer_cannot_be_reset_or_invalid(self, client, db, club, members, auth_headers, status):
        trip = self._trip(db, club)
        client.post(f"{TRIPS}/{trip.id}/rsvp", json={"status": "attending"}, headers=auth_headers)
        resp = client.post(f"{TRIPS}/{trip.id}/rsvp", json={"status": status}, headers=auth_headers)
        assert resp.status_code in (400, 422)
        assert client.delete(f"{TRIPS}/{trip.id}/rsvp", headers=auth_headers).status_code == 405
        assert self._answers(client, auth_headers, trip)["Anna"] == "attending"

    def test_answer_needs_roster_entry(self, client, db, club, user, auth_headers):
        trip = self._trip(db, club)
        resp = client.post(f"{TRIPS}/{trip.id}/rsvp", json={"status": "attending"}, headers=auth_headers)
        assert resp.status_code == 400

    def test_roster_entry_of_another_club_does_not_count(self, client, db, club, user, foreign_trip, auth_headers):
        stranger = RegularMember(club_id=foreign_trip.club_id, name="Fremd", is_active=True)
        db.add(stranger)
        db.commit()
        user.regular_member_id = stranger.id
        db.commit()
        trip = self._trip(db, club)
        resp = client.post(f"{TRIPS}/{trip.id}/rsvp", json={"status": "attending"}, headers=auth_headers)
        assert resp.status_code == 400
        user.regular_member_id = None
        db.commit()

    def test_unauthenticated(self, client, db, club):
        trip = self._trip(db, club)
        body = {"status": "attending"}
        assert client.get(f"{TRIPS}/{trip.id}/rsvps").status_code == 401
        assert client.post(f"{TRIPS}/{trip.id}/rsvp", json=body).status_code == 401
        assert client.post(f"{TRIPS}/{trip.id}/rsvp/member/1", json=body).status_code == 401

    def test_unknown_foreign_and_deleted_trip(
            self, client, db, club, members, foreign_trip, admin_headers, auth_headers):
        deleted = self._trip(db, club)
        deleted.is_deleted = True
        db.commit()
        body = {"status": "attending"}
        for tid in (999999, foreign_trip.id, deleted.id):
            assert client.get(f"{TRIPS}/{tid}/rsvps", headers=auth_headers).status_code == 404
            assert client.post(f"{TRIPS}/{tid}/rsvp", json=body, headers=auth_headers).status_code == 404
            assert client.post(f"{TRIPS}/{tid}/rsvp/member/{members[1].id}", json=body,
                               headers=admin_headers).status_code == 404
        assert db.query(TripRsvp).count() == 0

    def test_committee_and_admin_answer_for_others(
            self, client, db, club, members, admin_headers, committee_headers, auth_headers):
        trip = self._trip(db, club)
        assert client.post(f"{TRIPS}/{trip.id}/rsvp/member/{members[1].id}", json={"status": "attending"},
                           headers=admin_headers).status_code == 200
        assert client.post(f"{TRIPS}/{trip.id}/rsvp/member/{members[2].id}", json={"status": "absent"},
                           headers=committee_headers).status_code == 200
        assert self._answers(client, auth_headers, trip) == {"Anna": None, "Bernd": "attending", "Clara": "absent"}

    def test_member_may_not_answer_for_others(self, client, db, club, members, auth_headers):
        trip = self._trip(db, club)
        resp = client.post(f"{TRIPS}/{trip.id}/rsvp/member/{members[1].id}", json={"status": "absent"},
                           headers=auth_headers)
        assert resp.status_code == 403

    def test_answer_for_others_rejects_bad_input(self, client, db, club, members, foreign_trip, admin_headers):
        trip = self._trip(db, club)
        guest = RegularMember(club_id=club.id, name="Gast", is_active=True, is_guest=True)
        stranger = RegularMember(club_id=foreign_trip.club_id, name="Fremd", is_active=True)
        db.add_all([guest, stranger])
        db.commit()
        for mid in (999999, guest.id, stranger.id):
            resp = client.post(f"{TRIPS}/{trip.id}/rsvp/member/{mid}", json={"status": "attending"},
                               headers=admin_headers)
            assert resp.status_code == 404
        resp = client.post(f"{TRIPS}/{trip.id}/rsvp/member/{members[1].id}", json={"status": "maybe"},
                           headers=admin_headers)
        assert resp.status_code == 400

    def test_past_trip_is_locked_but_stays_visible(self, client, db, club, members, admin_headers, auth_headers):
        trip = self._trip(db, club, start=-5, end=-3)
        db.add_all([TripRsvp(trip_id=trip.id, regular_member_id=members[0].id, status="attending"),
                    TripRsvp(trip_id=trip.id, regular_member_id=members[1].id, status="attending")])
        # Left the club since: was on the trip all the same
        members[1].deactivated_at = datetime.now(UTC)
        db.commit()
        body = {"status": "absent"}
        assert client.post(f"{TRIPS}/{trip.id}/rsvp", json=body, headers=auth_headers).status_code == 400
        assert client.post(f"{TRIPS}/{trip.id}/rsvp/member/{members[2].id}", json=body,
                           headers=admin_headers).status_code == 400
        listed = self._listed(client, auth_headers, trip)
        assert listed["rsvp_open"] is False and listed["attending_count"] == 2
        assert self._answers(client, auth_headers, trip) == {"Anna": "attending", "Bernd": "attending", "Clara": None}

    def test_former_member_does_not_count_for_an_upcoming_trip(self, client, db, club, members, auth_headers):
        trip = self._trip(db, club)
        db.add(TripRsvp(trip_id=trip.id, regular_member_id=members[1].id, status="attending"))
        members[1].deactivated_at = datetime.now(UTC)
        db.commit()
        assert self._answers(client, auth_headers, trip) == {"Anna": None, "Clara": None}
        assert self._listed(client, auth_headers, trip)["attending_count"] == 0

    @pytest.mark.parametrize("now, status", [
        (datetime(2030, 8, 12, 23, 59, tzinfo=UTC), 200), (datetime(2030, 8, 13, 0, 0, tzinfo=UTC), 400)])
    def test_open_through_the_last_day(self, client, db, club, members, auth_headers, monkeypatch, now, status):
        monkeypatch.setattr("api.v1.committee.wall_now", lambda: now)
        trip = ClubTrip(club_id=club.id, date=datetime(2030, 8, 10, tzinfo=UTC),
                        end_date=datetime(2030, 8, 12, tzinfo=UTC), destination="Prag")
        db.add(trip)
        db.commit()
        resp = client.post(f"{TRIPS}/{trip.id}/rsvp", json={"status": "attending"}, headers=auth_headers)
        assert resp.status_code == status

    def test_deleting_the_trip_removes_the_answers(self, client, db, club, members, admin_headers):
        trip = self._trip(db, club)
        db.add(TripRsvp(trip_id=trip.id, regular_member_id=members[0].id, status="attending"))
        db.commit()
        assert client.delete(f"{TRIPS}/{trip.id}", headers=admin_headers).status_code == 204
        assert db.query(TripRsvp).filter(TripRsvp.trip_id == trip.id).count() == 0

    def test_merging_members_moves_answers_and_keeps_the_kept_one(self, client, db, club, members, admin_headers):
        first, second = self._trip(db, club), self._trip(db, club)
        keep, discard = members[1], members[2]
        db.add_all([TripRsvp(trip_id=first.id, regular_member_id=keep.id, status="attending"),
                    TripRsvp(trip_id=first.id, regular_member_id=discard.id, status="absent"),
                    TripRsvp(trip_id=second.id, regular_member_id=discard.id, status="absent")])
        db.commit()
        resp = client.post(f"/api/v1/club/regular-members/{discard.id}/merge-into/{keep.id}", headers=admin_headers)
        assert resp.status_code == 200
        rows = {(r.trip_id, r.regular_member_id, r.status) for r in db.query(TripRsvp)}
        assert rows == {(first.id, keep.id, "attending"), (second.id, keep.id, "absent")}


# ---------------------------------------------------------------------------
# POST /api/v1/committee/trips/{tid}/start
# ---------------------------------------------------------------------------

class TestStartTripEvening:
    @pytest.fixture(autouse=True)
    def remove_evenings(self, db, club, cleanup):
        yield
        ids = [i for (i,) in db.query(Evening.id).filter(Evening.club_id == club.id)]
        for model in (PenaltyLog, EveningPlayer):
            db.query(model).filter(model.evening_id.in_(ids)).delete(synchronize_session=False)
        db.query(Evening).filter(Evening.id.in_(ids)).delete(synchronize_session=False)
        db.commit()

    @pytest.fixture()
    def members(self, db, club):
        rows = [RegularMember(club_id=club.id, name=n, is_active=True) for n in ("Anna", "Bernd", "Clara")]
        db.add_all(rows)
        db.commit()
        return rows

    @pytest.fixture()
    def trip(self, db, club):
        now = datetime.now(UTC)
        row = ClubTrip(club_id=club.id, date=now - timedelta(days=1), end_date=now + timedelta(days=2),
                       destination="Prag")
        db.add(row)
        db.commit()
        return row

    def _start(self, client, headers, trip, *members):
        return client.post(f"{TRIPS}/{trip.id}/start", json={"member_ids": [m.id for m in members]}, headers=headers)

    def test_starts_a_linked_evening_with_the_chosen_members(self, client, db, trip, members, auth_headers):
        assert client.get(TRIPS, headers=auth_headers).json()[0]["evening"] is None
        resp = self._start(client, auth_headers, trip, members[0], members[1])
        assert resp.status_code == 200
        ev = client.get(f"/api/v1/evening/{resp.json()['id']}", headers=auth_headers).json()
        assert ev["trip_id"] == trip.id and ev["venue"] == "Prag"
        assert sorted(p["name"] for p in ev["players"]) == ["Anna", "Bernd"]
        assert client.get(TRIPS, headers=auth_headers).json()[0]["evening"] == {"id": ev["id"], "is_closed": False}

    def test_closing_books_no_absence_penalty(self, client, db, trip, members, auth_headers):
        eid = self._start(client, auth_headers, trip, members[0]).json()["id"]
        player = db.query(EveningPlayer).filter(EveningPlayer.evening_id == eid).one()
        db.add(PenaltyLog(evening_id=eid, player_id=player.id, player_name="Anna", penalty_type_name="Zu spät",
                          icon="⏰", amount=5, mode=PenaltyMode.euro, client_timestamp=1))
        db.commit()
        resp = client.post(f"/api/v1/evening/{eid}/absence-penalties", headers=auth_headers)
        assert resp.json()["absent_count"] == 0
        resp = client.patch(f"/api/v1/evening/{eid}", json={"is_closed": True}, headers=auth_headers)
        assert resp.status_code == 200
        assert [p["penalty_type_name"] for p in resp.json()["penalty_log"]] == ["Zu spät"]

    def test_only_one_evening_per_trip(self, client, db, trip, members, auth_headers):
        eid = self._start(client, auth_headers, trip, members[0]).json()["id"]
        client.patch(f"/api/v1/evening/{eid}", json={"is_closed": True}, headers=auth_headers)
        assert self._start(client, auth_headers, trip, members[0]).status_code == 400

    def test_rejected_while_another_evening_is_open(self, client, db, club, trip, members, auth_headers):
        db.add(Evening(club_id=club.id, date=datetime.now(UTC)))
        db.commit()
        resp = self._start(client, auth_headers, trip, members[0])
        assert resp.status_code == 400 and resp.json()["detail"] == "Another evening is already active"

    def test_not_before_the_day_of_departure(self, client, db, trip, members, auth_headers):
        trip.date = datetime.now(UTC) + timedelta(days=2)
        db.commit()
        assert self._start(client, auth_headers, trip, members[0]).status_code == 400

    def test_late_offline_start_is_accepted(self, client, db, trip, members, auth_headers):
        trip.date, trip.end_date = datetime.now(UTC) - timedelta(days=4), datetime.now(UTC) - timedelta(days=2)
        db.commit()
        assert self._start(client, auth_headers, trip, members[0]).status_code == 200

    def test_unauthenticated_and_unknown_trip(self, client, db, trip, auth_headers):
        assert client.post(f"{TRIPS}/{trip.id}/start", json={}).status_code == 401
        assert client.post(f"{TRIPS}/999999/start", json={}, headers=auth_headers).status_code == 404

    def test_trip_of_another_club(self, client, db, trip, auth_headers):
        from models.club import Club
        other = Club(name="Other", slug="other-trip-start")
        db.add(other)
        db.commit()
        own_club = trip.club_id
        trip.club_id = other.id
        db.commit()
        assert self._start(client, auth_headers, trip).status_code == 404
        trip.club_id = own_club
        db.commit()
        db.delete(other)
        db.commit()

    def test_starting_marks_the_chosen_as_passengers(self, client, db, trip, members, auth_headers):
        self._start(client, auth_headers, trip, members[0], members[1])
        rows = client.get(f"{TRIPS}/{trip.id}/rsvps", headers=auth_headers).json()
        assert {r["name"]: r["status"] for r in rows} == {"Anna": "attending", "Bernd": "attending", "Clara": None}

    # ── linking an evening that already exists ──

    @pytest.fixture()
    def past(self, db, club, trip, members):
        """A trip that is over, and the evening somebody started for it by hand."""
        trip.date, trip.end_date = datetime.now(UTC) - timedelta(days=30), datetime.now(UTC) - timedelta(days=28)
        guest = RegularMember(club_id=club.id, name="Gast", is_active=True, is_guest=True)
        ev = Evening(club_id=club.id, date=trip.date, is_closed=True)
        db.add_all([guest, ev])
        db.flush()
        db.add_all([EveningPlayer(evening_id=ev.id, regular_member_id=m.id, name=m.name) for m in (members[0], guest)])
        db.add(TripRsvp(trip_id=trip.id, regular_member_id=members[0].id, status="absent"))
        db.add_all([PenaltyLog(evening_id=ev.id, regular_member_id=m.id, player_name=m.name, amount=4,
                               penalty_type_name=kind, icon="🏠", mode=PenaltyMode.euro, client_timestamp=1)
                    for m, kind in ((members[1], "Abwesenheit"), (members[0], "Zu spät"))])
        db.commit()
        return ev

    def _link(self, client, headers, trip, evening_id):
        return client.put(f"{TRIPS}/{trip.id}/evening", json={"evening_id": evening_id}, headers=headers)

    def test_linking_brings_passengers_and_drops_absence_penalties(
            self, client, db, trip, past, admin_headers, auth_headers):
        resp = self._link(client, admin_headers, trip, past.id)
        assert resp.status_code == 200 and resp.json()["absence_penalties_removed"] == 1
        listed = client.get(TRIPS, headers=auth_headers).json()[0]
        assert listed["evening"] == {"id": past.id, "is_closed": True} and listed["attending_count"] == 1
        rows = client.get(f"{TRIPS}/{trip.id}/rsvps", headers=auth_headers).json()
        assert {r["name"]: r["status"] for r in rows} == {"Anna": "attending", "Bernd": None, "Clara": None}
        ev = client.get(f"/api/v1/evening/{past.id}", headers=auth_headers).json()
        assert [p["penalty_type_name"] for p in ev["penalty_log"]] == ["Zu spät"]

    def test_link_can_be_moved_and_removed(self, client, db, club, trip, past, admin_headers, auth_headers):
        other = Evening(club_id=club.id, date=trip.date, is_closed=True)
        db.add(other)
        db.commit()
        for eid in (past.id, other.id):
            assert self._link(client, admin_headers, trip, eid).status_code == 200
            assert client.get(TRIPS, headers=auth_headers).json()[0]["evening"]["id"] == eid
        assert self._link(client, admin_headers, trip, None).status_code == 200
        assert client.get(TRIPS, headers=auth_headers).json()[0]["evening"] is None
        assert db.query(Evening).filter(Evening.trip_id.isnot(None)).count() == 0

    def test_link_permissions_and_errors(self, client, db, club, trip, past, admin_headers, auth_headers):
        assert client.put(f"{TRIPS}/{trip.id}/evening", json={"evening_id": past.id}).status_code == 401
        assert self._link(client, auth_headers, trip, past.id).status_code == 403
        assert self._link(client, admin_headers, trip, 999999).status_code == 404
        assert client.put(f"{TRIPS}/999999/evening", json={"evening_id": past.id},
                          headers=admin_headers).status_code == 404
        second = ClubTrip(club_id=club.id, date=trip.date, destination="Wien")
        db.add(second)
        db.commit()
        self._link(client, admin_headers, trip, past.id)
        assert self._link(client, admin_headers, second, past.id).status_code == 400

    def test_no_absence_penalties_are_touched_in_an_approved_period(self, client, db, club, trip, past, admin_headers):
        from models.audit import TreasuryAudit, TreasuryAuditSignature
        day = past.date.date()
        audit = TreasuryAudit(club_id=club.id, period_start=day, period_end=day, snapshot={})
        db.add(audit)
        db.flush()
        signature = TreasuryAuditSignature(audit_id=audit.id, signer_name="P", approved=True)
        db.add(signature)
        db.commit()
        assert self._link(client, admin_headers, trip, past.id).status_code == 400
        db.refresh(past)
        assert past.trip_id is None
        db.delete(signature)
        db.delete(audit)
        db.commit()
