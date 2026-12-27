"""
Extended tests for app/api/v1/club.py — covers routes not tested in test_club.py.
"""

from datetime import datetime, UTC
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from core.security import create_access_token, get_password_hash
from models.bowling import BowlingScore
from models.club import Club, ClubSettings, ClubPin, ClubPinHolder
from models.evening import RegularMember, EveningPlayer, Evening, ClubTeam
from models.game import GameTemplate
from models.payment import MemberPayment, ClubExpense, PaymentRequest, PaymentRequestStatus
from models.penalty import PenaltyType, PenaltyLog
from models.schedule import ScheduledEvening, ScheduledEveningGuest, MemberRsvp, RsvpStatus
from models.user import User, UserRole, InviteToken


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    yield
    db.query(ClubPinHolder).delete()
    db.query(ClubPin).filter(ClubPin.club_id == club.id).delete(synchronize_session=False)
    db.query(PaymentRequest).filter(PaymentRequest.club_id == club.id).delete(synchronize_session=False)
    db.query(MemberPayment).filter(MemberPayment.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubExpense).filter(ClubExpense.club_id == club.id).delete(synchronize_session=False)
    db.query(BowlingScore).filter(BowlingScore.club_id == club.id).delete(synchronize_session=False)
    se_ids = [r[0] for r in db.query(ScheduledEvening.id).filter(ScheduledEvening.club_id == club.id).all()]
    if se_ids:
        db.query(ScheduledEveningGuest).filter(ScheduledEveningGuest.scheduled_evening_id.in_(se_ids)).delete(synchronize_session=False)
        db.query(MemberRsvp).filter(MemberRsvp.scheduled_evening_id.in_(se_ids)).delete(synchronize_session=False)
    db.query(ScheduledEvening).filter(ScheduledEvening.club_id == club.id).delete(synchronize_session=False)
    member_ids = [r[0] for r in db.query(RegularMember.id).filter(RegularMember.club_id == club.id).all()]
    if member_ids:
        db.query(PenaltyLog).filter(PenaltyLog.regular_member_id.in_(member_ids)).delete(synchronize_session=False)
    evening_ids = [r[0] for r in db.query(Evening.id).filter(Evening.club_id == club.id).all()]
    if evening_ids:
        db.query(PenaltyLog).filter(PenaltyLog.evening_id.in_(evening_ids)).delete(synchronize_session=False)
        db.query(EveningPlayer).filter(EveningPlayer.evening_id.in_(evening_ids)).delete(synchronize_session=False)
    db.query(Evening).filter(Evening.club_id == club.id).delete(synchronize_session=False)
    db.query(GameTemplate).filter(GameTemplate.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubTeam).filter(ClubTeam.club_id == club.id).delete(synchronize_session=False)
    db.query(PenaltyType).filter(PenaltyType.club_id == club.id).delete(synchronize_session=False)
    db.query(InviteToken).filter(InviteToken.club_id == club.id).delete(synchronize_session=False)
    # user cleanups for users created in this module (admin_user + member users linked to roster)
    db.query(User).filter(User.club_id == club.id).update({User.regular_member_id: None}, synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.query(User).filter(User.club_id == club.id, User.email.like("%ext%")).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    db.commit()
    db.expire_all()


@pytest.fixture()
def admin_user(db: Session, club: Club) -> User:
    u = User(
        email="admin_ext@test.de",
        name="Admin Ext",
        hashed_password=get_password_hash("x"),
        role=UserRole.admin,
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


@pytest.fixture()
def admin_headers(admin_user: User) -> dict:
    token = create_access_token({"sub": str(admin_user.id)})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def it_admin_user(db: Session, club: Club) -> User:
    u = User(
        email="it_admin_ext@test.de",
        name="IT Admin Ext",
        hashed_password=get_password_hash("x"),
        roles=[UserRole.it_admin.value, UserRole.member.value],
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


@pytest.fixture()
def it_admin_headers(it_admin_user: User) -> dict:
    token = create_access_token({"sub": str(it_admin_user.id)})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def club_settings(db: Session, club: Club) -> ClubSettings:
    s = ClubSettings(club_id=club.id, extra={"ical_token": "existing-token"})
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


@pytest.fixture()
def regular_member(db: Session, club: Club) -> RegularMember:
    m = RegularMember(club_id=club.id, name="Roster Member", is_active=True)
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


# ---------------------------------------------------------------------------
# POST /club/settings/regenerate-ical-token
# ---------------------------------------------------------------------------

class TestRegenerateIcalToken:
    def test_it_admin_regenerates_token(self, client: TestClient, it_admin_headers: dict, club_settings: ClubSettings):
        resp = client.post("/api/v1/club/settings/regenerate-ical-token", headers=it_admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert "ical_token" in data
        assert data["ical_token"] != "existing-token"

    def test_plain_admin_cannot_regenerate(self, client: TestClient, admin_headers: dict, club_settings: ClubSettings):
        resp = client.post("/api/v1/club/settings/regenerate-ical-token", headers=admin_headers)
        assert resp.status_code == 403

    def test_member_cannot_regenerate(self, client: TestClient, auth_headers: dict, club_settings: ClubSettings):
        resp = client.post("/api/v1/club/settings/regenerate-ical-token", headers=auth_headers)
        assert resp.status_code == 403

    def test_unauthenticated_fails(self, client: TestClient):
        resp = client.post("/api/v1/club/settings/regenerate-ical-token")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# GET /club/members
# ---------------------------------------------------------------------------

class TestGetMembers:
    def test_lists_active_members(self, client: TestClient, auth_headers: dict, admin_user: User, user: User):
        resp = client.get("/api/v1/club/members", headers=auth_headers)
        assert resp.status_code == 200
        ids = [m["id"] for m in resp.json()]
        assert user.id in ids

    def test_returns_username_field(self, client: TestClient, db: Session, auth_headers: dict, user: User):
        user.username = "clubmember"
        db.commit()
        resp = client.get("/api/v1/club/members", headers=auth_headers)
        assert resp.status_code == 200
        member = next(m for m in resp.json() if m["id"] == user.id)
        assert "username" in member
        assert member["username"] == "clubmember"

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/members")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# PATCH /club/members/{id}/role and /roles
# ---------------------------------------------------------------------------

class TestUpdateMemberRole:
    def test_admin_updates_role(self, client: TestClient, db: Session, admin_headers: dict, user: User):
        resp = client.patch(f"/api/v1/club/members/{user.id}/role",
                            headers=admin_headers, params={"role": "admin"})
        assert resp.status_code == 200
        db.refresh(user)
        assert "admin" in user.all_roles

    def test_admin_demoting_admin_removes_from_roles(self, client: TestClient, db: Session, admin_headers: dict, user: User):
        user.roles = ["admin"]
        db.commit()
        resp = client.patch(f"/api/v1/club/members/{user.id}/role",
                            headers=admin_headers, params={"role": "member"})
        assert resp.status_code == 200
        db.refresh(user)
        assert "admin" not in user.all_roles
        assert user.role == UserRole.member

    def test_admin_cannot_escalate_to_superadmin(self, client: TestClient, admin_headers: dict, user: User):
        resp = client.patch(f"/api/v1/club/members/{user.id}/role",
                            headers=admin_headers, params={"role": "superadmin"})
        assert resp.status_code == 403
        resp2 = client.patch(f"/api/v1/club/members/{user.id}/roles",
                             headers=admin_headers, json={"roles": ["superadmin", "member"]})
        assert resp2.status_code == 403

    def test_admin_cannot_assign_or_strip_it_admin(self, client: TestClient, db: Session, admin_headers: dict, user: User):
        resp = client.patch(f"/api/v1/club/members/{user.id}/role",
                            headers=admin_headers, params={"role": "it_admin"})
        assert resp.status_code == 403
        resp2 = client.patch(f"/api/v1/club/members/{user.id}/roles",
                             headers=admin_headers, json={"roles": ["it_admin", "admin"]})
        assert resp2.status_code == 403

        # Existing it_admin role is preserved when updating club roles, and cannot be removed by club admin
        user.roles = ["it_admin"]
        db.commit()
        resp3 = client.patch(f"/api/v1/club/members/{user.id}/roles",
                             headers=admin_headers, json={"roles": ["treasurer"]})
        assert resp3.status_code == 403
        resp4 = client.patch(f"/api/v1/club/members/{user.id}/roles",
                             headers=admin_headers, json={"roles": ["it_admin", "treasurer"]})
        assert resp4.status_code == 200
        assert set(resp4.json()["roles"]) == {"it_admin", "treasurer"}

    def test_admin_updates_multiple_club_roles(self, client: TestClient, db: Session, admin_headers: dict, user: User):
        resp = client.patch(f"/api/v1/club/members/{user.id}/roles",
                            headers=admin_headers, json={"roles": ["treasurer", "auditor", "member"]})
        assert resp.status_code == 200
        data = resp.json()
        assert set(data["roles"]) == {"treasurer", "auditor"}
        assert data["role"] == "treasurer"

    def test_404_if_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/members/999999/role",
                            headers=admin_headers, params={"role": "admin"})
        assert resp.status_code == 404

    def test_400_for_invalid_role(self, client: TestClient, admin_headers: dict, user: User):
        resp = client.patch(f"/api/v1/club/members/{user.id}/role",
                            headers=admin_headers, params={"role": "king"})
        assert resp.status_code == 400

    def test_member_cannot_update(self, client: TestClient, auth_headers: dict, user: User):
        resp = client.patch(f"/api/v1/club/members/{user.id}/role",
                            headers=auth_headers, params={"role": "admin"})
        assert resp.status_code == 403

    def test_cannot_demote_or_deactivate_last_active_admin(
        self, client: TestClient, db: Session, admin_headers: dict, admin_user: User, club: Club
    ):
        from models.evening import RegularMember

        # admin_user is the only active admin in the club
        resp = client.patch(f"/api/v1/club/members/{admin_user.id}/role",
                            headers=admin_headers, params={"role": "member"})
        assert resp.status_code == 400

        resp2 = client.patch(f"/api/v1/club/members/{admin_user.id}/roles",
                             headers=admin_headers, json={"roles": ["treasurer"]})
        assert resp2.status_code == 400

        # Also cannot self-delete account when last admin
        resp3 = client.delete("/api/v1/auth/me", headers=admin_headers)
        assert resp3.status_code == 400

        # Link regular member to admin_user — deactivating/removing roster entry is also blocked
        rm = RegularMember(club_id=club.id, name="Only Admin Roster", user_id=admin_user.id)
        db.add(rm)
        db.commit()
        db.refresh(rm)
        admin_user.regular_member_id = rm.id
        db.commit()

        resp4 = client.patch(f"/api/v1/club/regular-members/{rm.id}/deactivate", headers=admin_headers)
        assert resp4.status_code == 400
        resp5 = client.delete(f"/api/v1/club/regular-members/{rm.id}", headers=admin_headers)
        assert resp5.status_code == 400

        # Once a second active admin exists, the first admin CAN be demoted
        second_admin = User(
            email="second_admin_ext@test.de",
            name="Second Admin",
            hashed_password="x",
            roles=["admin"],
            club_id=club.id,
            is_active=True,
        )
        db.add(second_admin)
        db.commit()

        resp6 = client.patch(f"/api/v1/club/members/{admin_user.id}/roles",
                             headers=admin_headers, json={"roles": ["treasurer"]})
        assert resp6.status_code == 200
        assert set(resp6.json()["roles"]) == {"treasurer"}



# ---------------------------------------------------------------------------
# DELETE /club/members/{id}
# ---------------------------------------------------------------------------

class TestDeactivateMember:
    def test_admin_deactivates_member(self, client: TestClient, admin_headers: dict, user: User):
        resp = client.delete(f"/api/v1/club/members/{user.id}", headers=admin_headers)
        assert resp.status_code == 200

    def test_cannot_deactivate_self(self, client: TestClient, admin_headers: dict, admin_user: User):
        resp = client.delete(f"/api/v1/club/members/{admin_user.id}", headers=admin_headers)
        assert resp.status_code == 400

    def test_cannot_deactivate_superadmin(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        sa = User(
            email="sa_ext@test.de",
            name="Superadmin Ext",
            hashed_password=get_password_hash("x"),
            role=UserRole.superadmin,
            club_id=club.id,
            is_active=True,
        )
        db.add(sa)
        db.commit()
        db.refresh(sa)
        resp = client.delete(f"/api/v1/club/members/{sa.id}", headers=admin_headers)
        assert resp.status_code == 403
        db.delete(sa)
        db.commit()

    def test_404_if_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/members/999999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# PATCH /club/members/{id}/reactivate
# ---------------------------------------------------------------------------

class TestReactivateMember:
    def test_admin_reactivates(self, client: TestClient, admin_headers: dict, user: User, db: Session):
        user.is_active = False
        db.commit()
        resp = client.patch(f"/api/v1/club/members/{user.id}/reactivate", headers=admin_headers)
        assert resp.status_code == 200

    def test_404_if_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/members/999999/reactivate", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# PATCH /club/members/{id}/link
# ---------------------------------------------------------------------------

class TestLinkUserToRoster:
    def test_admin_links_user_to_roster(self, client: TestClient, admin_headers: dict, user: User, regular_member: RegularMember):
        resp = client.patch(
            f"/api/v1/club/members/{user.id}/link",
            headers=admin_headers,
            json={"regular_member_id": regular_member.id},
        )
        assert resp.status_code == 200

    def test_link_to_nonexistent_roster_404(self, client: TestClient, admin_headers: dict, user: User):
        resp = client.patch(
            f"/api/v1/club/members/{user.id}/link",
            headers=admin_headers,
            json={"regular_member_id": 999999},
        )
        assert resp.status_code == 404

    def test_404_if_user_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.patch(
            "/api/v1/club/members/999999/link",
            headers=admin_headers,
            json={"regular_member_id": None},
        )
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# GET /club/regular-members
# ---------------------------------------------------------------------------

class TestListRegularMembers:
    def test_lists_members(self, client: TestClient, auth_headers: dict, regular_member: RegularMember):
        resp = client.get("/api/v1/club/regular-members", headers=auth_headers)
        assert resp.status_code == 200
        ids = [m["id"] for m in resp.json()]
        assert regular_member.id in ids

    def test_evening_count_returned(self, client: TestClient, auth_headers: dict, db: Session,
                                    club: Club, regular_member: RegularMember):
        # Create 2 evenings for this club, and 1 player in each evening for regular_member
        ev1 = Evening(club_id=club.id, date=datetime.now(UTC))
        ev2 = Evening(club_id=club.id, date=datetime.now(UTC))
        db.add_all([ev1, ev2])
        db.flush()
        p1 = EveningPlayer(evening_id=ev1.id, regular_member_id=regular_member.id, name=regular_member.name)
        p2 = EveningPlayer(evening_id=ev2.id, regular_member_id=regular_member.id, name=regular_member.name)
        db.add_all([p1, p2])

        # New guest with 0 evenings
        guest = RegularMember(club_id=club.id, name="Fresh Guest", is_guest=True)
        db.add(guest)
        db.commit()

        resp = client.get("/api/v1/club/regular-members", headers=auth_headers)
        assert resp.status_code == 200
        data = {m["id"]: m for m in resp.json()}
        assert data[regular_member.id]["evening_count"] == 2
        assert data[guest.id]["evening_count"] == 0

        # Clean up
        db.delete(p1)
        db.delete(p2)
        db.delete(ev1)
        db.delete(ev2)
        db.delete(guest)
        db.commit()

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/regular-members")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# POST /club/regular-members
# ---------------------------------------------------------------------------

class TestCreateRegularMember:
    def test_member_can_create(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/regular-members", headers=auth_headers,
                           json={"name": "New Player", "nickname": "Newbie", "is_guest": False})
        assert resp.status_code == 200
        assert resp.json()["name"] == "New Player"


# ---------------------------------------------------------------------------
# PUT /club/regular-members/{id}
# ---------------------------------------------------------------------------

class TestUpdateRegularMember:
    def test_admin_updates(self, client: TestClient, admin_headers: dict, regular_member: RegularMember):
        resp = client.put(f"/api/v1/club/regular-members/{regular_member.id}", headers=admin_headers,
                          json={"name": "Updated Name"})
        assert resp.status_code == 200
        assert resp.json()["name"] == "Updated Name"

    def test_404_if_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.put("/api/v1/club/regular-members/999999", headers=admin_headers,
                          json={"name": "X"})
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# DELETE /club/regular-members/{id}
# ---------------------------------------------------------------------------

class TestDeleteRegularMember:
    def test_admin_soft_deletes(self, client: TestClient, admin_headers: dict, regular_member: RegularMember):
        resp = client.delete(f"/api/v1/club/regular-members/{regular_member.id}", headers=admin_headers)
        assert resp.status_code == 200

    def test_404_if_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/regular-members/999999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# POST /club/regular-members/{discard_id}/merge-into/{keep_id}
# ---------------------------------------------------------------------------

class TestMergeRegularMembers:
    def test_merge_two_members(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        m1 = RegularMember(club_id=club.id, name="Discard Me", is_active=True)
        m2 = RegularMember(club_id=club.id, name="Keep Me", is_active=True)
        db.add_all([m1, m2])
        db.commit()
        resp = client.post(f"/api/v1/club/regular-members/{m1.id}/merge-into/{m2.id}",
                           headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["kept_id"] == m2.id

    def test_400_same_id(self, client: TestClient, admin_headers: dict, regular_member: RegularMember):
        resp = client.post(
            f"/api/v1/club/regular-members/{regular_member.id}/merge-into/{regular_member.id}",
            headers=admin_headers,
        )
        assert resp.status_code == 400

    def test_merge_moves_scheduled_guests_payments_penalties_pins_and_bowling_scores(
            self, client: TestClient, admin_headers: dict, db: Session, club: Club, admin_user: User):
        discard = RegularMember(club_id=club.id, name="Discard Me", is_guest=True, is_active=True)
        keep = RegularMember(club_id=club.id, name="Keep Me", nickname="Keeper", is_guest=True, is_active=True)
        db.add_all([discard, keep])
        db.commit()

        se = ScheduledEvening(club_id=club.id, scheduled_at=datetime.now(UTC), created_by=admin_user.id)
        db.add(se)
        db.commit()

        guest = ScheduledEveningGuest(scheduled_evening_id=se.id, regular_member_id=discard.id, name="Discard Me")
        payment = MemberPayment(club_id=club.id, regular_member_id=discard.id, amount=12.5, note="Barzahlung")
        pay_req = PaymentRequest(club_id=club.id, regular_member_id=discard.id, amount=20.0,
                                 status=PaymentRequestStatus.pending)
        ev = Evening(club_id=club.id, date=datetime.now(UTC))
        db.add(ev)
        db.flush()
        penalty = PenaltyLog(evening_id=ev.id, regular_member_id=discard.id, amount=2.0,
                             player_name="Discard Me", penalty_type_name="Abwesenheit", client_timestamp=100.0)
        pin = ClubPin(club_id=club.id, name="Krone", holder_regular_member_id=discard.id)
        pin.past_holders = [ClubPinHolder(regular_member_id=discard.id, name="Alt")]
        score = BowlingScore(club_id=club.id, regular_member_id=discard.id, player_name="Discard Me", score=18)
        db.add_all([guest, payment, pay_req, penalty, pin, score])
        db.commit()

        resp = client.post(f"/api/v1/club/regular-members/{discard.id}/merge-into/{keep.id}",
                           headers=admin_headers)
        assert resp.status_code == 200

        db.refresh(guest)
        db.refresh(payment)
        db.refresh(pay_req)
        db.refresh(penalty)
        db.refresh(pin)
        db.refresh(score)
        db.refresh(discard)

        assert guest.regular_member_id == keep.id
        assert guest.name == "Keeper"  # display name followed keep's nickname
        assert payment.regular_member_id == keep.id
        assert pay_req.regular_member_id == keep.id
        assert penalty.regular_member_id == keep.id
        assert pin.holder_regular_member_id == keep.id
        assert pin.past_holders[0].regular_member_id == keep.id
        assert score.regular_member_id == keep.id
        assert discard.is_active is False

    def test_merge_rsvp_collision_drops_discard_and_retains_keep(
            self, client: TestClient, admin_headers: dict, db: Session, club: Club, admin_user: User):
        discard = RegularMember(club_id=club.id, name="Discard RSVP", is_active=True)
        keep = RegularMember(club_id=club.id, name="Keep RSVP", is_active=True)
        db.add_all([discard, keep])
        db.commit()

        se1 = ScheduledEvening(club_id=club.id, scheduled_at=datetime.now(UTC), created_by=admin_user.id)
        se2 = ScheduledEvening(club_id=club.id, scheduled_at=datetime.now(UTC), created_by=admin_user.id)
        db.add_all([se1, se2])
        db.commit()

        # Both have RSVP on se1; only discard has RSVP on se2
        rsvp_keep_1 = MemberRsvp(scheduled_evening_id=se1.id, regular_member_id=keep.id,
                                 status=RsvpStatus.attending)
        rsvp_discard_1 = MemberRsvp(scheduled_evening_id=se1.id, regular_member_id=discard.id,
                                    status=RsvpStatus.absent)
        rsvp_discard_2 = MemberRsvp(scheduled_evening_id=se2.id, regular_member_id=discard.id,
                                    status=RsvpStatus.attending)
        db.add_all([rsvp_keep_1, rsvp_discard_1, rsvp_discard_2])
        db.commit()

        resp = client.post(f"/api/v1/club/regular-members/{discard.id}/merge-into/{keep.id}",
                           headers=admin_headers)
        assert resp.status_code == 200

        # se1 retained keep's RSVP, discard's was dropped to prevent unique constraint violation
        rsvps_se1 = db.query(MemberRsvp).filter(MemberRsvp.scheduled_evening_id == se1.id).all()
        assert len(rsvps_se1) == 1
        assert rsvps_se1[0].regular_member_id == keep.id
        assert rsvps_se1[0].status == RsvpStatus.attending

        # se2 discard's RSVP was migrated to keep
        rsvps_se2 = db.query(MemberRsvp).filter(MemberRsvp.scheduled_evening_id == se2.id).all()
        assert len(rsvps_se2) == 1
        assert rsvps_se2[0].regular_member_id == keep.id

    def test_merge_guests_sets_discard_inactive_and_retains_both_in_db(
            self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        g1 = RegularMember(club_id=club.id, name="Gast Einmal", is_guest=True, is_active=True)
        g2 = RegularMember(club_id=club.id, name="Gast Dauerhaft", is_guest=True, is_active=True)
        db.add_all([g1, g2])
        db.commit()

        resp = client.post(f"/api/v1/club/regular-members/{g1.id}/merge-into/{g2.id}",
                           headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(g1)
        db.refresh(g2)
        assert g1.is_active is False
        assert g2.is_active is True

    def test_merge_guards(self, client: TestClient, auth_headers: dict, db: Session, club: Club):
        m1 = RegularMember(club_id=club.id, name="M1", is_active=True)
        m2 = RegularMember(club_id=club.id, name="M2", is_active=True)
        db.add_all([m1, m2])
        db.commit()

        # 401 unauthenticated
        assert client.post(f"/api/v1/club/regular-members/{m1.id}/merge-into/{m2.id}").status_code == 401
        # 403 non-admin member
        assert client.post(f"/api/v1/club/regular-members/{m1.id}/merge-into/{m2.id}",
                           headers=auth_headers).status_code == 403


# ---------------------------------------------------------------------------
# POST /club/regular-members/{id}/invite
# ---------------------------------------------------------------------------

class TestCreateMemberInvite:
    def test_admin_creates_invite(self, client: TestClient, admin_headers: dict, regular_member: RegularMember):
        resp = client.post(f"/api/v1/club/regular-members/{regular_member.id}/invite",
                           headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert "token" in data
        assert "invite_url" in data

    def test_404_if_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/regular-members/999999/invite", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Penalty types
# ---------------------------------------------------------------------------

class TestPenaltyTypes:
    def test_list_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/penalty-types")
        assert resp.status_code == 401

    def test_list(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/penalty-types", headers=auth_headers)
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_create(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/penalty-types", headers=admin_headers,
                           json={"name": "Zu spät", "icon": "⏰", "default_amount": 0.5, "sort_order": 1})
        assert resp.status_code == 200
        assert resp.json()["name"] == "Zu spät"

    def test_list_is_ordered_by_price_then_name(self, client: TestClient, admin_headers: dict):
        # The old sort_order column was never set by the UI, so the grid came out in insertion
        # order. Price is what a member scans for at the lane; the name breaks ties.
        for name, amount in (("Zebra", 1.0), ("Anton", 1.0), ("Billig", 0.1)):
            client.post("/api/v1/club/penalty-types", headers=admin_headers,
                        json={"name": name, "icon": "⚠️", "default_amount": amount})

        resp = client.get("/api/v1/club/penalty-types", headers=admin_headers)
        assert resp.status_code == 200
        names = [pt["name"] for pt in resp.json() if pt["name"] in ("Zebra", "Anton", "Billig")]
        assert names == ["Billig", "Anton", "Zebra"]

    def test_create_tolerates_legacy_sort_order_field(self, client: TestClient, admin_headers: dict):
        # Bundles and clients from before the column was dropped still send it; an extra field
        # must not 422 a rolling deploy.
        resp = client.post("/api/v1/club/penalty-types", headers=admin_headers,
                           json={"name": "Alt", "icon": "⚠️", "default_amount": 1.0, "sort_order": 7})
        assert resp.status_code == 200
        assert "sort_order" not in resp.json()

    def test_member_cannot_create(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/penalty-types", headers=auth_headers,
                           json={"name": "X", "icon": "⚠️", "default_amount": 1.0, "sort_order": 0})
        assert resp.status_code == 403

    def test_update(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        pt = PenaltyType(club_id=club.id, name="Old", icon="⚠️", default_amount=0.5)
        db.add(pt)
        db.commit()
        resp = client.put(f"/api/v1/club/penalty-types/{pt.id}", headers=admin_headers,
                          json={"name": "New", "icon": "🔥", "default_amount": 1.0, "sort_order": 2})
        assert resp.status_code == 200
        # Verify update by fetching the list
        db.expire(pt)
        db.refresh(pt)
        assert pt.name == "New"

    def test_update_404(self, client: TestClient, admin_headers: dict):
        resp = client.put("/api/v1/club/penalty-types/999999", headers=admin_headers,
                          json={"name": "X", "icon": "⚠️", "default_amount": 1.0, "sort_order": 0})
        assert resp.status_code == 404

    def test_delete(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        pt = PenaltyType(club_id=club.id, name="DeleteMe", icon="⚠️", default_amount=0.5)
        db.add(pt)
        db.commit()
        resp = client.delete(f"/api/v1/club/penalty-types/{pt.id}", headers=admin_headers)
        assert resp.status_code == 200

    def test_delete_404(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/penalty-types/999999", headers=admin_headers)
        assert resp.status_code == 404

    def test_create_with_sound_key(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/penalty-types", headers=admin_headers,
                           json={"name": "Null", "icon": "🎳", "default_amount": 1.0, "sort_order": 0,
                                 "sound_key": "buzzer"})
        assert resp.status_code == 200
        assert resp.json()["sound_key"] == "buzzer"

    def test_every_catalog_preset_is_accepted(self, client: TestClient, admin_headers: dict):
        """The allowlist must stay in step with the frontend catalog (lib/soundboard.ts)."""
        from models.penalty import SOUND_PRESET_KEYS

        for key in SOUND_PRESET_KEYS:
            resp = client.post("/api/v1/club/penalty-types", headers=admin_headers,
                               json={"name": f"Test {key}", "icon": "⚠️", "default_amount": 1.0,
                                     "sort_order": 0, "sound_key": key})
            assert resp.status_code == 200, key
            assert resp.json()["sound_key"] == key

    def test_correction_mark_survives_older_clients(self, client: TestClient, admin_headers: dict):
        body = {"icon": "📄", "name": "Korrektur", "default_amount": 0}
        pt = client.post("/api/v1/club/penalty-types", headers=admin_headers, json={**body, "is_correction": True}).json()
        assert pt["is_correction"] is True
        url = f"/api/v1/club/penalty-types/{pt['id']}"
        assert client.put(url, headers=admin_headers, json=body).json()["is_correction"] is True
        r = client.put(url, headers=admin_headers, json={**body, "is_correction": False})
        assert r.json()["is_correction"] is False

    def test_create_unknown_sound_key_is_dropped(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/penalty-types", headers=admin_headers,
                           json={"name": "X", "icon": "⚠️", "default_amount": 1.0, "sort_order": 0,
                                 "sound_key": "not-a-real-preset"})
        assert resp.status_code == 200
        assert resp.json()["sound_key"] is None

    def test_update_sound_key(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        pt = PenaltyType(club_id=club.id, name="Old", icon="⚠️", default_amount=0.5)
        db.add(pt)
        db.commit()
        resp = client.put(f"/api/v1/club/penalty-types/{pt.id}", headers=admin_headers,
                          json={"name": "Old", "icon": "⚠️", "default_amount": 0.5, "sort_order": 0,
                                "sound_key": "cash_register"})
        assert resp.status_code == 200
        assert resp.json()["sound_key"] == "cash_register"
        db.expire(pt)
        db.refresh(pt)
        assert pt.sound_key == "cash_register"

    def test_update_clears_sound_key(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        pt = PenaltyType(club_id=club.id, name="Old", icon="⚠️", default_amount=0.5, sound_key="bell")
        db.add(pt)
        db.commit()
        resp = client.put(f"/api/v1/club/penalty-types/{pt.id}", headers=admin_headers,
                          json={"name": "Old", "icon": "⚠️", "default_amount": 0.5, "sort_order": 0})
        assert resp.status_code == 200
        assert resp.json()["sound_key"] is None


# ---------------------------------------------------------------------------
# Game templates
# ---------------------------------------------------------------------------

class TestGameTemplates:
    def test_list(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/game-templates", headers=auth_headers)
        assert resp.status_code == 200

    def test_list_is_sorted_by_name_when_no_order_is_set(self, client: TestClient, admin_headers: dict,
                                                          db: Session, club: Club):
        from models.game import WinnerType
        for name in ("Zick-Zack", "Alle Neune", "Mittelspiel"):
            db.add(GameTemplate(club_id=club.id, name=name, winner_type=WinnerType.individual,
                                default_loser_penalty=0, per_point_penalty=0, sort_order=0))
        db.commit()
        # Editing a template must not move it to the end
        first = db.query(GameTemplate).filter(GameTemplate.name == "Alle Neune").first()
        client.put(f"/api/v1/club/game-templates/{first.id}", headers=admin_headers,
                   json={"name": "Alle Neune", "winner_type": "individual", "sort_order": 0})
        resp = client.get("/api/v1/club/game-templates", headers=admin_headers)
        assert [gt["name"] for gt in resp.json()] == ["Alle Neune", "Mittelspiel", "Zick-Zack"]

    def test_create(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/game-templates", headers=admin_headers,
                           json={"name": "Eröffnung", "winner_type": "individual", "is_opener": True,
                                 "default_loser_penalty": 1.0, "per_point_penalty": 0.0, "sort_order": 0})
        assert resp.status_code == 200
        assert resp.json()["name"] == "Eröffnung"

    def test_winner_from_score_flags_roundtrip(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/game-templates", headers=admin_headers,
                           json={"name": "Wenigste", "winner_from_score": True, "lower_score_wins": True})
        assert resp.status_code == 200
        assert (resp.json()["winner_from_score"], resp.json()["lower_score_wins"]) == (True, True)
        gid = resp.json()["id"]
        resp = client.put(f"/api/v1/club/game-templates/{gid}", headers=admin_headers,
                          json={"name": "Wenigste", "winner_from_score": True})
        assert (resp.json()["winner_from_score"], resp.json()["lower_score_wins"]) == (True, False)

    def test_manual_penalties_flag_roundtrip(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/game-templates", headers=admin_headers,
                           json={"name": "Strafenspiel", "manual_penalties": True})
        assert resp.status_code == 200
        assert resp.json()["manual_penalties"] is True
        gid = resp.json()["id"]
        resp = client.put(f"/api/v1/club/game-templates/{gid}", headers=admin_headers,
                          json={"name": "Strafenspiel", "manual_penalties": False})
        assert resp.json()["manual_penalties"] is False

    def test_member_cannot_create(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/game-templates", headers=auth_headers,
                           json={"name": "X", "winner_type": "individual", "default_loser_penalty": 0,
                                 "per_point_penalty": 0, "sort_order": 0})
        assert resp.status_code == 403

    def test_update(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        from models.game import WinnerType
        gt = GameTemplate(club_id=club.id, name="Old Template", winner_type=WinnerType.individual,
                          default_loser_penalty=0, per_point_penalty=0, sort_order=0)
        db.add(gt)
        db.commit()
        resp = client.put(f"/api/v1/club/game-templates/{gt.id}", headers=admin_headers,
                          json={"name": "New Template", "winner_type": "individual",
                                "default_loser_penalty": 0, "per_point_penalty": 0, "sort_order": 0})
        assert resp.status_code == 200
        assert resp.json()["name"] == "New Template"

    def test_update_404(self, client: TestClient, admin_headers: dict):
        resp = client.put("/api/v1/club/game-templates/999999", headers=admin_headers,
                          json={"name": "X", "winner_type": "individual",
                                "default_loser_penalty": 0, "per_point_penalty": 0, "sort_order": 0})
        assert resp.status_code == 404

    def test_delete(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        from models.game import WinnerType
        gt = GameTemplate(club_id=club.id, name="DeleteMe", winner_type=WinnerType.individual,
                          default_loser_penalty=0, per_point_penalty=0, sort_order=0)
        db.add(gt)
        db.commit()
        resp = client.delete(f"/api/v1/club/game-templates/{gt.id}", headers=admin_headers)
        assert resp.status_code == 200

    def test_delete_404(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/game-templates/999999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Club teams
# ---------------------------------------------------------------------------

class TestClubTeams:
    def test_list(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/teams", headers=auth_headers)
        assert resp.status_code == 200

    def test_create(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/teams", headers=admin_headers,
                           json={"name": "Team A", "sort_order": 0})
        assert resp.status_code == 200
        assert resp.json()["name"] == "Team A"

    def test_member_cannot_create(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/teams", headers=auth_headers, json={"name": "X", "sort_order": 0})
        assert resp.status_code == 403

    def test_update(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        team = ClubTeam(club_id=club.id, name="Old Team")
        db.add(team)
        db.commit()
        resp = client.put(f"/api/v1/club/teams/{team.id}", headers=admin_headers,
                          json={"name": "New Team", "sort_order": 1})
        assert resp.status_code == 200
        assert resp.json()["name"] == "New Team"

    def test_update_404(self, client: TestClient, admin_headers: dict):
        resp = client.put("/api/v1/club/teams/999999", headers=admin_headers,
                          json={"name": "X", "sort_order": 0})
        assert resp.status_code == 404

    def test_delete(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        team = ClubTeam(club_id=club.id, name="ToDelete")
        db.add(team)
        db.commit()
        resp = client.delete(f"/api/v1/club/teams/{team.id}", headers=admin_headers)
        assert resp.status_code == 200

    def test_delete_404(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/teams/999999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Member balances
# ---------------------------------------------------------------------------

class TestMemberBalances:
    def test_returns_list(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/member-balances", headers=auth_headers)
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/member-balances")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Member payments
# ---------------------------------------------------------------------------

class TestMemberPayments:
    def test_list_for_member(self, client: TestClient, admin_headers: dict, regular_member: RegularMember):
        resp = client.get(f"/api/v1/club/member-payments/{regular_member.id}", headers=admin_headers)
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_list_404_if_not_found(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/member-payments/999999", headers=auth_headers)
        assert resp.status_code == 404

    def test_create(self, client: TestClient, admin_headers: dict, regular_member: RegularMember):
        resp = client.post("/api/v1/club/member-payments", headers=admin_headers,
                           json={"regular_member_id": regular_member.id, "amount": 5.0, "note": "Cash"})
        assert resp.status_code == 201
        assert resp.json()["amount"] == 5.0

    def test_create_404_if_member_missing(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/member-payments", headers=admin_headers,
                           json={"regular_member_id": 999999, "amount": 5.0})
        assert resp.status_code == 404

    def test_member_cannot_create_payment(self, client: TestClient, auth_headers: dict, regular_member: RegularMember):
        resp = client.post("/api/v1/club/member-payments", headers=auth_headers,
                           json={"regular_member_id": regular_member.id, "amount": 5.0})
        assert resp.status_code == 403

    def test_delete(self, client: TestClient, admin_headers: dict, db: Session, club: Club, regular_member: RegularMember, admin_user: User):
        p = MemberPayment(club_id=club.id, regular_member_id=regular_member.id, amount=3.0, created_by=admin_user.id)
        db.add(p)
        db.commit()
        resp = client.delete(f"/api/v1/club/member-payments/{p.id}", headers=admin_headers)
        assert resp.status_code == 204

    def test_delete_404(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/member-payments/999999", headers=admin_headers)
        assert resp.status_code == 404

    def test_list_all(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/member-payments", headers=auth_headers)
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_admin_books_beside_a_treasurer(self, client: TestClient, db: Session, club: Club,
                                            admin_headers: dict, regular_member: RegularMember):
        treasurer = User(
            email="treasurer_ext@test.de",
            name="Kassenwart Ext",
            hashed_password=get_password_hash("x"),
            roles=[UserRole.treasurer.value, UserRole.member.value],
            club_id=club.id,
            is_active=True,
        )
        db.add(treasurer)
        db.commit()
        db.refresh(treasurer)
        treasurer_headers = {"Authorization": f"Bearer {create_access_token({'sub': str(treasurer.id)})}"}

        resp_admin = client.post("/api/v1/club/member-payments", headers=admin_headers,
                                 json={"regular_member_id": regular_member.id, "amount": 5.0})
        assert resp_admin.status_code == 201

        resp_tr = client.post("/api/v1/club/member-payments", headers=treasurer_headers,
                              json={"regular_member_id": regular_member.id, "amount": 5.0})
        assert resp_tr.status_code == 201


# ---------------------------------------------------------------------------
# Guest balances
# ---------------------------------------------------------------------------

class TestGuestBalances:
    def test_returns_list(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/guest-balances", headers=auth_headers)
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)


# ---------------------------------------------------------------------------
# Club expenses
# ---------------------------------------------------------------------------

class TestClubExpenses:
    def test_list(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/expenses", headers=auth_headers)
        assert resp.status_code == 200

    def test_create(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/expenses", headers=admin_headers,
                           json={"amount": 20.0, "description": "Bandmiete"})
        assert resp.status_code == 201
        assert resp.json()["description"] == "Bandmiete"

    def test_create_400_for_zero_amount(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/expenses", headers=admin_headers,
                           json={"amount": 0, "description": "Zero"})
        assert resp.status_code == 400

    def test_member_cannot_create(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/expenses", headers=auth_headers,
                           json={"amount": 10.0, "description": "X"})
        assert resp.status_code == 403

    def test_delete(self, client: TestClient, admin_headers: dict, db: Session, club: Club, admin_user: User):
        exp = ClubExpense(club_id=club.id, amount=10.0, description="Del", created_by=admin_user.id)
        db.add(exp)
        db.commit()
        resp = client.delete(f"/api/v1/club/expenses/{exp.id}", headers=admin_headers)
        assert resp.status_code == 204

    def test_delete_404(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/expenses/999999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# My balance
# ---------------------------------------------------------------------------

class TestMyBalance:
    def test_no_roster_returns_null(self, client: TestClient, auth_headers: dict, user: User):
        # user fixture has no regular_member_id by default
        resp = client.get("/api/v1/club/my-balance", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json()["balance"] is None

    def test_with_roster_returns_balance(self, client: TestClient, auth_headers: dict, user: User,
                                         regular_member: RegularMember, db: Session):
        user.regular_member_id = regular_member.id
        db.commit()
        resp = client.get("/api/v1/club/my-balance", headers=auth_headers)
        assert resp.status_code == 200
        assert "balance" in resp.json()
        user.regular_member_id = None
        db.commit()


# ---------------------------------------------------------------------------
# Payment requests
# ---------------------------------------------------------------------------

class TestPaymentRequests:
    def test_admin_lists_pending(self, client: TestClient, admin_headers: dict):
        resp = client.get("/api/v1/club/payment-requests", headers=admin_headers)
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_member_cannot_list_all(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/payment-requests", headers=auth_headers)
        assert resp.status_code == 403

    def test_list_my_requests(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/payment-requests/my", headers=auth_headers)
        assert resp.status_code == 200

    def test_create_request_400_if_no_roster(self, client: TestClient, auth_headers: dict, user: User):
        resp = client.post("/api/v1/club/payment-requests", headers=auth_headers,
                           json={"amount": 5.0})
        assert resp.status_code == 400

    def test_create_request_with_roster(self, client: TestClient, auth_headers: dict, user: User,
                                        regular_member: RegularMember, db: Session):
        user.regular_member_id = regular_member.id
        db.commit()
        resp = client.post("/api/v1/club/payment-requests", headers=auth_headers,
                           json={"amount": 5.0, "note": "PayPal sent"})
        assert resp.status_code == 201
        assert resp.json()["amount"] == 5.0
        user.regular_member_id = None
        db.commit()

    def test_confirm_request(self, client: TestClient, admin_headers: dict, db: Session, club: Club,
                              regular_member: RegularMember, admin_user: User):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=10.0,
            status=PaymentRequestStatus.pending,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/confirm", headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["status"] == "confirmed"

    def test_confirm_request_404(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/payment-requests/999999/confirm", headers=admin_headers)
        assert resp.status_code == 404

    def test_confirm_request_400_already_processed(self, client: TestClient, admin_headers: dict,
                                                    db: Session, club: Club, regular_member: RegularMember,
                                                    admin_user: User):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=5.0,
            status=PaymentRequestStatus.confirmed,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/confirm", headers=admin_headers)
        assert resp.status_code == 400

    def test_reject_request(self, client: TestClient, admin_headers: dict, db: Session, club: Club,
                             regular_member: RegularMember, admin_user: User):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=8.0,
            status=PaymentRequestStatus.pending,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/reject", headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["status"] == "rejected"

    def test_reject_request_404(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/payment-requests/999999/reject", headers=admin_headers)
        assert resp.status_code == 404

    def test_reject_request_400_already_processed(self, client: TestClient, admin_headers: dict,
                                                   db: Session, club: Club, regular_member: RegularMember,
                                                   admin_user: User):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=7.0,
            status=PaymentRequestStatus.rejected,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/reject", headers=admin_headers)
        assert resp.status_code == 400


# ---------------------------------------------------------------------------
# Reminder settings
# ---------------------------------------------------------------------------

class TestReminderSettings:
    def test_get_settings(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/reminder-settings", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert "debt_weekly" in data

    def test_admin_updates_settings(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/reminder-settings", headers=admin_headers,
                            json={"debt_weekly": {"enabled": True, "weekday": 2, "min_debt": 10.0}})
        assert resp.status_code == 200

    def test_member_cannot_update(self, client: TestClient, auth_headers: dict):
        resp = client.patch("/api/v1/club/reminder-settings", headers=auth_headers,
                            json={"debt_weekly": {"enabled": True}})
        assert resp.status_code == 403

    def test_treasurer_updates_only_the_money_reminders(self, client: TestClient, db: Session, user: User,
                                                        auth_headers: dict):
        user.set_roles([UserRole.member, UserRole.treasurer])
        db.commit()
        url = "/api/v1/club/reminder-settings"
        before = client.get(url, headers=auth_headers).json()
        money = {"debt_weekly": {"enabled": True, "weekday": 3, "min_debt": 7.5}, "debt_day_of": {"enabled": True},
                 "payment_request_nudge": {"enabled": True, "days_pending": 4}}
        assert client.patch(url, headers=auth_headers, json=money).status_code == 200
        after = client.get(url, headers=auth_headers).json()
        assert after == {**before, **money}

        # One foreign setting refuses the whole request
        mixed = {"debt_day_of": {"enabled": False}, "auto_report": {"enabled": True}}
        assert client.patch(url, headers=auth_headers, json=mixed).status_code == 403
        assert client.get(url, headers=auth_headers).json() == after


# ---------------------------------------------------------------------------
# Broadcast push
# ---------------------------------------------------------------------------

class TestBroadcastPush:
    def test_admin_can_broadcast(self, client: TestClient, admin_headers: dict):
        from unittest.mock import patch
        with patch("core.push.push_to_club"):
            resp = client.post("/api/v1/club/broadcast-push", headers=admin_headers,
                               json={"title": "Hello", "body": "World", "url": "/"})
        assert resp.status_code == 200

    def test_member_cannot_broadcast(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/broadcast-push", headers=auth_headers,
                           json={"title": "X", "body": "Y", "url": "/"})
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# Remind debtors
# ---------------------------------------------------------------------------

class TestRemindDebtors:
    def test_admin_can_remind(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/remind-debtors", headers=admin_headers)
        assert resp.status_code == 200
        assert "reminded_count" in resp.json()

    def test_member_cannot_remind(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/remind-debtors", headers=auth_headers)
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# Club pins
# ---------------------------------------------------------------------------

class TestClubPins:
    def test_list(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/pins", headers=auth_headers)
        assert resp.status_code == 200

    def test_create(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/pins", headers=admin_headers,
                           json={"name": "Gold Pin", "icon": "🥇"})
        assert resp.status_code == 201
        assert resp.json()["name"] == "Gold Pin"

    def test_remembers_who_had_it(self, client: TestClient, admin_headers: dict, regular_member: RegularMember,
                                  db: Session, club: Club):
        heir = RegularMember(club_id=club.id, name="Erika Erbin", nickname="Kugelblitz")
        db.add(heir)
        db.commit()
        url = f"/api/v1/club/pins/{client.post('/api/v1/club/pins', headers=admin_headers, json={'name': 'Wanderpin'}).json()['id']}"

        def give(member, day):
            return client.put(url, headers=admin_headers, json={
                "holder_regular_member_id": member and member.id, "assigned_at": day}).json()

        give(regular_member, "2025-01-10")
        assert give(regular_member, "2025-01-11")["past_holders"] == []  # only the date corrected
        first = {"regular_member_id": regular_member.id, "name": regular_member.nickname or regular_member.name,
                 "from": "2025-01-11", "to": "2026-01-09"}
        pin = give(heir, "2026-01-09")
        assert (pin["holder_nickname"], pin["past_holders"]) == ("Kugelblitz", [first])
        # Given to the wrong person: nobody had it for a day
        assert give(regular_member, "2026-01-09")["past_holders"] == [first]
        assert len(give(None, None)["past_holders"]) == 2

    def test_passing_on_and_correcting(self, client: TestClient, admin_headers: dict, regular_member: RegularMember,
                                       db: Session, club: Club):
        heir = RegularMember(club_id=club.id, name="Erika Erbin")
        db.add(heir)
        db.commit()
        url = f"/api/v1/club/pins/{client.post('/api/v1/club/pins', headers=admin_headers, json={'name': 'Wanderpin'}).json()['id']}"

        def put(member, day, handover):
            pin = client.put(url, headers=admin_headers, json={
                "holder_regular_member_id": member and member.id, "handover": handover,
                **({"assigned_at": day} if day else {})}).json()
            return (pin["holder_regular_member_id"], (pin["assigned_at"] or "")[:10],
                    [(h["regular_member_id"], h["from"], h["to"]) for h in pin["past_holders"]])

        put(regular_member, "2025-01-10", True)
        # Wrong person recorded: replaced, whatever the date
        assert put(heir, None, False) == (heir.id, "2025-01-10", [])
        assert put(regular_member, "2025-02-01", False) == (regular_member.id, "2025-02-01", [])
        # Passed on: in the history, even on the same day
        first = (regular_member.id, "2025-02-01", "2025-02-01")
        assert put(heir, "2025-02-01", True) == (heir.id, "2025-02-01", [first])
        # Given back: until the day that was entered
        second = (heir.id, "2025-02-01", "2025-03-01")
        assert put(None, "2025-03-01", True) == (None, "", [second, first])
        put(heir, "2025-04-01", True)
        assert put(None, None, False) == (None, "", [second, first])

    def test_former_members_stay_in_the_history(self, client: TestClient, admin_headers: dict, auth_headers: dict,
                                                regular_member: RegularMember, db: Session, club: Club):
        pin = ClubPin(club_id=club.id, name="Goldnadel", holder_regular_member_id=regular_member.id,
                      holder_name=regular_member.name, assigned_at=datetime(2024, 1, 1, tzinfo=UTC))
        db.add(pin)
        db.commit()
        client.delete(f"/api/v1/club/regular-members/{regular_member.id}?left_on=2025-06-30", headers=admin_headers)
        shown = next(p for p in client.get("/api/v1/club/pins", headers=auth_headers).json() if p["id"] == pin.id)
        assert shown["holder_name"] is None
        assert [(h["regular_member_id"], h["from"], h["to"]) for h in shown["past_holders"]] == [
            (regular_member.id, "2024-01-01", "2025-06-30")]

    def test_description_and_earlier_holders_by_hand(self, client: TestClient, admin_headers: dict,
                                                     regular_member: RegularMember):
        pin = client.post("/api/v1/club/pins", headers=admin_headers,
                          json={"name": "Pudel", "description": "Für die meisten Pudel"}).json()
        assert pin["description"] == "Für die meisten Pudel"
        url = f"/api/v1/club/pins/{pin['id']}"
        old = {"regular_member_id": None, "name": "Opa Heinz", "from": None, "to": "2019-01-04"}
        r = client.put(url, headers=admin_headers, json={"description": "", "past_holders": [
            old, {"regular_member_id": regular_member.id, "from": "2019-01-04"}]}).json()
        assert r["description"] is None
        assert [h["from"] for h in r["past_holders"]] == [None, "2019-01-04"]
        assert r["past_holders"][0] == old
        assert len(client.put(url, headers=admin_headers, json={"past_holders": [old]}).json()["past_holders"]) == 1
        for wrong, status in [({"name": ""}, 400), ({"regular_member_id": 999999}, 404),
                              ({"name": "X", "from": "2020-01-02", "to": "2020-01-01"}, 400), ({"name": "X", "to": "2999-01-01"}, 400)]:
            assert client.put(url, headers=admin_headers, json={"past_holders": [wrong]}).status_code == status

    def test_only_one_president_pin(self, client: TestClient, admin_headers: dict):
        first = client.post("/api/v1/club/pins", headers=admin_headers,
                            json={"name": "Präsident", "is_president_pin": True}).json()
        assert first["is_president_pin"] is True
        second = client.post("/api/v1/club/pins", headers=admin_headers, json={"name": "Neu"}).json()
        resp = client.put(f"/api/v1/club/pins/{second['id']}", headers=admin_headers, json={"is_president_pin": True})
        assert resp.json()["is_president_pin"] is True
        pins = {p["id"]: p["is_president_pin"] for p in client.get("/api/v1/club/pins", headers=admin_headers).json()}
        assert pins[first["id"]] is False and pins[second["id"]] is True

    def test_member_cannot_create(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/pins", headers=auth_headers, json={"name": "X"})
        assert resp.status_code == 403

    def test_update_name(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        pin = ClubPin(club_id=club.id, name="Old Pin", icon="📌")
        db.add(pin)
        db.commit()
        resp = client.put(f"/api/v1/club/pins/{pin.id}", headers=admin_headers,
                          json={"name": "New Pin"})
        assert resp.status_code == 200
        assert resp.json()["name"] == "New Pin"

    def test_update_assign_holder(self, client: TestClient, admin_headers: dict,
                                  db: Session, club: Club, regular_member: RegularMember):
        pin = ClubPin(club_id=club.id, name="Pin with holder", icon="📌")
        db.add(pin)
        db.commit()
        resp = client.put(f"/api/v1/club/pins/{pin.id}", headers=admin_headers,
                          json={"holder_regular_member_id": regular_member.id})
        assert resp.status_code == 200
        assert resp.json()["holder_regular_member_id"] == regular_member.id

    def test_update_clear_holder(self, client: TestClient, admin_headers: dict,
                                 db: Session, club: Club, regular_member: RegularMember):
        pin = ClubPin(
            club_id=club.id, name="Pin clear test", icon="📌",
            holder_regular_member_id=regular_member.id,
            holder_name=regular_member.name,
        )
        db.add(pin)
        db.commit()
        resp = client.put(f"/api/v1/club/pins/{pin.id}", headers=admin_headers,
                          json={"holder_regular_member_id": None})
        assert resp.status_code == 200
        assert resp.json()["holder_regular_member_id"] is None

    def test_update_404(self, client: TestClient, admin_headers: dict):
        resp = client.put("/api/v1/club/pins/999999", headers=admin_headers, json={"name": "X"})
        assert resp.status_code == 404

    def test_delete(self, client: TestClient, admin_headers: dict, db: Session, club: Club):
        pin = ClubPin(club_id=club.id, name="DeletePin", icon="📌")
        db.add(pin)
        db.commit()
        resp = client.delete(f"/api/v1/club/pins/{pin.id}", headers=admin_headers)
        assert resp.status_code == 204

    def test_delete_404(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/pins/999999", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Committee toggle
# ---------------------------------------------------------------------------

class TestCommitteeToggle:
    def test_admin_sets_committee_flag(self, client: TestClient, db: Session, admin_headers: dict,
                                       regular_member: RegularMember, user: User):
        user.regular_member_id = regular_member.id
        db.commit()
        resp = client.patch(f"/api/v1/club/members/{regular_member.id}/committee",
                            headers=admin_headers,
                            json={"is_committee": True})
        assert resp.status_code == 200
        assert resp.json()["is_committee"] is True
        db.refresh(user)
        assert "committee" in user.all_roles

    def test_admin_clears_committee_flag(self, client: TestClient, db: Session, admin_headers: dict,
                                         regular_member: RegularMember, user: User):
        user.regular_member_id = regular_member.id
        user.roles = ["committee", "member"]
        db.commit()
        resp = client.patch(f"/api/v1/club/members/{regular_member.id}/committee",
                            headers=admin_headers,
                            json={"is_committee": False})
        assert resp.status_code == 200
        assert resp.json()["is_committee"] is False
        db.refresh(user)
        assert "committee" not in user.all_roles

    def test_404_if_member_not_found(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/members/999999/committee",
                            headers=admin_headers,
                            json={"is_committee": True})
        assert resp.status_code == 404

    def test_member_cannot_toggle(self, client: TestClient, auth_headers: dict,
                                   regular_member: RegularMember):
        resp = client.patch(f"/api/v1/club/members/{regular_member.id}/committee",
                            headers=auth_headers,
                            json={"is_committee": True})
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# DELETE /club/regular-members/{mid} — cascade deactivates linked user
# ---------------------------------------------------------------------------

class TestDeleteRegularMemberCascade:
    def test_deactivates_roster_entry(self, client: TestClient, admin_headers: dict,
                                      regular_member: RegularMember, db: Session):
        resp = client.delete(f"/api/v1/club/regular-members/{regular_member.id}",
                             headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(regular_member)
        # Regular member removal converts to guest (stays active, can still be added to evenings)
        assert regular_member.is_guest is True
        assert regular_member.is_active is True

    def test_clears_pin_holder(self, client: TestClient, admin_headers: dict,
                               regular_member: RegularMember, db: Session, club: Club):
        from datetime import datetime, timezone
        pin = ClubPin(
            club_id=club.id,
            name="Goldnadel",
            holder_regular_member_id=regular_member.id,
            holder_name=regular_member.name,
            assigned_at=datetime(2024, 1, 1, tzinfo=timezone.utc),
        )
        db.add(pin)
        db.commit()
        db.refresh(pin)

        resp = client.delete(f"/api/v1/club/regular-members/{regular_member.id}",
                             headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(pin)
        assert pin.holder_regular_member_id is None
        assert pin.holder_name is None

    def test_also_deactivates_linked_user(self, client: TestClient, admin_headers: dict,
                                           regular_member: RegularMember, db: Session, club: Club):
        linked_user = User(
            email="linked_cascade_ext@test.de",
            name="Linked User",
            hashed_password="x",
            role=UserRole.member,
            club_id=club.id,
            is_active=True,
            regular_member_id=regular_member.id,
        )
        db.add(linked_user)
        db.commit()
        db.refresh(linked_user)

        resp = client.delete(f"/api/v1/club/regular-members/{regular_member.id}",
                             headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(linked_user)
        assert linked_user.is_active is False

    def test_member_cannot_remove(self, client: TestClient, auth_headers: dict,
                                   regular_member: RegularMember):
        resp = client.delete(f"/api/v1/club/regular-members/{regular_member.id}",
                             headers=auth_headers)
        assert resp.status_code == 403

    def test_404_unknown_member(self, client: TestClient, admin_headers: dict):
        resp = client.delete("/api/v1/club/regular-members/999999", headers=admin_headers)
        assert resp.status_code == 404

    def test_400_guest_cannot_be_deleted(self, client: TestClient, admin_headers: dict,
                                          regular_member: RegularMember, db: Session):
        regular_member.is_guest = True
        db.commit()
        resp = client.delete(f"/api/v1/club/regular-members/{regular_member.id}",
                             headers=admin_headers)
        assert resp.status_code == 400
        db.refresh(regular_member)
        assert regular_member.is_guest is True
        assert regular_member.is_active is True


# ---------------------------------------------------------------------------
# PATCH /club/regular-members/{mid}/reactivate
# ---------------------------------------------------------------------------

class TestReactivateRegularMember:
    def test_reactivates_inactive_member(self, client: TestClient, admin_headers: dict,
                                          regular_member: RegularMember, db: Session):
        regular_member.is_guest = True
        db.commit()

        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/reactivate",
                            headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(regular_member)
        assert regular_member.is_guest is False
        assert regular_member.is_active is True

    def test_also_reactivates_linked_user(self, client: TestClient, admin_headers: dict,
                                           regular_member: RegularMember, db: Session, club: Club):
        linked_user = User(
            email="linked_reactivate_ext@test.de",
            name="Linked Reactivate",
            hashed_password="x",
            role=UserRole.member,
            club_id=club.id,
            is_active=False,
            regular_member_id=regular_member.id,
        )
        db.add(linked_user)
        regular_member.is_guest = True
        db.commit()
        db.refresh(linked_user)

        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/reactivate",
                            headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(linked_user)
        assert linked_user.is_active is True

    def test_member_cannot_reactivate(self, client: TestClient, auth_headers: dict,
                                       regular_member: RegularMember, db: Session):
        regular_member.is_guest = True
        db.commit()
        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/reactivate",
                            headers=auth_headers)
        assert resp.status_code == 403

    def test_404_unknown_member(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/regular-members/999999/reactivate",
                            headers=admin_headers)
        assert resp.status_code == 404

    def test_clears_deactivation_marker(self, client: TestClient, admin_headers: dict,
                                         regular_member: RegularMember, db: Session):
        from datetime import datetime, timezone
        regular_member.deactivated_at = datetime.now(timezone.utc)
        db.commit()

        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/reactivate",
                            headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(regular_member)
        assert regular_member.deactivated_at is None


# ---------------------------------------------------------------------------
# PATCH /club/regular-members/{mid}/deactivate
# ---------------------------------------------------------------------------

class TestDeactivateRegularMember:
    def test_admin_deactivates(self, client: TestClient, admin_headers: dict,
                               regular_member: RegularMember, db: Session):
        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/deactivate",
                            headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["deactivated_at"] is not None
        db.refresh(regular_member)
        assert regular_member.deactivated_at is not None
        # Unlike removal, roster/guest state is untouched — balance stays visible until settled
        assert regular_member.is_guest is False
        assert regular_member.is_active is True

    def test_locks_linked_user_and_revokes_refresh_tokens(self, client: TestClient, admin_headers: dict,
                                                            regular_member: RegularMember, db: Session, club: Club):
        from core.refresh import issue_refresh_token
        from models.user import RefreshToken
        linked_user = User(
            email="linked_deactivate_ext@test.de",
            name="Linked Deactivate",
            hashed_password="x",
            role=UserRole.member,
            club_id=club.id,
            is_active=True,
            regular_member_id=regular_member.id,
        )
        db.add(linked_user)
        db.commit()
        db.refresh(linked_user)
        raw_token = issue_refresh_token(db, linked_user)

        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/deactivate",
                            headers=admin_headers)
        assert resp.status_code == 200
        db.refresh(linked_user)
        assert linked_user.is_active is False
        from core.refresh import hash_refresh_token
        token_row = db.query(RefreshToken).filter(
            RefreshToken.token_hash == hash_refresh_token(raw_token)).first()
        assert token_row.revoked_at is not None

    def test_backdates_to_given_date(self, client: TestClient, admin_headers: dict,
                                      regular_member: RegularMember, db: Session):
        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/deactivate",
                            headers=admin_headers, json={"deactivated_at": "2025-01-15"})
        assert resp.status_code == 200
        db.refresh(regular_member)
        assert regular_member.deactivated_at.date().isoformat() == "2025-01-15"

    def test_400_invalid_date_format(self, client: TestClient, admin_headers: dict,
                                      regular_member: RegularMember, db: Session):
        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/deactivate",
                            headers=admin_headers, json={"deactivated_at": "not-a-date"})
        assert resp.status_code == 400
        db.refresh(regular_member)
        assert regular_member.deactivated_at is None

    def test_member_cannot_deactivate(self, client: TestClient, auth_headers: dict,
                                       regular_member: RegularMember):
        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/deactivate",
                            headers=auth_headers)
        assert resp.status_code == 403

    def test_404_unknown_member(self, client: TestClient, admin_headers: dict):
        resp = client.patch("/api/v1/club/regular-members/999999/deactivate",
                            headers=admin_headers)
        assert resp.status_code == 404

    def test_400_guest_cannot_be_deactivated(self, client: TestClient, admin_headers: dict,
                                              regular_member: RegularMember, db: Session):
        regular_member.is_guest = True
        db.commit()
        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/deactivate",
                            headers=admin_headers)
        assert resp.status_code == 400

    def test_400_already_deactivated(self, client: TestClient, admin_headers: dict,
                                      regular_member: RegularMember, db: Session):
        from datetime import datetime, timezone
        regular_member.deactivated_at = datetime.now(timezone.utc)
        db.commit()
        resp = client.patch(f"/api/v1/club/regular-members/{regular_member.id}/deactivate",
                            headers=admin_headers)
        assert resp.status_code == 400


# ---------------------------------------------------------------------------
# POST /club/regular-members/{mid}/purge-penalties-since-deactivation
# ---------------------------------------------------------------------------

class TestPurgePenaltiesSinceDeactivation:
    def test_400_not_deactivated(self, client: TestClient, admin_headers: dict,
                                  regular_member: RegularMember):
        resp = client.post(
            f"/api/v1/club/regular-members/{regular_member.id}/purge-penalties-since-deactivation",
            headers=admin_headers)
        assert resp.status_code == 400

    def test_404_unknown_member(self, client: TestClient, admin_headers: dict):
        resp = client.post(
            "/api/v1/club/regular-members/999999/purge-penalties-since-deactivation",
            headers=admin_headers)
        assert resp.status_code == 404

    def test_member_cannot_purge(self, client: TestClient, auth_headers: dict,
                                  regular_member: RegularMember, db: Session):
        from datetime import datetime, timezone
        regular_member.deactivated_at = datetime.now(timezone.utc)
        db.commit()
        resp = client.post(
            f"/api/v1/club/regular-members/{regular_member.id}/purge-penalties-since-deactivation",
            headers=auth_headers)
        assert resp.status_code == 403

    def test_removes_penalties_after_deactivation_only(self, client: TestClient, admin_headers: dict,
                                                         regular_member: RegularMember, db: Session, club: Club):
        from datetime import datetime, timezone, timedelta
        from models.penalty import PenaltyLog

        deactivated_at = datetime.now(timezone.utc)
        regular_member.deactivated_at = deactivated_at
        db.commit()

        before = Evening(club_id=club.id, date=deactivated_at - timedelta(days=10))
        after = Evening(club_id=club.id, date=deactivated_at + timedelta(days=5))
        db.add_all([before, after])
        db.commit()
        db.refresh(before)
        db.refresh(after)

        before_player = EveningPlayer(evening_id=before.id, name=regular_member.name,
                                      regular_member_id=regular_member.id)
        after_player = EveningPlayer(evening_id=after.id, name=regular_member.name,
                                     regular_member_id=regular_member.id)
        db.add_all([before_player, after_player])
        db.commit()
        db.refresh(before_player)
        db.refresh(after_player)

        kept = PenaltyLog(evening_id=before.id, player_id=before_player.id, player_name=regular_member.name,
                          penalty_type_name="Zu spät", icon="⚠️", amount=1.0, client_timestamp=0)
        removed_player_penalty = PenaltyLog(evening_id=after.id, player_id=after_player.id, player_name=regular_member.name,
                                            penalty_type_name="Zu spät", icon="⚠️", amount=1.0, client_timestamp=0)
        removed_absence = PenaltyLog(evening_id=after.id, player_id=None, regular_member_id=regular_member.id,
                                     player_name=regular_member.name, penalty_type_name="Abwesenheit",
                                     icon="🏠", amount=2.0, client_timestamp=0)
        db.add_all([kept, removed_player_penalty, removed_absence])
        db.commit()

        resp = client.post(
            f"/api/v1/club/regular-members/{regular_member.id}/purge-penalties-since-deactivation",
            headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["removed"] == 2

        db.refresh(kept)
        db.refresh(removed_player_penalty)
        db.refresh(removed_absence)
        assert kept.is_deleted is False
        assert removed_player_penalty.is_deleted is True
        assert removed_absence.is_deleted is True

        # Calling again finds nothing left to remove
        resp2 = client.post(
            f"/api/v1/club/regular-members/{regular_member.id}/purge-penalties-since-deactivation",
            headers=admin_headers)
        assert resp2.json()["removed"] == 0


# ---------------------------------------------------------------------------
# POST /club/treasury-payout
# ---------------------------------------------------------------------------

class TestTreasuryPayout:
    @pytest.fixture()
    def payout_member(self, db: Session, club: Club) -> RegularMember:
        m = RegularMember(club_id=club.id, name="Payout Member", is_active=True)
        db.add(m)
        db.commit()
        db.refresh(m)
        return m

    def test_creates_negative_payment_entries(self, client: TestClient, admin_headers: dict,
                                               payout_member: RegularMember, db: Session, club: Club):
        resp = client.post("/api/v1/club/treasury-payout", headers=admin_headers, json={
            "payouts": [{"regular_member_id": payout_member.id, "amount": 12.50}],
            "note": "Jahresüberschuss",
        })
        assert resp.status_code == 201
        data = resp.json()
        assert data["created"] == 1
        payment = db.query(MemberPayment).filter(
            MemberPayment.club_id == club.id,
            MemberPayment.regular_member_id == payout_member.id,
        ).first()
        assert payment is not None
        assert payment.amount == pytest.approx(-12.50)
        assert payment.note == "Jahresüberschuss"

    def test_skips_zero_amount_entries(self, client: TestClient, admin_headers: dict,
                                        payout_member: RegularMember):
        resp = client.post("/api/v1/club/treasury-payout", headers=admin_headers, json={
            "payouts": [{"regular_member_id": payout_member.id, "amount": 0}],
        })
        assert resp.status_code == 400

    def test_multiple_members(self, client: TestClient, admin_headers: dict,
                               payout_member: RegularMember, db: Session, club: Club):
        m2 = RegularMember(club_id=club.id, name="Payout Member 2", is_active=True)
        db.add(m2)
        db.commit()
        db.refresh(m2)

        resp = client.post("/api/v1/club/treasury-payout", headers=admin_headers, json={
            "payouts": [
                {"regular_member_id": payout_member.id, "amount": 10.0},
                {"regular_member_id": m2.id, "amount": 20.0},
            ],
        })
        assert resp.status_code == 201
        assert resp.json()["created"] == 2

    def test_404_for_unknown_member(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/treasury-payout", headers=admin_headers, json={
            "payouts": [{"regular_member_id": 999999, "amount": 10.0}],
        })
        assert resp.status_code == 404

    def test_member_cannot_payout(self, client: TestClient, auth_headers: dict,
                                   payout_member: RegularMember):
        resp = client.post("/api/v1/club/treasury-payout", headers=auth_headers, json={
            "payouts": [{"regular_member_id": payout_member.id, "amount": 5.0}],
        })
        assert resp.status_code == 403

    def test_unauthenticated_fails(self, client: TestClient, payout_member: RegularMember):
        resp = client.post("/api/v1/club/treasury-payout", json={
            "payouts": [{"regular_member_id": payout_member.id, "amount": 5.0}],
        })
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Club configuration export / import
# ---------------------------------------------------------------------------

class TestExportClubConfig:
    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/config/export")
        assert resp.status_code == 401

    def test_member_cannot_export(self, client: TestClient, auth_headers: dict):
        resp = client.get("/api/v1/club/config/export", headers=auth_headers)
        assert resp.status_code == 403

    def test_plain_admin_cannot_export(self, client: TestClient, admin_headers: dict):
        resp = client.get("/api/v1/club/config/export", headers=admin_headers)
        assert resp.status_code == 403

    def test_export_empty_club(self, client: TestClient, it_admin_headers: dict):
        resp = client.get("/api/v1/club/config/export", headers=it_admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["version"] == 1
        assert data["penalty_types"] == []
        assert data["game_templates"] == []
        assert data["teams"] == []
        assert data["pins"] == []

    def test_export_includes_setup_data(self, client: TestClient, it_admin_headers: dict,
                                         db: Session, club: Club):
        s = ClubSettings(
            club_id=club.id, home_venue="Krone", primary_color="#111111",
            secondary_color="#222222",
            extra={
                "bg_color": "#333333", "guest_penalty_cap": 5.0, "no_cancel_fee": 1.5,
                "pin_penalty": 2.0, "default_evening_time": "20:00",
                "throw_tracking_enabled": False, "audio_callouts_enabled": False,
                "capture_hold_seconds": 3,
                "paypal_me": "https://paypal.me/test",
                "bank_iban": "DE89370400440532013000", "bank_account_holder": "Kegelclub",
                "ical_token": "secret-ical", "scoreboard_token": "secret-tv",
            },
        )
        db.add(s)
        db.add(PenaltyType(club_id=club.id, name="Null", icon="🎳", default_amount=1.0,
                            sound_key="buzzer"))
        db.add(GameTemplate(club_id=club.id, name="Große Hausnummer", winner_type="individual",
                             is_opener=True, default_loser_penalty=1.0, per_point_penalty=0,
                             sort_order=0))
        db.add(ClubTeam(club_id=club.id, name="Team A", sort_order=0))
        db.add(ClubPin(club_id=club.id, name="Vereinsnadel", icon="📌", description="Für Treue"))
        db.commit()

        resp = client.get("/api/v1/club/config/export", headers=it_admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["club_name"] == club.name
        assert data["settings"]["home_venue"] == "Krone"
        assert data["settings"]["bg_color"] == "#333333"
        assert data["settings"]["guest_penalty_cap"] == 5.0
        assert data["settings"]["throw_tracking_enabled"] is False
        assert data["settings"]["capture_hold_seconds"] == 3
        assert "paypal_me" not in data["settings"]
        assert "bank_iban" not in data["settings"]
        assert "bank_account_holder" not in data["settings"]
        assert "ical_token" not in data["settings"]
        assert "scoreboard_token" not in data["settings"]
        assert "logo_url" not in data["settings"]
        assert len(data["penalty_types"]) == 1
        assert data["penalty_types"][0]["name"] == "Null"
        assert data["penalty_types"][0]["sound_key"] == "buzzer"
        assert len(data["game_templates"]) == 1
        assert data["game_templates"][0]["is_opener"] is True
        assert len(data["teams"]) == 1
        assert len(data["pins"]) == 1
        assert data["pins"][0]["name"] == "Vereinsnadel"
        assert data["pins"][0]["description"] == "Für Treue"
        assert "holder_regular_member_id" not in data["pins"][0]

    def test_export_omits_inactive_entries(self, client: TestClient, it_admin_headers: dict,
                                            db: Session, club: Club):
        db.add(PenaltyType(club_id=club.id, name="Inactive", icon="⚠️", default_amount=1.0,
                            is_active=False))
        db.commit()
        resp = client.get("/api/v1/club/config/export", headers=it_admin_headers)
        assert resp.status_code == 200
        assert resp.json()["penalty_types"] == []


class TestImportClubConfig:
    def _bundle(self, **overrides):
        base = {
            "version": 1,
            "settings": {"home_venue": "Neue Halle", "guest_penalty_cap": 3.0},
            "penalty_types": [{"icon": "🎳", "name": "Null", "default_amount": 1.0, "sort_order": 0,
                               "sound_key": "buzzer"}],
            "game_templates": [{"name": "Fass", "winner_type": "individual",
                                "default_loser_penalty": 0.5, "per_point_penalty": 0, "sort_order": 0}],
            "teams": [{"name": "Team A", "sort_order": 0}],
            "pins": [{"name": "Vereinsnadel", "icon": "📌"}],
        }
        base.update(overrides)
        return base

    def test_requires_auth(self, client: TestClient):
        resp = client.post("/api/v1/club/config/import", json=self._bundle())
        assert resp.status_code == 401

    def test_member_cannot_import(self, client: TestClient, auth_headers: dict):
        resp = client.post("/api/v1/club/config/import", headers=auth_headers, json=self._bundle())
        assert resp.status_code == 403

    def test_plain_admin_cannot_import(self, client: TestClient, admin_headers: dict):
        resp = client.post("/api/v1/club/config/import", headers=admin_headers, json=self._bundle())
        assert resp.status_code == 403

    def test_import_rejects_out_of_range_capture_hold_seconds(
            self, client: TestClient, it_admin_headers: dict):
        for bad in (0, 1, 16, True):
            bundle = self._bundle(settings={"home_venue": "Neue Halle", "capture_hold_seconds": bad})
            resp = client.post("/api/v1/club/config/import", headers=it_admin_headers, json=bundle)
            assert resp.status_code == 400

    def test_import_creates_setup_data(self, client: TestClient, it_admin_headers: dict,
                                        db: Session, club: Club):
        resp = client.post("/api/v1/club/config/import", headers=it_admin_headers, json=self._bundle())
        assert resp.status_code == 200
        assert resp.json() == {"ok": True, "penalty_types": 1, "game_templates": 1, "teams": 1, "pins": 1}

        pts = db.query(PenaltyType).filter(
            PenaltyType.club_id == club.id, PenaltyType.is_active == True).all()
        assert len(pts) == 1
        assert pts[0].name == "Null"
        assert pts[0].sound_key == "buzzer"

        gts = db.query(GameTemplate).filter(
            GameTemplate.club_id == club.id, GameTemplate.is_active == True).all()
        assert len(gts) == 1
        assert gts[0].name == "Fass"

        teams = db.query(ClubTeam).filter(
            ClubTeam.club_id == club.id, ClubTeam.is_active == True).all()
        assert len(teams) == 1

        pins = db.query(ClubPin).filter(ClubPin.club_id == club.id).all()
        assert len(pins) == 1
        assert pins[0].name == "Vereinsnadel"

        s = db.query(ClubSettings).filter(ClubSettings.club_id == club.id).first()
        assert s.home_venue == "Neue Halle"
        assert (s.extra or {}).get("guest_penalty_cap") == 3.0

    def test_import_replaces_existing_setup_data(self, client: TestClient, it_admin_headers: dict,
                                                  db: Session, club: Club):
        old_pt = PenaltyType(club_id=club.id, name="Old", icon="⚠️", default_amount=0.5)
        old_gt = GameTemplate(club_id=club.id, name="Old Game", winner_type="individual",
                              default_loser_penalty=0, per_point_penalty=0)
        old_team = ClubTeam(club_id=club.id, name="Old Team")
        old_pin = ClubPin(club_id=club.id, name="Old Pin")
        db.add_all([old_pt, old_gt, old_team, old_pin])
        db.commit()
        old_pt_id, old_gt_id, old_team_id = old_pt.id, old_gt.id, old_team.id

        resp = client.post("/api/v1/club/config/import", headers=it_admin_headers, json=self._bundle())
        assert resp.status_code == 200

        db.expire_all()
        assert db.query(PenaltyType).filter(PenaltyType.id == old_pt_id).first().is_active is False
        assert db.query(GameTemplate).filter(GameTemplate.id == old_gt_id).first().is_active is False
        assert db.query(ClubTeam).filter(ClubTeam.id == old_team_id).first().is_active is False
        assert db.query(ClubPin).filter(
            ClubPin.club_id == club.id, ClubPin.name == "Old Pin").first() is None

        active_pts = db.query(PenaltyType).filter(
            PenaltyType.club_id == club.id, PenaltyType.is_active == True).all()
        assert len(active_pts) == 1
        assert active_pts[0].name == "Null"

    def test_import_preserves_secret_tokens(self, client: TestClient, it_admin_headers: dict,
                                             db: Session, club: Club):
        s = ClubSettings(club_id=club.id, extra={"ical_token": "keep-me"})
        db.add(s)
        db.commit()
        resp = client.post("/api/v1/club/config/import", headers=it_admin_headers, json=self._bundle())
        assert resp.status_code == 200
        db.expire_all()
        s2 = db.query(ClubSettings).filter(ClubSettings.club_id == club.id).first()
        assert s2.extra.get("ical_token") == "keep-me"

    def test_import_rejects_unsupported_version(self, client: TestClient, it_admin_headers: dict):
        resp = client.post("/api/v1/club/config/import", headers=it_admin_headers,
                           json=self._bundle(version=999))
        assert resp.status_code == 400

    def test_import_drops_unknown_sound_key(self, client: TestClient, it_admin_headers: dict,
                                             db: Session, club: Club):
        bundle = self._bundle(penalty_types=[{"icon": "⚠️", "name": "X", "default_amount": 1.0,
                                              "sort_order": 0, "sound_key": "not-real"}])
        resp = client.post("/api/v1/club/config/import", headers=it_admin_headers, json=bundle)
        assert resp.status_code == 200
        pt = db.query(PenaltyType).filter(
            PenaltyType.club_id == club.id, PenaltyType.is_active == True).first()
        assert pt.sound_key is None

    def test_import_tolerates_legacy_sort_order_field(self, client: TestClient, it_admin_headers: dict,
                                                       db: Session, club: Club):
        # Bundles exported before 056 carry a per-penalty sort_order; they must still import.
        bundle = self._bundle(penalty_types=[{"icon": "⚠️", "name": "Alt", "default_amount": 1.0,
                                              "sort_order": 99, "sound_key": None}])
        resp = client.post("/api/v1/club/config/import", headers=it_admin_headers, json=bundle)
        assert resp.status_code == 200
        pt = db.query(PenaltyType).filter(
            PenaltyType.club_id == club.id, PenaltyType.is_active == True).first()
        assert pt.name == "Alt"

    def test_import_empty_bundle_deactivates_everything(self, client: TestClient, it_admin_headers: dict,
                                                          db: Session, club: Club):
        db.add(PenaltyType(club_id=club.id, name="Old", icon="⚠️", default_amount=0.5))
        db.commit()
        resp = client.post("/api/v1/club/config/import", headers=it_admin_headers, json=self._bundle(
            penalty_types=[], game_templates=[], teams=[], pins=[],
        ))
        assert resp.status_code == 200
        assert resp.json() == {"ok": True, "penalty_types": 0, "game_templates": 0, "teams": 0, "pins": 0}
        active_pts = db.query(PenaltyType).filter(
            PenaltyType.club_id == club.id, PenaltyType.is_active == True).all()
        assert active_pts == []
