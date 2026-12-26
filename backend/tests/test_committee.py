"""Tests for committee endpoints — announcements, trips, and polls."""
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from core.security import create_access_token, get_password_hash
from models.user import User, UserRole
from models.evening import RegularMember
from models.comment import Comment, ItemReaction
from models.committee import ClubAnnouncement, ClubTrip, ClubPoll, PollOption, PollVote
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
