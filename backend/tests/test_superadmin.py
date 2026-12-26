"""Tests for superadmin club management endpoints."""
from datetime import UTC, datetime

import pytest
from core.security import create_access_token, get_password_hash
from models.club import Club, ClubSettings
from models.committee import ClubTrip, TripRsvp
from models.evening import RegularMember
from models.user import User, UserRole


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def superadmin_user(db, club):
    u = User(
        email="superadmin@test.de",
        name="Super Admin",
        hashed_password=get_password_hash("superpass"),
        role=UserRole.superadmin,
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u


@pytest.fixture()
def superadmin_headers(superadmin_user):
    token = create_access_token({"sub": str(superadmin_user.id)})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def member_user(db, club):
    u = User(
        email="sadmin_member@test.de",
        name="Regular Member",
        hashed_password=get_password_hash("testpass"),
        role=UserRole.member,
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u


@pytest.fixture()
def member_headers(member_user):
    token = create_access_token({"sub": str(member_user.id)})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def second_club(db):
    c = Club(name="Second Club", slug="second-club")
    db.add(c)
    db.commit()
    db.refresh(c)
    db.add(ClubSettings(club_id=c.id))
    db.commit()
    yield c
    db.query(ClubSettings).filter(ClubSettings.club_id == c.id).delete(synchronize_session=False)
    db.query(Club).filter(Club.id == c.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture(autouse=True)
def cleanup(db, club):
    yield
    db.query(User).filter(User.email.in_([
        "superadmin@test.de", "sadmin_member@test.de",
    ])).delete(synchronize_session=False)
    db.commit()


# ---------------------------------------------------------------------------
# GET /superadmin/clubs
# ---------------------------------------------------------------------------

class TestListClubs:
    def test_lists_clubs(self, client, superadmin_headers, club):
        resp = client.get("/api/v1/superadmin/clubs", headers=superadmin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        assert any(c["id"] == club.id for c in data)

    def test_requires_superadmin(self, client, member_headers):
        resp = client.get("/api/v1/superadmin/clubs", headers=member_headers)
        assert resp.status_code == 403

    def test_requires_auth(self, client):
        resp = client.get("/api/v1/superadmin/clubs")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# POST /superadmin/clubs
# ---------------------------------------------------------------------------

class TestCreateClub:
    def test_creates_club(self, client, superadmin_headers, db):
        resp = client.post("/api/v1/superadmin/clubs", json={"name": "New Test Club"},
                           headers=superadmin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["name"] == "New Test Club"
        assert data["slug"]
        assert data["member_count"] == 0
        # cleanup
        new_id = data["id"]
        db.query(ClubSettings).filter(ClubSettings.club_id == new_id).delete(synchronize_session=False)
        db.query(Club).filter(Club.id == new_id).delete(synchronize_session=False)
        db.commit()

    def test_auto_generates_unique_slug(self, client, superadmin_headers, db):
        resp1 = client.post("/api/v1/superadmin/clubs", json={"name": "Slug Clash Club"}, headers=superadmin_headers)
        resp2 = client.post("/api/v1/superadmin/clubs", json={"name": "Slug Clash Club"}, headers=superadmin_headers)
        assert resp1.status_code == resp2.status_code == 200
        assert resp1.json()["slug"] != resp2.json()["slug"]
        for d in [resp1.json(), resp2.json()]:
            db.query(ClubSettings).filter(ClubSettings.club_id == d["id"]).delete(synchronize_session=False)
            db.query(Club).filter(Club.id == d["id"]).delete(synchronize_session=False)
        db.commit()

    def test_requires_superadmin(self, client, member_headers):
        resp = client.post("/api/v1/superadmin/clubs", json={"name": "X"}, headers=member_headers)
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# PATCH /superadmin/clubs/{club_id}
# ---------------------------------------------------------------------------

class TestUpdateClub:
    def test_rename_name(self, client, superadmin_headers, second_club):
        resp = client.patch(f"/api/v1/superadmin/clubs/{second_club.id}",
                            json={"name": "Renamed Club"},
                            headers=superadmin_headers)
        assert resp.status_code == 200
        assert resp.json()["name"] == "Renamed Club"

    def test_rename_slug(self, client, superadmin_headers, second_club):
        resp = client.patch(f"/api/v1/superadmin/clubs/{second_club.id}",
                            json={"slug": "new-unique-slug"},
                            headers=superadmin_headers)
        assert resp.status_code == 200
        assert resp.json()["slug"] == "new-unique-slug"

    def test_slug_conflict_returns_409(self, client, superadmin_headers, club, second_club):
        resp = client.patch(f"/api/v1/superadmin/clubs/{second_club.id}",
                            json={"slug": club.slug},
                            headers=superadmin_headers)
        assert resp.status_code == 409

    def test_invalid_slug_format_returns_400(self, client, superadmin_headers, second_club):
        resp = client.patch(f"/api/v1/superadmin/clubs/{second_club.id}",
                            json={"slug": "INVALID SLUG!"},
                            headers=superadmin_headers)
        assert resp.status_code == 400

    def test_not_found_returns_404(self, client, superadmin_headers):
        resp = client.patch("/api/v1/superadmin/clubs/999999", json={"name": "X"},
                            headers=superadmin_headers)
        assert resp.status_code == 404

    def test_requires_superadmin(self, client, member_headers, second_club):
        resp = client.patch(f"/api/v1/superadmin/clubs/{second_club.id}",
                            json={"name": "X"}, headers=member_headers)
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# DELETE /superadmin/clubs/{club_id}
# ---------------------------------------------------------------------------

class TestDeleteClub:
    def test_deletes_club(self, client, superadmin_headers, db, superadmin_user):
        # Create a fresh club to delete (not the active one)
        c = Club(name="To Delete", slug="to-delete-club")
        db.add(c)
        db.flush()
        db.add(ClubSettings(club_id=c.id))
        db.commit()
        club_id = c.id

        resp = client.delete(f"/api/v1/superadmin/clubs/{club_id}", headers=superadmin_headers)
        assert resp.status_code == 204
        assert db.query(Club).filter(Club.id == club_id).first() is None

    def test_deletes_trips_with_their_answers(self, client, superadmin_headers, db):
        c = Club(name="Travelling", slug="travelling-club")
        db.add(c)
        db.flush()
        member = RegularMember(club_id=c.id, name="Anna", is_active=True)
        trip = ClubTrip(club_id=c.id, date=datetime(2030, 5, 1, tzinfo=UTC), destination="Prag")
        db.add_all([member, trip])
        db.flush()
        db.add(TripRsvp(trip_id=trip.id, regular_member_id=member.id, status="attending"))
        db.commit()
        trip_id = trip.id

        assert client.delete(f"/api/v1/superadmin/clubs/{c.id}", headers=superadmin_headers).status_code == 204
        assert db.query(TripRsvp).filter(TripRsvp.trip_id == trip_id).count() == 0

    def test_cannot_delete_active_club(self, client, superadmin_headers, club):
        resp = client.delete(f"/api/v1/superadmin/clubs/{club.id}", headers=superadmin_headers)
        assert resp.status_code == 400
        assert "active" in resp.json()["detail"].lower()

    def test_not_found_returns_404(self, client, superadmin_headers):
        resp = client.delete("/api/v1/superadmin/clubs/999999", headers=superadmin_headers)
        assert resp.status_code == 404

    def test_requires_superadmin(self, client, member_headers, second_club):
        resp = client.delete(f"/api/v1/superadmin/clubs/{second_club.id}", headers=member_headers)
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# POST /superadmin/switch-club/{club_id}
# ---------------------------------------------------------------------------

class TestSwitchClub:
    def test_switch_club(self, client, superadmin_headers, second_club, superadmin_user, db):
        resp = client.post(f"/api/v1/superadmin/switch-club/{second_club.id}",
                           headers=superadmin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert "access_token" in data
        assert data["user"]["club_id"] == second_club.id
        # restore original club
        superadmin_user.club_id = db.query(Club).filter(Club.slug == "test-club").first().id
        db.commit()

    def test_switch_not_found(self, client, superadmin_headers):
        resp = client.post("/api/v1/superadmin/switch-club/999999", headers=superadmin_headers)
        assert resp.status_code == 404

    def test_requires_superadmin(self, client, member_headers, second_club):
        resp = client.post(f"/api/v1/superadmin/switch-club/{second_club.id}",
                           headers=member_headers)
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# GET /superadmin/users & PATCH /superadmin/users/{id}/role
# ---------------------------------------------------------------------------

class TestUserRoleManagement:
    def test_list_users(self, client, superadmin_headers, member_user, superadmin_user):
        resp = client.get("/api/v1/superadmin/users", headers=superadmin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        user_ids = [u["id"] for u in data]
        assert member_user.id in user_ids
        assert superadmin_user.id in user_ids

    def test_update_user_role_to_it_admin_and_superadmin(
        self, client, superadmin_headers, member_user, db
    ):
        # Promote regular member to it_admin
        resp = client.patch(
            f"/api/v1/superadmin/users/{member_user.id}/role",
            json={"role": "it_admin"},
            headers=superadmin_headers,
        )
        assert resp.status_code == 200
        assert resp.json()["role"] == "it_admin"
        db.refresh(member_user)
        assert member_user.role == UserRole.it_admin

        # Promote it_admin to superadmin
        resp2 = client.patch(
            f"/api/v1/superadmin/users/{member_user.id}/role",
            json={"role": "superadmin"},
            headers=superadmin_headers,
        )
        assert resp2.status_code == 200
        assert resp2.json()["role"] == "superadmin"
        db.refresh(member_user)
        assert member_user.role == UserRole.superadmin

    def test_cannot_demote_only_superadmin(self, client, superadmin_headers, superadmin_user, db):
        # Ensure only 1 superadmin exists
        for u in db.query(User).filter(User.id != superadmin_user.id).all():
            if u.is_superadmin:
                u.roles = ["member"]
        db.commit()
        resp = client.patch(
            f"/api/v1/superadmin/users/{superadmin_user.id}/role",
            json={"role": "member"},
            headers=superadmin_headers,
        )
        assert resp.status_code == 400
        assert "only active operator" in resp.json()["detail"]

    def test_invalid_role(self, client, superadmin_headers, member_user):
        resp = client.patch(
            f"/api/v1/superadmin/users/{member_user.id}/role",
            json={"role": "invalid_role"},
            headers=superadmin_headers,
        )
        assert resp.status_code == 400

    def test_non_superadmin_forbidden(self, client, member_headers, member_user):
        resp = client.get("/api/v1/superadmin/users", headers=member_headers)
        assert resp.status_code == 403
        resp2 = client.patch(
            f"/api/v1/superadmin/users/{member_user.id}/role",
            json={"role": "superadmin"},
            headers=member_headers,
        )
        assert resp2.status_code == 403

    def test_assign_multiple_roles(self, client, superadmin_headers, member_user, db):
        resp = client.patch(
            f"/api/v1/superadmin/users/{member_user.id}/roles",
            json={"roles": ["admin", "it_admin", "treasurer"]},
            headers=superadmin_headers,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert set(data["roles"]) == {"admin", "it_admin", "treasurer"}
        db.refresh(member_user)
        assert member_user.has_role(UserRole.admin)
        assert member_user.has_role(UserRole.it_admin)
        assert member_user.has_role(UserRole.treasurer)
        assert member_user.is_admin
        assert member_user.is_it_admin
        assert member_user.is_treasurer
        assert not member_user.is_superadmin

    def test_cannot_demote_only_superadmin_via_roles(self, client, superadmin_headers, superadmin_user, db):
        for u in db.query(User).filter(User.id != superadmin_user.id).all():
            u.roles = ["member"]
        superadmin_user.roles = ["superadmin"]
        db.commit()

        resp = client.patch(
            f"/api/v1/superadmin/users/{superadmin_user.id}/roles",
            json={"roles": ["admin", "it_admin"]},
            headers=superadmin_headers,
        )
        assert resp.status_code == 400
        assert "only active operator" in resp.json()["detail"]

    def test_inactive_users_excluded_and_roles_revoked(
        self, client, superadmin_headers, member_user, club, db
    ):
        # Ensure the club has another active admin so member_user can be deactivated
        club_admin = User(
            email="club_admin_s@test.de",
            name="Club Admin",
            hashed_password="x",
            roles=["admin"],
            club_id=club.id,
            is_active=True,
        )
        db.add(club_admin)
        # Give member_user multiple roles first
        member_user.roles = ["admin", "treasurer", "committee"]
        db.commit()

        # Deactivate via club endpoint -> should revoke roles to ["member"]
        deact_resp = client.delete(
            f"/api/v1/club/members/{member_user.id}",
            headers=superadmin_headers,
        )
        assert deact_resp.status_code == 200
        db.refresh(member_user)
        assert member_user.is_active is False
        assert member_user.roles == ["member"]

        # Should not appear in superadmin users list
        list_resp = client.get("/api/v1/superadmin/users", headers=superadmin_headers)
        assert list_resp.status_code == 200
        ids = [u["id"] for u in list_resp.json()]
        assert member_user.id not in ids

        # Cannot assign roles to an inactive user
        assign_resp = client.patch(
            f"/api/v1/superadmin/users/{member_user.id}/roles",
            json={"roles": ["admin"]},
            headers=superadmin_headers,
        )
        assert assign_resp.status_code == 400





# ---------------------------------------------------------------------------
# GET /superadmin/guests
# ---------------------------------------------------------------------------

class TestListGuests:
    @pytest.fixture(autouse=True)
    def cleanup_guests(self, db, club):
        yield
        from models.evening import RegularMember
        db.rollback()
        db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
        db.commit()

    def test_lists_guests_with_club_and_lists_address(self, client, db, club, superadmin_headers):
        from models.evening import RegularMember
        db.add_all([
            RegularMember(club_id=club.id, name="Anna Gast", is_guest=True, is_active=True, email="anna@example.com"),
            RegularMember(club_id=club.id, name="Ben Platz", is_guest=True, is_active=True),
            RegularMember(club_id=club.id, name="Kein Gast", is_guest=False, is_active=True),
            RegularMember(club_id=club.id, name="Inaktiv", is_guest=True, is_active=False),
        ])
        db.commit()
        rows = client.get("/api/v1/superadmin/guests", headers=superadmin_headers).json()
        by_name = {r["name"]: r for r in rows if r["club_id"] == club.id}
        assert set(by_name) == {"Anna Gast", "Ben Platz"}
        assert by_name["Anna Gast"]["email"] == "anna@example.com"
        assert by_name["Anna Gast"]["club_name"] == club.name
        assert by_name["Ben Platz"]["email"] is None

    def test_requires_superadmin(self, client, member_headers):
        assert client.get("/api/v1/superadmin/guests", headers=member_headers).status_code == 403

    def test_unauthenticated_is_401(self, client):
        assert client.get("/api/v1/superadmin/guests").status_code == 401
