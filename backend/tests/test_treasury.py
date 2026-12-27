"""Tests for treasury endpoints — member balances, payments, expenses, payment requests."""
import time
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from core.security import create_access_token, get_password_hash
from models.club import Club, ClubSettings
from models.user import User, UserRole
from models.evening import RegularMember, Evening, EveningPlayer
from models.payment import MemberPayment, ClubExpense, PaymentRequest
from models.penalty import PenaltyLog, PenaltyMode


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def admin_user(db, club):
    u = User(
        email="treasuryadmin@test.de",
        name="Treasury Admin",
        username="treasuryadmin",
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


@pytest.fixture()
def regular_member(db, club):
    m = RegularMember(club_id=club.id, name="Max Mustermann", nickname="Max")
    db.add(m)
    db.commit()
    db.refresh(m)
    yield m


@pytest.fixture()
def member_user(db, club, regular_member):
    """A club member linked to a regular_member (required for PaymentRequests)."""
    u = User(
        email="member_linked@test.de",
        name="Linked Member",
        username="linkedmember",
        hashed_password=get_password_hash("pass"),
        role=UserRole.member,
        club_id=club.id,
        is_active=True,
        regular_member_id=regular_member.id,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u


@pytest.fixture()
def member_headers(member_user):
    token = create_access_token({"sub": str(member_user.id)})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def cleanup(db, club):
    yield
    evening_ids = [e.id for e in db.query(Evening).filter(Evening.club_id == club.id).all()]
    if evening_ids:
        db.query(PenaltyLog).filter(PenaltyLog.evening_id.in_(evening_ids)).delete(synchronize_session=False)
        db.query(EveningPlayer).filter(EveningPlayer.evening_id.in_(evening_ids)).delete(synchronize_session=False)
        db.query(Evening).filter(Evening.id.in_(evening_ids)).delete(synchronize_session=False)
    db.query(PaymentRequest).filter(PaymentRequest.club_id == club.id).delete(synchronize_session=False)
    db.query(MemberPayment).filter(MemberPayment.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubExpense).filter(ClubExpense.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    db.query(User).filter(User.email == "member_linked@test.de").delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.commit()


# ---------------------------------------------------------------------------
# GET /api/v1/club/member-balances
# ---------------------------------------------------------------------------

class TestMemberBalances:
    def test_returns_empty_list_when_no_members(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/club/member-balances", headers=auth_headers)
        assert resp.status_code == 200
        # user fixture has no regular_member linked — only non-guest regular members appear
        assert isinstance(resp.json(), list)

    def test_returns_member_with_zero_balance(self, client: TestClient, regular_member, user, auth_headers):
        resp = client.get("/api/v1/club/member-balances", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        member_data = next((m for m in data if m["regular_member_id"] == regular_member.id), None)
        assert member_data is not None
        assert member_data["balance"] == 0.0
        assert member_data["penalty_total"] == 0.0
        assert member_data["payments_total"] == 0.0

    def test_balance_reflects_payment(self, client: TestClient, db, club, regular_member, admin_user, admin_headers, user, auth_headers):
        payment = MemberPayment(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=10.0,
            created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.get("/api/v1/club/member-balances", headers=auth_headers)
        member_data = next(m for m in resp.json() if m["regular_member_id"] == regular_member.id)
        assert member_data["payments_total"] == 10.0
        assert member_data["balance"] == 10.0

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/member-balances")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# GET /api/v1/club/member-payments — the cash book's payments
# ---------------------------------------------------------------------------

class TestCashBookPayments:
    @pytest.mark.parametrize("nickname", ["Kugelblitz", None])
    def test_names_the_member_as_the_app_shows_them(
        self, client: TestClient, db, club, admin_user, regular_member, auth_headers, nickname,
    ):
        regular_member.nickname = nickname
        db.add(MemberPayment(club_id=club.id, regular_member_id=regular_member.id, amount=4.0,
                             created_by=admin_user.id))
        db.commit()

        resp = client.get("/api/v1/club/member-payments", headers=auth_headers)

        assert resp.status_code == 200
        assert [row["member_name"] for row in resp.json()] == [nickname or regular_member.name]


# ---------------------------------------------------------------------------
# POST /api/v1/club/member-payments — record payment (admin only)
# ---------------------------------------------------------------------------

class TestCreateMemberPayment:
    def test_admin_can_record_payment(self, client: TestClient, db, regular_member, admin_headers):
        resp = client.post("/api/v1/club/member-payments", json={
            "regular_member_id": regular_member.id,
            "amount": 5.50,
            "note": "Barzahlung",
        }, headers=admin_headers)
        assert resp.status_code == 201
        data = resp.json()
        assert data["amount"] == 5.50
        assert data["note"] == "Barzahlung"

    def test_admin_can_backdate_payment(self, client: TestClient, regular_member, admin_headers):
        resp = client.post("/api/v1/club/member-payments", json={
            "regular_member_id": regular_member.id,
            "amount": 5.50,
            "date": "2026-07-01",
        }, headers=admin_headers)
        assert resp.status_code == 201
        assert resp.json()["date"] == "2026-07-01"

    def test_invalid_date_returns_400(self, client: TestClient, regular_member, admin_headers):
        resp = client.post("/api/v1/club/member-payments", json={
            "regular_member_id": regular_member.id,
            "amount": 5.0,
            "date": "kein-datum",
        }, headers=admin_headers)
        assert resp.status_code == 400

    def test_member_cannot_record_payment(self, client: TestClient, regular_member, auth_headers):
        resp = client.post("/api/v1/club/member-payments", json={
            "regular_member_id": regular_member.id,
            "amount": 5.0,
        }, headers=auth_headers)
        assert resp.status_code == 403

    def test_nonexistent_member_returns_404(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/club/member-payments", json={
            "regular_member_id": 999999,
            "amount": 5.0,
        }, headers=admin_headers)
        assert resp.status_code == 404

    def test_zero_amount_returns_400(self, client: TestClient, regular_member, admin_headers):
        resp = client.post("/api/v1/club/member-payments", json={
            "regular_member_id": regular_member.id,
            "amount": 0,
        }, headers=admin_headers)
        assert resp.status_code == 400

    def test_requires_auth(self, client: TestClient, regular_member):
        resp = client.post("/api/v1/club/member-payments", json={
            "regular_member_id": regular_member.id,
            "amount": 5.0,
        })
        assert resp.status_code == 401

    def test_idempotency_key_prevents_duplicate(self, client: TestClient, db, regular_member, admin_headers):
        payload = {
            "regular_member_id": regular_member.id,
            "amount": 9.0,
            "idempotency_key": "test-key-abc",
        }
        first = client.post("/api/v1/club/member-payments", json=payload, headers=admin_headers)
        second = client.post("/api/v1/club/member-payments", json=payload, headers=admin_headers)
        assert first.status_code == 201
        assert second.status_code == 201
        assert first.json()["id"] == second.json()["id"]
        assert db.query(MemberPayment).filter(
            MemberPayment.regular_member_id == regular_member.id,
            MemberPayment.idempotency_key == "test-key-abc",
        ).count() == 1


class TestPaymentWriteoff:
    URL = "/api/v1/club/member-payments"

    def test_writeoff_settles_balance_but_is_not_cash(self, client: TestClient, db, club, regular_member,
                                                      admin_headers, auth_headers):
        resp = client.post(self.URL, json={
            "regular_member_id": regular_member.id, "amount": 12.5, "note": "Austritt", "is_writeoff": True,
        }, headers=admin_headers)
        assert resp.status_code == 201
        assert resp.json()["is_writeoff"] is True
        row = next(m for m in client.get("/api/v1/club/member-balances", headers=auth_headers).json()
                   if m["regular_member_id"] == regular_member.id)
        # Counts towards the balance, but is reported separately so cash maths can subtract it.
        assert row["payments_total"] == 12.5
        assert row["writeoff_total"] == 12.5

    def test_normal_payment_is_not_a_writeoff(self, client: TestClient, regular_member, admin_headers, auth_headers):
        client.post(self.URL, json={"regular_member_id": regular_member.id, "amount": 7.0}, headers=admin_headers)
        row = next(m for m in client.get("/api/v1/club/member-balances", headers=auth_headers).json()
                   if m["regular_member_id"] == regular_member.id)
        assert row["writeoff_total"] == 0.0

    def test_negative_writeoff_rejected(self, client: TestClient, regular_member, admin_headers):
        resp = client.post(self.URL, json={
            "regular_member_id": regular_member.id, "amount": -5.0, "is_writeoff": True,
        }, headers=admin_headers)
        assert resp.status_code == 400

    def test_listings_expose_flag(self, client: TestClient, regular_member, admin_headers):
        client.post(self.URL, json={"regular_member_id": regular_member.id, "amount": 3.0, "is_writeoff": True},
                    headers=admin_headers)
        allp = client.get(self.URL, headers=admin_headers).json()
        assert allp[0]["is_writeoff"] is True
        per = client.get(f"{self.URL}/{regular_member.id}", headers=admin_headers).json()
        assert per[0]["is_writeoff"] is True


class TestPaymentAsClubExpense:
    URL = "/api/v1/club/member-payments"

    def _create(self, client, member, headers, **kw):
        body = {"regular_member_id": member.id, "amount": 30, "note": "Bahn", **kw}
        return client.post(self.URL, json=body, headers=headers)

    def test_creates_linked_expense(self, client, db, club, regular_member, admin_headers):
        resp = self._create(client, regular_member, admin_headers, as_club_expense=True)
        assert resp.status_code == 201
        pay = db.query(MemberPayment).filter(MemberPayment.id == resp.json()["id"]).one()
        exp = db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one()
        assert pay.transfer_group_id and pay.transfer_group_id == exp.transfer_group_id
        assert exp.amount == 30 and exp.description == "Bahn"

    def test_plain_deposit_creates_no_expense(self, client, db, club, regular_member, admin_headers):
        assert self._create(client, regular_member, admin_headers).status_code == 201
        assert db.query(ClubExpense).filter(ClubExpense.club_id == club.id).count() == 0

    def test_requires_positive_amount_and_note(self, client, regular_member, admin_headers):
        assert self._create(client, regular_member, admin_headers, as_club_expense=True, amount=-5).status_code == 400
        assert self._create(client, regular_member, admin_headers, as_club_expense=True, note="").status_code == 400

    def test_edit_payment_syncs_expense(self, client, db, club, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers, as_club_expense=True).json()["id"]
        r = client.patch(f"{self.URL}/{pid}", json={"amount": 25}, headers=admin_headers)
        assert r.status_code == 200
        assert db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one().amount == 25

    def test_edit_expense_syncs_payment(self, client, db, club, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers, as_club_expense=True).json()["id"]
        eid = db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one().id
        assert client.patch(f"/api/v1/club/expenses/{eid}", json={"amount": 20}, headers=admin_headers).status_code == 200
        db.expire_all()
        assert db.query(MemberPayment).filter(MemberPayment.id == pid).one().amount == 20

    def test_delete_payment_deletes_expense(self, client, db, club, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers, as_club_expense=True).json()["id"]
        assert client.delete(f"{self.URL}/{pid}", headers=admin_headers).status_code == 204
        db.expire_all()
        assert db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one().is_deleted is True

    def test_delete_expense_deletes_payment(self, client, db, club, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers, as_club_expense=True).json()["id"]
        eid = db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one().id
        assert client.delete(f"/api/v1/club/expenses/{eid}", headers=admin_headers).status_code == 204
        db.expire_all()
        assert db.query(MemberPayment).filter(MemberPayment.id == pid).one().is_deleted is True

    def test_edit_can_turn_deposit_into_expense(self, client, db, club, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers).json()["id"]
        r = client.patch(f"{self.URL}/{pid}", json={"as_club_expense": True}, headers=admin_headers)
        assert r.status_code == 200 and r.json()["club_expense"] is True
        exp = db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one()
        assert exp.amount == 30 and exp.description == "Bahn" and exp.transfer_group_id
        listed = client.get(self.URL, headers=admin_headers).json()
        assert listed[0]["club_expense"] is True

    def test_edit_can_drop_expense(self, client, db, club, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers, as_club_expense=True).json()["id"]
        r = client.patch(f"{self.URL}/{pid}", json={"as_club_expense": False}, headers=admin_headers)
        assert r.status_code == 200 and r.json()["club_expense"] is False
        db.expire_all()
        assert db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one().is_deleted is True
        assert client.get(self.URL, headers=admin_headers).json()[0]["club_expense"] is False

    def test_edit_to_expense_rejects_withdrawal(self, client, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers, amount=-5).json()["id"]
        r = client.patch(f"{self.URL}/{pid}", json={"as_club_expense": True}, headers=admin_headers)
        assert r.status_code == 400


class TestPaymentAsClubIncome:
    """An entry fee: the member owes it, the club has earned it."""
    URL = "/api/v1/club/member-payments"

    def _create(self, client, member, headers, **kw):
        body = {"regular_member_id": member.id, "amount": -100, "note": "Eintrittsbeitrag", "as_club_income": True, **kw}
        return client.post(self.URL, json=body, headers=headers)

    def _booked_cash(self, client, headers):
        """The money that has to be there by the books."""
        paid = sum(p["amount"] for p in client.get(self.URL, headers=headers).json())
        return paid - sum(e["amount"] for e in client.get("/api/v1/club/expenses", headers=headers).json())

    def test_charging_moves_no_cash_and_paying_does(self, client, regular_member, admin_headers):
        assert self._create(client, regular_member, admin_headers).status_code == 201
        assert self._booked_cash(client, admin_headers) == 0
        client.post(self.URL, headers=admin_headers, json={"regular_member_id": regular_member.id, "amount": 100})
        assert self._booked_cash(client, admin_headers) == 100
        balances = client.get("/api/v1/club/member-balances", headers=admin_headers).json()
        assert next(b for b in balances if b["regular_member_id"] == regular_member.id)["balance"] == 0

    def test_income_is_linked_and_names_the_member(self, client, db, club, regular_member, admin_headers):
        self._create(client, regular_member, admin_headers)
        income = db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one()
        name = regular_member.nickname or regular_member.name
        assert (income.amount, income.description) == (-100, f"Eintrittsbeitrag {name}")

    def test_edit_keeps_the_link(self, client, db, club, regular_member, admin_headers):
        """The edit sheet sends as_club_expense=false for every withdrawal."""
        pid = self._create(client, regular_member, admin_headers).json()["id"]
        r = client.patch(f"{self.URL}/{pid}", headers=admin_headers,
                         json={"amount": -80, "note": "Eintrittsbeitrag", "as_club_expense": False})
        assert r.status_code == 200
        db.expire_all()
        income = db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one()
        assert (income.amount, income.is_deleted) == (-80, False)
        assert self._booked_cash(client, admin_headers) == 0

    def test_delete_removes_both(self, client, db, club, regular_member, admin_headers):
        pid = self._create(client, regular_member, admin_headers).json()["id"]
        assert client.delete(f"{self.URL}/{pid}", headers=admin_headers).status_code == 204
        db.expire_all()
        assert db.query(ClubExpense).filter(ClubExpense.club_id == club.id).one().is_deleted is True

    def test_validation(self, client, regular_member, admin_headers, auth_headers):
        assert self._create(client, regular_member, admin_headers, amount=100).status_code == 400
        assert self._create(client, regular_member, admin_headers, note="").status_code == 400
        assert self._create(client, regular_member, auth_headers).status_code == 403


# ---------------------------------------------------------------------------
# GET /api/v1/club/member-payments/{mid} — list payments for a member
# ---------------------------------------------------------------------------

class TestListMemberPayments:
    def test_returns_empty_list(self, client: TestClient, regular_member, auth_headers):
        resp = client.get(f"/api/v1/club/member-payments/{regular_member.id}", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_returns_created_payment(self, client: TestClient, db, club, regular_member, admin_user, admin_headers, auth_headers):
        payment = MemberPayment(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=7.0,
            note="Test",
            created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.get(f"/api/v1/club/member-payments/{regular_member.id}", headers=auth_headers)
        data = resp.json()
        assert len(data) == 1
        assert data[0]["amount"] == 7.0

    def test_nonexistent_member_returns_404(self, client: TestClient, auth_headers):
        resp = client.get("/api/v1/club/member-payments/999999", headers=auth_headers)
        assert resp.status_code == 404

    def test_requires_auth(self, client: TestClient, regular_member):
        resp = client.get(f"/api/v1/club/member-payments/{regular_member.id}")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# GET /api/v1/club/member-penalties/{mid}
# ---------------------------------------------------------------------------

class TestMemberPenalties:
    def test_returns_empty_list(self, client: TestClient, regular_member, auth_headers):
        resp = client.get(f"/api/v1/club/member-penalties/{regular_member.id}", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_returns_player_absence_and_excludes_deleted(
        self, client: TestClient, db, club, regular_member, admin_user, auth_headers,
    ):
        evening = Evening(club_id=club.id, date=datetime(2024, 3, 1, tzinfo=timezone.utc))
        db.add(evening)
        db.commit()
        db.refresh(evening)
        ep = EveningPlayer(evening_id=evening.id, regular_member_id=regular_member.id, name=regular_member.name)
        db.add(ep)
        db.commit()
        db.refresh(ep)

        euro_log = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=regular_member.name,
            penalty_type_name="Verspätet", icon="⏰", amount=2.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(),
        )
        count_log = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=regular_member.name,
            penalty_type_name="Null", icon="🎳", amount=3, mode=PenaltyMode.count, unit_amount=0.5,
            created_by=admin_user.id, client_timestamp=time.time(),
        )
        absence_log = PenaltyLog(
            evening_id=evening.id, player_id=None, regular_member_id=regular_member.id,
            player_name=regular_member.name, penalty_type_name="Abwesenheit", icon="🚫",
            amount=5.0, mode=PenaltyMode.euro, created_by=admin_user.id, client_timestamp=time.time(),
        )
        deleted_log = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=regular_member.name,
            penalty_type_name="Gelöscht", amount=99.0, mode=PenaltyMode.euro,
            is_deleted=True, created_by=admin_user.id, client_timestamp=time.time(),
        )
        db.add_all([euro_log, count_log, absence_log, deleted_log])
        db.commit()

        resp = client.get(f"/api/v1/club/member-penalties/{regular_member.id}", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) == 3
        assert [row["amount"] for row in data] == [2.0, 1.5, 5.0]
        assert [row["is_absence"] for row in data] == [False, False, True]
        assert data[0]["evening_id"] == evening.id
        assert data[0]["evening_date"] == evening.date.isoformat()
        assert data[2]["penalty_type_name"] == "Abwesenheit"

    def test_guest_penalties_capped_per_evening_and_exclude_absence(
        self, client: TestClient, db, club, admin_user, auth_headers,
    ):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        db.commit()

        guest = RegularMember(club_id=club.id, name="Guest One", nickname="Guesty", is_guest=True)
        db.add(guest)
        db.commit()
        db.refresh(guest)

        evening = Evening(club_id=club.id, date=datetime(2024, 4, 1, tzinfo=timezone.utc))
        db.add(evening)
        db.commit()
        db.refresh(evening)
        ep = EveningPlayer(evening_id=evening.id, regular_member_id=guest.id, name=guest.name)
        db.add(ep)
        db.commit()
        db.refresh(ep)

        t0 = datetime(2024, 4, 1, 10, 0, tzinfo=timezone.utc)
        t1 = datetime(2024, 4, 1, 11, 0, tzinfo=timezone.utc)
        t2 = datetime(2024, 4, 1, 12, 0, tzinfo=timezone.utc)
        p1 = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=guest.name,
            penalty_type_name="Erste", icon="🎳", amount=3.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(), created_at=t0,
        )
        p2 = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=guest.name,
            penalty_type_name="Zweite", icon="🎳", amount=4.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(), created_at=t1,
        )
        absence = PenaltyLog(
            evening_id=evening.id, player_id=None, regular_member_id=guest.id,
            player_name=guest.name, penalty_type_name="Abwesenheit", icon="🚫",
            amount=9.0, mode=PenaltyMode.euro, created_by=admin_user.id,
            client_timestamp=time.time(), created_at=t2,
        )
        db.add_all([p1, p2, absence])
        db.commit()

        resp = client.get(f"/api/v1/club/member-penalties/{guest.id}", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        # Raw sum 3 + 4 = 7 → capped at 5 per evening: marginal contributions 3.0 then 2.0.
        # The absence penalty is excluded for guests (mirrors get_guest_balances).
        assert [row["amount"] for row in data] == [3.0, 2.0]
        assert all(row["is_absence"] is False for row in data)
        assert sum(row["amount"] for row in data) == 5.0

    def test_nonexistent_member_returns_404(self, client: TestClient, auth_headers):
        resp = client.get("/api/v1/club/member-penalties/999999", headers=auth_headers)
        assert resp.status_code == 404

    def test_requires_auth(self, client: TestClient, regular_member):
        resp = client.get(f"/api/v1/club/member-penalties/{regular_member.id}")
        assert resp.status_code == 401

    def test_member_from_other_club_returns_404(self, client: TestClient, db, auth_headers):
        other_club = Club(name="Other Club", slug="other-club-penalties")
        db.add(other_club)
        db.commit()
        db.refresh(other_club)
        other_member = RegularMember(club_id=other_club.id, name="Stranger", nickname="Stranger")
        db.add(other_member)
        db.commit()
        db.refresh(other_member)

        resp = client.get(f"/api/v1/club/member-penalties/{other_member.id}", headers=auth_headers)
        assert resp.status_code == 404

        db.query(RegularMember).filter(RegularMember.id == other_member.id).delete(synchronize_session=False)
        db.query(Club).filter(Club.id == other_club.id).delete(synchronize_session=False)
        db.commit()


# ---------------------------------------------------------------------------
# GET /api/v1/club/treasury-debt-timeline
# ---------------------------------------------------------------------------

class TestTreasuryDebtTimeline:
    def test_returns_empty_list_when_no_members(self, client: TestClient, auth_headers):
        resp = client.get("/api/v1/club/treasury-debt-timeline", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_member_payment_and_penalty_produce_checkpoints(
        self, client: TestClient, db, club, regular_member, admin_user, auth_headers,
    ):
        evening = Evening(club_id=club.id, date=datetime(2024, 5, 1, tzinfo=timezone.utc))
        db.add(evening)
        db.commit()
        db.refresh(evening)
        ep = EveningPlayer(evening_id=evening.id, regular_member_id=regular_member.id, name=regular_member.name)
        db.add(ep)
        db.commit()
        db.refresh(ep)

        t0 = datetime(2024, 5, 1, 10, 0, tzinfo=timezone.utc)
        t1 = datetime(2024, 5, 2, 10, 0, tzinfo=timezone.utc)
        t2 = datetime(2024, 5, 3, 10, 0, tzinfo=timezone.utc)

        penalty = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=regular_member.name,
            penalty_type_name="Verspätet", icon="⏰", amount=10.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(), created_at=t0,
        )
        deleted_penalty = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=regular_member.name,
            penalty_type_name="Gelöscht", amount=99.0, mode=PenaltyMode.euro,
            is_deleted=True, created_by=admin_user.id, client_timestamp=time.time(), created_at=t1,
        )
        db.add_all([penalty, deleted_penalty])
        db.commit()

        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=4.0,
            created_by=admin_user.id, created_at=t2,
        )
        db.add(payment)
        db.commit()

        resp = client.get("/api/v1/club/treasury-debt-timeline", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert [row["total_debt"] for row in data] == [10.0, 6.0]
        assert data[0]["ts"] < data[1]["ts"]
        # Each checkpoint is attributed to the member whose outstanding debt moved, so the
        # club-scope overlay points can be labeled player-specific on the balance-history graph.
        assert all(row["member_id"] == regular_member.id for row in data)
        expected_name = regular_member.nickname or regular_member.name
        assert all(row["member_name"] == expected_name for row in data)

    def test_guest_penalty_capped_per_evening(
        self, client: TestClient, db, club, admin_user, auth_headers,
    ):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        db.commit()

        guest = RegularMember(club_id=club.id, name="Guest One", nickname="Guesty", is_guest=True)
        db.add(guest)
        db.commit()
        db.refresh(guest)

        evening = Evening(club_id=club.id, date=datetime(2024, 6, 1, tzinfo=timezone.utc))
        db.add(evening)
        db.commit()
        db.refresh(evening)
        ep = EveningPlayer(evening_id=evening.id, regular_member_id=guest.id, name=guest.name)
        db.add(ep)
        db.commit()
        db.refresh(ep)

        t0 = datetime(2024, 6, 1, 10, 0, tzinfo=timezone.utc)
        t1 = datetime(2024, 6, 1, 11, 0, tzinfo=timezone.utc)
        p1 = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=guest.name,
            penalty_type_name="Null", icon="🎳", amount=3.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(), created_at=t0,
        )
        p2 = PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=guest.name,
            penalty_type_name="Bockwurf", icon="🎳", amount=4.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(), created_at=t1,
        )
        db.add_all([p1, p2])
        db.commit()

        resp = client.get("/api/v1/club/treasury-debt-timeline", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        # Raw sum would be 7.0 — capped at the club's guest_penalty_cap of 5.0.
        assert data[-1]["total_debt"] == 5.0

    def test_evening_entered_after_new_year_counts_in_its_own_year(
        self, client: TestClient, db, club, regular_member, admin_user, auth_headers,
    ):
        evening = Evening(club_id=club.id, date=datetime(2023, 12, 20, tzinfo=timezone.utc))
        db.add(evening)
        db.commit()
        db.refresh(evening)
        ep = EveningPlayer(evening_id=evening.id, regular_member_id=regular_member.id, name=regular_member.name)
        db.add(ep)
        db.commit()
        db.refresh(ep)
        db.add(PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=regular_member.name,
            penalty_type_name="Null", icon="🎳", amount=3.0, mode=PenaltyMode.euro, created_by=admin_user.id,
            client_timestamp=time.time(), created_at=datetime(2024, 1, 5, tzinfo=timezone.utc),
        ))
        db.commit()

        data = client.get("/api/v1/club/treasury-debt-timeline", headers=auth_headers).json()
        assert [(row["ts"][:10], row["total_debt"]) for row in data] == [("2023-12-20", 3.0)]

    def test_tracks_member_credit_and_uses_backdated_payment_date(
        self, client: TestClient, db, club, regular_member, admin_user, auth_headers,
    ):
        from datetime import date
        evening = Evening(club_id=club.id, date=datetime(2024, 5, 10, tzinfo=timezone.utc))
        db.add(evening)
        db.commit()
        db.refresh(evening)
        ep = EveningPlayer(evening_id=evening.id, regular_member_id=regular_member.id, name=regular_member.name)
        db.add(ep)
        db.commit()
        db.refresh(ep)

        # Backdated prepayment on May 1 (even though created_at is later), followed by penalty on May 10.
        db.add(MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=50.0,
            date=date(2024, 5, 1), created_by=admin_user.id,
            created_at=datetime(2024, 6, 1, 10, 0, tzinfo=timezone.utc),
        ))
        db.add(PenaltyLog(
            evening_id=evening.id, player_id=ep.id, player_name=regular_member.name,
            penalty_type_name="Verspätet", icon="⏰", amount=20.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(),
            created_at=datetime(2024, 5, 10, 20, 0, tzinfo=timezone.utc),
        ))
        db.commit()

        resp = client.get("/api/v1/club/treasury-debt-timeline", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert [(row["ts"][:10], row["total_credit"], row["total_debt"]) for row in data] == [
            ("2024-05-01", 50.0, 0.0),
            ("2024-05-10", 30.0, 0.0),
        ]

    def test_excludes_guest_and_inactive_member_from_total_credit(
        self, client: TestClient, db, club, admin_user, auth_headers,
    ):
        guest = RegularMember(club_id=club.id, name="Gast", is_active=True, is_guest=True)
        inactive = RegularMember(club_id=club.id, name="Inaktiv", is_active=False, is_guest=False)
        db.add_all([guest, inactive])
        db.commit()
        db.refresh(guest)
        db.refresh(inactive)

        db.add_all([
            MemberPayment(club_id=club.id, regular_member_id=guest.id, amount=25.0,
                          created_by=admin_user.id, created_at=datetime(2024, 5, 1, tzinfo=timezone.utc)),
            MemberPayment(club_id=club.id, regular_member_id=inactive.id, amount=40.0,
                          created_by=admin_user.id, created_at=datetime(2024, 5, 2, tzinfo=timezone.utc)),
        ])
        db.commit()

        resp = client.get("/api/v1/club/treasury-debt-timeline", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_requires_auth(self, client: TestClient, regular_member):
        resp = client.get("/api/v1/club/treasury-debt-timeline")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# DELETE /api/v1/club/member-payments/{pid}
# ---------------------------------------------------------------------------

class TestDeleteMemberPayment:
    def test_admin_can_delete_payment(self, client: TestClient, db, club, regular_member, admin_user, admin_headers):
        payment = MemberPayment(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=3.0,
            created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.delete(f"/api/v1/club/member-payments/{payment.id}?reason=Tippfehler", headers=admin_headers)
        assert resp.status_code == 204
        db.expire_all()
        deleted = db.query(MemberPayment).filter(MemberPayment.id == payment.id).first()
        assert deleted is not None  # soft-deleted, not gone
        assert deleted.is_deleted is True
        assert deleted.deleted_by == admin_user.id
        assert deleted.delete_reason == "Tippfehler"
        assert deleted.deleted_at is not None

    def test_deleted_payment_excluded_from_list_and_balance(
        self, client: TestClient, db, club, regular_member, admin_user, admin_headers, user, auth_headers,
    ):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=6.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        client.delete(f"/api/v1/club/member-payments/{payment.id}", headers=admin_headers)

        listed = client.get(f"/api/v1/club/member-payments/{regular_member.id}", headers=auth_headers)
        assert listed.json() == []

        balances = client.get("/api/v1/club/member-balances", headers=auth_headers)
        member_data = next(m for m in balances.json() if m["regular_member_id"] == regular_member.id)
        assert member_data["payments_total"] == 0.0

    def test_deleting_payment_notifies_member(
        self, client: TestClient, db, club, regular_member, admin_user, admin_headers, member_user,
    ):
        from models.push import NotificationLog
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=4.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.delete(f"/api/v1/club/member-payments/{payment.id}", headers=admin_headers)
        assert resp.status_code == 204
        log = db.query(NotificationLog).filter(
            NotificationLog.user_id == member_user.id,
            NotificationLog.title.contains("storniert"),
        ).first()
        assert log is not None

    def test_member_cannot_delete_payment(self, client: TestClient, db, club, regular_member, admin_user, auth_headers):
        payment = MemberPayment(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=3.0,
            created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.delete(f"/api/v1/club/member-payments/{payment.id}", headers=auth_headers)
        assert resp.status_code == 403

    def test_deleting_already_deleted_payment_returns_404(
        self, client: TestClient, db, club, regular_member, admin_user, admin_headers,
    ):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        client.delete(f"/api/v1/club/member-payments/{payment.id}", headers=admin_headers)
        resp = client.delete(f"/api/v1/club/member-payments/{payment.id}", headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# PATCH /api/v1/club/member-payments/{pid}
# ---------------------------------------------------------------------------

class TestUpdateMemberPayment:
    def test_admin_can_edit_payment(self, client: TestClient, db, club, regular_member, admin_user, admin_headers, user, auth_headers):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0,
            note="Alt", created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={
            "amount": 7.5, "note": "Korrigiert",
        }, headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["amount"] == 7.5
        assert data["note"] == "Korrigiert"
        assert data["updated_at"] is not None
        db.expire_all()
        updated = db.query(MemberPayment).filter(MemberPayment.id == payment.id).first()
        assert updated.amount == 7.5
        assert updated.updated_by == admin_user.id

        # Balance reflects the edited amount
        balances = client.get("/api/v1/club/member-balances", headers=auth_headers)
        member_data = next(m for m in balances.json() if m["regular_member_id"] == regular_member.id)
        assert member_data["payments_total"] == 7.5

    def test_admin_can_backdate_payment(self, client: TestClient, db, club, regular_member, admin_user, admin_headers):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={
            "date": "2026-07-01",
        }, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["date"] == "2026-07-01"
        db.expire_all()
        updated = db.query(MemberPayment).filter(MemberPayment.id == payment.id).first()
        assert updated.date.isoformat() == "2026-07-01"

    def test_empty_date_clears_date(self, client: TestClient, db, club, regular_member, admin_user, admin_headers):
        from datetime import date
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0,
            created_by=admin_user.id, date=date(2026, 6, 1),
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"date": ""}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["date"] is None

    def test_invalid_date_rejected(self, client: TestClient, db, club, regular_member, admin_user, admin_headers):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"date": "kein-datum"}, headers=admin_headers)
        assert resp.status_code == 400

    def test_empty_note_clears_note(self, client: TestClient, db, club, regular_member, admin_user, admin_headers):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0,
            note="Alt", created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"note": ""}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["note"] is None
        assert resp.json()["amount"] == 3.0  # amount untouched

    def test_zero_amount_rejected(self, client: TestClient, db, club, regular_member, admin_user, admin_headers):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"amount": 0}, headers=admin_headers)
        assert resp.status_code == 400

    def test_editing_amount_notifies_member(
        self, client: TestClient, db, club, regular_member, admin_user, admin_headers, member_user,
    ):
        from models.push import NotificationLog
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=4.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"amount": 8.0}, headers=admin_headers)
        assert resp.status_code == 200
        log = db.query(NotificationLog).filter(
            NotificationLog.user_id == member_user.id,
            NotificationLog.title.contains("geändert"),
        ).first()
        assert log is not None

    def test_member_cannot_edit_payment(self, client: TestClient, db, club, regular_member, admin_user, auth_headers):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"amount": 5.0}, headers=auth_headers)
        assert resp.status_code == 403

    def test_requires_auth(self, client: TestClient, db, club, regular_member, admin_user):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0, created_by=admin_user.id,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"amount": 5.0})
        assert resp.status_code == 401

    def test_editing_deleted_payment_returns_404(
        self, client: TestClient, db, club, regular_member, admin_user, admin_headers,
    ):
        payment = MemberPayment(
            club_id=club.id, regular_member_id=regular_member.id, amount=3.0,
            created_by=admin_user.id, is_deleted=True,
        )
        db.add(payment)
        db.commit()
        resp = client.patch(f"/api/v1/club/member-payments/{payment.id}", json={"amount": 5.0}, headers=admin_headers)
        assert resp.status_code == 404

    def test_editing_unknown_payment_returns_404(self, client: TestClient, admin_headers):
        resp = client.patch("/api/v1/club/member-payments/999999", json={"amount": 5.0}, headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# GET /api/v1/club/expenses
# ---------------------------------------------------------------------------

class TestListExpenses:
    def test_empty_list(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/club/expenses", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_returns_expense(self, client: TestClient, db, club, admin_user, auth_headers):
        expense = ClubExpense(
            club_id=club.id,
            amount=50.0,
            description="Bahnmiete",
            created_by=admin_user.id,
        )
        db.add(expense)
        db.commit()
        resp = client.get("/api/v1/club/expenses", headers=auth_headers)
        data = resp.json()
        assert len(data) == 1
        assert data[0]["amount"] == 50.0
        assert data[0]["description"] == "Bahnmiete"

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/expenses")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# POST /api/v1/club/expenses
# ---------------------------------------------------------------------------

class TestCreateExpense:
    def test_admin_can_create_expense(self, client: TestClient, admin_headers):
        resp = client.post("/api/v1/club/expenses", json={
            "amount": 120.0,
            "description": "Vereinsausflug",
        }, headers=admin_headers)
        assert resp.status_code == 201
        data = resp.json()
        assert data["amount"] == 120.0
        assert data["description"] == "Vereinsausflug"

    def test_member_cannot_create_expense(self, client: TestClient, auth_headers):
        resp = client.post("/api/v1/club/expenses", json={
            "amount": 10.0,
            "description": "Test",
        }, headers=auth_headers)
        assert resp.status_code == 403

    def test_requires_auth(self, client: TestClient):
        resp = client.post("/api/v1/club/expenses", json={"amount": 10.0, "description": "X"})
        assert resp.status_code == 401

    def test_idempotency_key_prevents_duplicate(self, client: TestClient, db, admin_headers):
        payload = {"amount": 42.0, "description": "Doppelt gebucht?", "idempotency_key": "expense-key-1"}
        first = client.post("/api/v1/club/expenses", json=payload, headers=admin_headers)
        second = client.post("/api/v1/club/expenses", json=payload, headers=admin_headers)
        assert first.status_code == 201
        assert second.status_code == 201
        assert first.json()["id"] == second.json()["id"]
        assert db.query(ClubExpense).filter(ClubExpense.idempotency_key == "expense-key-1").count() == 1


# ---------------------------------------------------------------------------
# DELETE /api/v1/club/expenses/{eid}
# ---------------------------------------------------------------------------

class TestDeleteExpense:
    def test_admin_can_delete_expense(self, client: TestClient, db, club, admin_user, admin_headers):
        expense = ClubExpense(
            club_id=club.id,
            amount=30.0,
            description="To Delete",
            created_by=admin_user.id,
        )
        db.add(expense)
        db.commit()
        resp = client.delete(f"/api/v1/club/expenses/{expense.id}?reason=Falsch+erfasst", headers=admin_headers)
        assert resp.status_code == 204
        db.expire_all()
        deleted = db.query(ClubExpense).filter(ClubExpense.id == expense.id).first()
        assert deleted is not None  # soft-deleted, not gone
        assert deleted.is_deleted is True
        assert deleted.deleted_by == admin_user.id
        assert deleted.delete_reason == "Falsch erfasst"

    def test_deleted_expense_excluded_from_list(self, client: TestClient, db, club, admin_user, admin_headers, auth_headers):
        expense = ClubExpense(club_id=club.id, amount=15.0, description="Weg damit", created_by=admin_user.id)
        db.add(expense)
        db.commit()
        client.delete(f"/api/v1/club/expenses/{expense.id}", headers=admin_headers)
        resp = client.get("/api/v1/club/expenses", headers=auth_headers)
        assert resp.json() == []

    def test_member_cannot_delete_expense(self, client: TestClient, db, club, admin_user, auth_headers):
        expense = ClubExpense(
            club_id=club.id,
            amount=30.0,
            description="Protected",
            created_by=admin_user.id,
        )
        db.add(expense)
        db.commit()
        resp = client.delete(f"/api/v1/club/expenses/{expense.id}", headers=auth_headers)
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# PATCH /api/v1/club/expenses/{eid}
# ---------------------------------------------------------------------------

class TestUpdateExpense:
    def test_admin_can_edit_expense(self, client: TestClient, db, club, admin_user, admin_headers, auth_headers):
        expense = ClubExpense(
            club_id=club.id, amount=30.0, description="Bahnmiete", created_by=admin_user.id,
        )
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={
            "amount": 45.0, "description": "Bahnmiete Juli", "date": "2026-07-01",
        }, headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["amount"] == 45.0
        assert data["description"] == "Bahnmiete Juli"
        assert data["date"] == "2026-07-01"
        assert data["updated_at"] is not None
        db.expire_all()
        updated = db.query(ClubExpense).filter(ClubExpense.id == expense.id).first()
        assert updated.updated_by == admin_user.id

        # Edited amount shows up in the list
        listed = client.get("/api/v1/club/expenses", headers=auth_headers)
        assert listed.json()[0]["amount"] == 45.0

    def test_partial_edit_keeps_other_fields(self, client: TestClient, db, club, admin_user, admin_headers):
        expense = ClubExpense(
            club_id=club.id, amount=30.0, description="Bahnmiete", created_by=admin_user.id,
        )
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"amount": 25.0}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["amount"] == 25.0
        assert resp.json()["description"] == "Bahnmiete"

    def test_empty_date_clears_date(self, client: TestClient, db, club, admin_user, admin_headers):
        from datetime import date
        expense = ClubExpense(
            club_id=club.id, amount=30.0, description="Bahnmiete",
            created_by=admin_user.id, date=date(2026, 6, 1),
        )
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"date": ""}, headers=admin_headers)
        assert resp.status_code == 200
        assert resp.json()["date"] is None

    def test_zero_amount_rejected(self, client: TestClient, db, club, admin_user, admin_headers):
        expense = ClubExpense(club_id=club.id, amount=30.0, description="X", created_by=admin_user.id)
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"amount": 0}, headers=admin_headers)
        assert resp.status_code == 400

    def test_blank_description_rejected(self, client: TestClient, db, club, admin_user, admin_headers):
        expense = ClubExpense(club_id=club.id, amount=30.0, description="X", created_by=admin_user.id)
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"description": "  "}, headers=admin_headers)
        assert resp.status_code == 400

    def test_invalid_date_rejected(self, client: TestClient, db, club, admin_user, admin_headers):
        expense = ClubExpense(club_id=club.id, amount=30.0, description="X", created_by=admin_user.id)
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"date": "kein-datum"}, headers=admin_headers)
        assert resp.status_code == 400

    def test_member_cannot_edit_expense(self, client: TestClient, db, club, admin_user, auth_headers):
        expense = ClubExpense(club_id=club.id, amount=30.0, description="X", created_by=admin_user.id)
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"amount": 5.0}, headers=auth_headers)
        assert resp.status_code == 403

    def test_requires_auth(self, client: TestClient, db, club, admin_user):
        expense = ClubExpense(club_id=club.id, amount=30.0, description="X", created_by=admin_user.id)
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"amount": 5.0})
        assert resp.status_code == 401

    def test_editing_deleted_expense_returns_404(self, client: TestClient, db, club, admin_user, admin_headers):
        expense = ClubExpense(
            club_id=club.id, amount=30.0, description="X", created_by=admin_user.id, is_deleted=True,
        )
        db.add(expense)
        db.commit()
        resp = client.patch(f"/api/v1/club/expenses/{expense.id}", json={"amount": 5.0}, headers=admin_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# GET /api/v1/club/my-balance
# ---------------------------------------------------------------------------

class TestMyBalance:
    def test_returns_balance_structure(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/club/my-balance", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert "penalty_total" in data
        assert "payments_total" in data
        assert "balance" in data

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/club/my-balance")
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# PaymentRequest flow
# ---------------------------------------------------------------------------

class TestPaymentRequestCreate:
    def test_member_can_create_request(self, client: TestClient, member_headers, regular_member):
        resp = client.post("/api/v1/club/payment-requests", json={
            "amount": 12.50,
            "note": "PayPal Überweisung",
        }, headers=member_headers)
        assert resp.status_code == 201
        data = resp.json()
        assert data["amount"] == 12.50
        assert data["note"] == "PayPal Überweisung"
        assert data["status"] == "pending"

    def test_member_without_roster_gets_400(self, client: TestClient, auth_headers):
        """User fixture has no regular_member_id — creating a request must fail."""
        resp = client.post("/api/v1/club/payment-requests", json={"amount": 5.0}, headers=auth_headers)
        assert resp.status_code == 400

    def test_zero_amount_gets_400(self, client: TestClient, member_headers):
        resp = client.post("/api/v1/club/payment-requests", json={"amount": 0}, headers=member_headers)
        assert resp.status_code == 400

    def test_requires_auth(self, client: TestClient):
        resp = client.post("/api/v1/club/payment-requests", json={"amount": 5.0})
        assert resp.status_code == 401


class TestPaymentRequestList:
    def test_admin_can_list_pending_requests(self, client: TestClient, db, club, regular_member, admin_headers):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=8.0,
        )
        db.add(req)
        db.commit()
        resp = client.get("/api/v1/club/payment-requests", headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert any(r["id"] == req.id for r in data)

    def test_member_cannot_list_all_requests(self, client: TestClient, auth_headers):
        resp = client.get("/api/v1/club/payment-requests", headers=auth_headers)
        assert resp.status_code == 403

    def test_member_can_list_own_requests(self, client: TestClient, db, club, regular_member, member_headers):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=5.0,
        )
        db.add(req)
        db.commit()
        resp = client.get("/api/v1/club/payment-requests/my", headers=member_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert any(r["id"] == req.id for r in data)


class TestPaymentRequestConfirm:
    def test_admin_can_confirm_request(self, client: TestClient, db, club, regular_member, admin_headers):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=20.0,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/confirm", headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "confirmed"
        # A MemberPayment should have been created
        payment = db.query(MemberPayment).filter(
            MemberPayment.regular_member_id == regular_member.id,
            MemberPayment.amount == 20.0,
        ).first()
        assert payment is not None

    def test_confirming_nonexistent_request_returns_404(self, client: TestClient, admin_headers):
        resp = client.patch("/api/v1/club/payment-requests/999999/confirm", headers=admin_headers)
        assert resp.status_code == 404

    def test_confirming_already_resolved_returns_400(self, client: TestClient, db, club, regular_member, admin_headers):
        from models.payment import PaymentRequestStatus
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=10.0,
            status=PaymentRequestStatus.confirmed,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/confirm", headers=admin_headers)
        assert resp.status_code == 400

    def test_member_cannot_confirm_request(self, client: TestClient, db, club, regular_member, auth_headers):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=5.0,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/confirm", headers=auth_headers)
        assert resp.status_code == 403


class TestPaymentRequestReject:
    def test_admin_can_reject_request(self, client: TestClient, db, club, regular_member, admin_headers):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=15.0,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/reject", headers=admin_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "rejected"
        # No MemberPayment should have been created
        payment = db.query(MemberPayment).filter(
            MemberPayment.regular_member_id == regular_member.id,
            MemberPayment.amount == 15.0,
        ).first()
        assert payment is None

    def test_rejecting_nonexistent_request_returns_404(self, client: TestClient, admin_headers):
        resp = client.patch("/api/v1/club/payment-requests/999999/reject", headers=admin_headers)
        assert resp.status_code == 404

    def test_member_cannot_reject_request(self, client: TestClient, db, club, regular_member, auth_headers):
        req = PaymentRequest(
            club_id=club.id,
            regular_member_id=regular_member.id,
            amount=5.0,
        )
        db.add(req)
        db.commit()
        resp = client.patch(f"/api/v1/club/payment-requests/{req.id}/reject", headers=auth_headers)
        assert resp.status_code == 403


# ---------------------------------------------------------------------------
# POST /api/v1/club/guest-cost-transfer
# ---------------------------------------------------------------------------

class TestGuestCostTransfer:
    @pytest.fixture()
    def guest(self, db, club):
        g = RegularMember(club_id=club.id, name="Gast Hans", nickname="Hansi", is_guest=True)
        db.add(g)
        db.commit()
        db.refresh(g)
        return g

    def test_admin_can_transfer(self, client: TestClient, db, club, guest, regular_member, admin_headers):
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=admin_headers,
            json={"guest_id": guest.id, "target_member_id": regular_member.id,
                  "amount": 12.50, "note": "Bier-Runde"},
        )
        assert resp.status_code == 201
        body = resp.json()
        guest_p = db.query(MemberPayment).filter(MemberPayment.id == body["guest_payment_id"]).one()
        target_p = db.query(MemberPayment).filter(MemberPayment.id == body["target_payment_id"]).one()
        assert guest_p.regular_member_id == guest.id
        assert guest_p.amount == 12.50
        assert "Max" in (guest_p.note or "")
        assert "Bier-Runde" in (guest_p.note or "")
        assert target_p.regular_member_id == regular_member.id
        assert target_p.amount == -12.50
        assert "Hansi" in (target_p.note or "")
        assert guest_p.transfer_group_id is not None
        assert guest_p.transfer_group_id == target_p.transfer_group_id

    def test_member_cannot_transfer(self, client: TestClient, guest, regular_member, auth_headers):
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=auth_headers,
            json={"guest_id": guest.id, "target_member_id": regular_member.id, "amount": 5.0},
        )
        assert resp.status_code == 403

    def test_requires_auth(self, client: TestClient, guest, regular_member):
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            json={"guest_id": guest.id, "target_member_id": regular_member.id, "amount": 5.0},
        )
        assert resp.status_code == 401

    def test_missing_guest_returns_404(self, client: TestClient, regular_member, admin_headers):
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=admin_headers,
            json={"guest_id": 999999, "target_member_id": regular_member.id, "amount": 5.0},
        )
        assert resp.status_code == 404

    def test_missing_target_returns_404(self, client: TestClient, guest, admin_headers):
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=admin_headers,
            json={"guest_id": guest.id, "target_member_id": 999999, "amount": 5.0},
        )
        assert resp.status_code == 404

    def test_source_must_be_guest(self, client: TestClient, db, club, regular_member, admin_headers):
        other = RegularMember(club_id=club.id, name="Andere", is_guest=False)
        db.add(other)
        db.commit()
        db.refresh(other)
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=admin_headers,
            json={"guest_id": other.id, "target_member_id": regular_member.id, "amount": 5.0},
        )
        assert resp.status_code == 400

    def test_target_must_not_be_guest(self, client: TestClient, db, club, guest, admin_headers):
        other_guest = RegularMember(club_id=club.id, name="Gast2", is_guest=True)
        db.add(other_guest)
        db.commit()
        db.refresh(other_guest)
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=admin_headers,
            json={"guest_id": guest.id, "target_member_id": other_guest.id, "amount": 5.0},
        )
        assert resp.status_code == 400

    def test_amount_must_be_positive(self, client: TestClient, guest, regular_member, admin_headers):
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=admin_headers,
            json={"guest_id": guest.id, "target_member_id": regular_member.id, "amount": 0},
        )
        assert resp.status_code == 400

    def test_guest_and_target_must_differ(self, client: TestClient, guest, admin_headers):
        resp = client.post(
            "/api/v1/club/guest-cost-transfer",
            headers=admin_headers,
            json={"guest_id": guest.id, "target_member_id": guest.id, "amount": 5.0},
        )
        assert resp.status_code == 400


    @pytest.mark.parametrize("edit_guest_side", [True, False])
    def test_both_halves_change_together(self, client: TestClient, db, guest, regular_member, admin_headers, edit_guest_side):
        body = client.post("/api/v1/club/guest-cost-transfer", headers=admin_headers,
                           json={"guest_id": guest.id, "target_member_id": regular_member.id, "amount": 12.5}).json()
        ids = (body["guest_payment_id"], body["target_payment_id"])
        mine, other = ids if edit_guest_side else ids[::-1]
        sign = 1 if edit_guest_side else -1
        url = f"/api/v1/club/member-payments/{mine}"

        assert client.patch(url, headers=admin_headers, json={"amount": sign * 8, "date": "2026-02-03"}).status_code == 200
        db.expire_all()
        twin = db.get(MemberPayment, other)
        assert (twin.amount, twin.date.isoformat()) == (-sign * 8, "2026-02-03")

        assert client.patch(url, headers=admin_headers, json={"amount": -sign * 8}).status_code == 400

        assert client.delete(url, headers=admin_headers).status_code == 204
        db.expire_all()
        assert db.get(MemberPayment, mine).is_deleted and db.get(MemberPayment, other).is_deleted


class TestAdminBesideTreasurer:
    """With a Kassenwart in the club, an admin sees the requests and settles exits, but does not book."""

    @pytest.fixture()
    def treasurer_headers(self, db, club):
        u = User(email="kw@test.de", name="KW", username="kw", hashed_password="x", role=UserRole.member,
                 club_id=club.id, is_active=True)
        u.set_roles([UserRole.member, UserRole.treasurer])
        db.add(u)
        db.commit()
        return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}

    @pytest.fixture()
    def request_row(self, db, club, regular_member):
        req = PaymentRequest(club_id=club.id, regular_member_id=regular_member.id, amount=5,
                             created_at=datetime(2026, 2, 3, 23, 30, tzinfo=timezone.utc))
        db.add(req)
        db.commit()
        return req

    def test_admin_sees_requests_but_cannot_answer(self, client, treasurer_headers, admin_headers, auth_headers, request_row):
        assert len(client.get("/api/v1/club/payment-requests", headers=admin_headers).json()) == 1
        assert client.get("/api/v1/club/payment-requests", headers=auth_headers).status_code == 403
        url = f"/api/v1/club/payment-requests/{request_row.id}/confirm"
        assert client.patch(url, headers=admin_headers).status_code == 403

    def test_confirmed_payment_has_the_day_it_was_reported(self, client, db, treasurer_headers, request_row):
        url = f"/api/v1/club/payment-requests/{request_row.id}/confirm"
        assert client.patch(url, headers=treasurer_headers).status_code == 200
        # 23:30 UTC is already the next day where the club is
        assert db.query(MemberPayment).one().date.isoformat() == "2026-02-04"

    def test_admin_books_only_the_entry_fee(self, client, treasurer_headers, admin_headers, regular_member):
        fee = {"regular_member_id": regular_member.id, "amount": -30, "note": "Eintrittsbeitrag"}
        url = "/api/v1/club/member-payments"
        assert client.post(url, headers=admin_headers, json=fee).status_code == 403
        assert client.post(url, headers=admin_headers, json={**fee, "as_club_income": True}).status_code == 201

    def test_debt_is_written_off(self, client, db, club, treasurer_headers, admin_headers, regular_member):
        db.add(MemberPayment(club_id=club.id, regular_member_id=regular_member.id, amount=-7))
        db.commit()
        url = f"/api/v1/club/regular-members/{regular_member.id}/settle"
        assert client.post(url, headers=admin_headers, json={"left_on": "2026-03-01"}).status_code == 200
        db.expire_all()
        assert regular_member.is_guest and regular_member.deactivated_at.date().isoformat() == "2026-03-01"
        booked = db.query(MemberPayment).filter(MemberPayment.is_writeoff == True).one()  # noqa: E712
        assert booked.amount == 7

    def test_treasurer_settles_only_after_the_exit(self, client, db, club, treasurer_headers, auth_headers, regular_member):
        db.add(MemberPayment(club_id=club.id, regular_member_id=regular_member.id, amount=9))
        db.commit()
        url = f"/api/v1/club/regular-members/{regular_member.id}/settle"
        assert client.post(url, headers=auth_headers, json={}).status_code == 403
        assert client.post(url, headers=treasurer_headers, json={"payout": 9}).status_code == 403
        regular_member.deactivated_at = datetime(2026, 3, 1, tzinfo=timezone.utc)
        db.commit()
        assert client.post(url, headers=treasurer_headers, json={"payout": 9}).status_code == 200
        db.expire_all()
        assert regular_member.is_guest
        assert sorted(p.amount for p in db.query(MemberPayment)) == [-9, 9]
        assert client.post("/api/v1/club/regular-members/99999/settle", headers=treasurer_headers, json={}).status_code == 404


@pytest.mark.parametrize("extra, title, text", [
    ({"amount": 5}, "💰 Einzahlung erfasst", "+5,00€"),
    ({"amount": -5}, "💸 Auszahlung erfasst", "5,00€"),
    ({"amount": -5, "note": "Eintrittsbeitrag", "as_club_income": True}, "🧾 Beitrag gebucht", "5,00€ (Eintrittsbeitrag)"),
])
def test_notification_names_the_kind_of_booking(client, regular_member, admin_headers, monkeypatch, extra, title, text):
    sent = []
    monkeypatch.setattr("api.v1.club_treasury.push_to_regular_member", lambda *a, **k: sent.append(a))
    client.post("/api/v1/club/member-payments", headers=admin_headers, json={"regular_member_id": regular_member.id, **extra})
    assert sent[0][2] == title
    assert sent[0][3].startswith(text)


class TestGuestBalancesBeforeExit:
    def test_cap_and_absence_exclusion_only_apply_after_exit(self, client: TestClient, db, club, admin_user, auth_headers):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        ex = RegularMember(club_id=club.id, name="Ex", is_guest=True,
                           deactivated_at=datetime(2024, 5, 1, tzinfo=timezone.utc))
        db.add(ex)
        db.commit()
        db.refresh(ex)
        for day in (1, 10):  # 1st: as member (uncapped), 10th: as guest (capped)
            ev = Evening(club_id=club.id, date=datetime(2024, 4 if day == 1 else 6, day, tzinfo=timezone.utc))
            db.add(ev)
            db.commit()
            ep = EveningPlayer(evening_id=ev.id, regular_member_id=ex.id, name=ex.name)
            db.add(ep)
            db.commit()
            db.add(PenaltyLog(evening_id=ev.id, player_id=ep.id, player_name=ex.name, penalty_type_name="X",
                              amount=12.0, mode=PenaltyMode.euro, created_by=admin_user.id,
                              client_timestamp=time.time()))
            if day == 1:
                db.add(PenaltyLog(evening_id=ev.id, player_id=None, regular_member_id=ex.id, player_name=ex.name,
                                  penalty_type_name="Abwesenheit", amount=3.0, mode=PenaltyMode.euro,
                                  created_by=admin_user.id, client_timestamp=time.time()))
            db.commit()
        row = next(r for r in client.get("/api/v1/club/guest-balances", headers=auth_headers).json()
                   if r["regular_member_id"] == ex.id)
        assert row["penalty_total"] == 12.0 + 3.0 + 5.0


class TestMemberBalancesBeforeJoin:
    def test_promoted_guest_keeps_cap_and_absence_exclusion_before_joined_at(
        self, client: TestClient, db, club, admin_user, auth_headers, admin_headers,
    ):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        guest = RegularMember(club_id=club.id, name="Neuer", is_guest=True)
        db.add(guest)
        db.commit()
        db.refresh(guest)

        ev1 = Evening(club_id=club.id, date=datetime(2024, 4, 1, tzinfo=timezone.utc))
        ev2 = Evening(club_id=club.id, date=datetime(2024, 6, 10, tzinfo=timezone.utc))
        db.add_all([ev1, ev2])
        db.commit()
        for ev, ts in ((ev1, datetime(2024, 4, 1, 20, 0, tzinfo=timezone.utc)),
                       (ev2, datetime(2024, 6, 10, 20, 0, tzinfo=timezone.utc))):
            ep = EveningPlayer(evening_id=ev.id, regular_member_id=guest.id, name=guest.name)
            db.add(ep)
            db.commit()
            db.add(PenaltyLog(
                evening_id=ev.id, player_id=ep.id, player_name=guest.name, penalty_type_name="Null",
                amount=12.0, mode=PenaltyMode.euro, created_by=admin_user.id,
                client_timestamp=time.time(), created_at=ts,
            ))
        db.commit()

        # Promote with explicit joined_at on 2024-05-01
        r_prom = client.patch(
            f"/api/v1/club/regular-members/{guest.id}/reactivate",
            headers=admin_headers,
            json={"joined_at": "2024-05-01"},
        )
        assert r_prom.status_code == 200
        # Only members get absence penalties (evenings.py), so this one for ev2 comes after joining
        db.add(PenaltyLog(
            evening_id=ev2.id, player_id=None, regular_member_id=guest.id, player_name=guest.name,
            penalty_type_name="Abwesenheit", amount=3.0, mode=PenaltyMode.euro,
            created_by=admin_user.id, client_timestamp=time.time(),
            created_at=datetime(2024, 6, 10, 20, 0, tzinfo=timezone.utc),
        ))
        db.commit()
        members = client.get("/api/v1/club/regular-members", headers=auth_headers).json()
        promoted = next(m for m in members if m["id"] == guest.id)
        assert promoted["joined_at"].startswith("2024-05-01")

        # ev1 (pre-join): 12€ capped to 5€; ev2 (post-join): 12€ + 3€ = 15€ → 20€ total
        row = next(r for r in client.get("/api/v1/club/member-balances", headers=auth_headers).json()
                   if r["regular_member_id"] == guest.id)
        assert row["penalty_total"] == 20.0

        # Penalty list and debt timeline reflect the same capped historical total
        r_pens = client.get(f"/api/v1/club/member-penalties/{guest.id}", headers=auth_headers)
        assert r_pens.status_code == 200
        pens = r_pens.json()
        assert round(sum(p["amount"] for p in pens), 2) == 20.0
        timeline = client.get("/api/v1/club/treasury-debt-timeline", headers=auth_headers).json()
        assert timeline[-1]["total_debt"] == 20.0

        # Retroactively adjusting joined_at after promotion updates the cutoff immediately
        r_put = client.put(
            f"/api/v1/club/regular-members/{guest.id}",
            headers=admin_headers,
            json={"name": "Neuer", "is_guest": False, "joined_at": "2024-07-01"},
        )
        assert r_put.status_code == 200
        row2 = next(r for r in client.get("/api/v1/club/member-balances", headers=auth_headers).json()
                    if r["regular_member_id"] == guest.id)
        assert row2["penalty_total"] == 10.0  # both evenings pre-join → 5€ + 5€, absence ignored

    # ── helpers & edge cases for joined_at ──────────────────────────────────

    @staticmethod
    def _evening_with_penalties(db, club, admin_user, member, when: datetime, absence: bool = True) -> None:
        """One evening: 12€ player penalty, plus a 3€ absence penalty if ``member`` was a member then."""
        ev = Evening(club_id=club.id, date=when)
        db.add(ev)
        db.commit()
        ep = EveningPlayer(evening_id=ev.id, regular_member_id=member.id, name=member.name)
        db.add(ep)
        db.commit()
        db.add(PenaltyLog(
            evening_id=ev.id, player_id=ep.id, player_name=member.name, penalty_type_name="Null",
            amount=12.0, mode=PenaltyMode.euro, created_by=admin_user.id,
            client_timestamp=time.time(), created_at=when,
        ))
        if absence:
            db.add(PenaltyLog(
                evening_id=ev.id, player_id=None, regular_member_id=member.id, player_name=member.name,
                penalty_type_name="Abwesenheit", amount=3.0, mode=PenaltyMode.euro,
                created_by=admin_user.id, client_timestamp=time.time(), created_at=when,
            ))
        db.commit()

    @staticmethod
    def _penalty_total(client, headers, mid: int) -> float:
        rows = client.get("/api/v1/club/member-balances", headers=headers).json()
        return next(r for r in rows if r["regular_member_id"] == mid)["penalty_total"]

    def test_former_member_rejoining_keeps_history_uncapped(
        self, client: TestClient, db, club, admin_user, auth_headers, admin_headers,
    ):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        m = RegularMember(club_id=club.id, name="Alt", is_guest=False)
        db.add(m)
        db.commit()
        db.refresh(m)
        self._evening_with_penalties(db, club, admin_user, m, datetime(2024, 3, 1, 20, tzinfo=timezone.utc))

        url = f"/api/v1/club/regular-members/{m.id}"
        assert client.delete(f"{url}?left_on=2025-12-01", headers=admin_headers).status_code == 200
        for body in ({}, {"joined_at": "2025-11-01"}):  # coming back takes a date after leaving
            assert client.patch(f"{url}/reactivate", headers=admin_headers, json=body).status_code == 400
        r = client.patch(f"/api/v1/club/regular-members/{m.id}/reactivate", headers=admin_headers,
                         json={"joined_at": "2026-01-01"})
        assert r.status_code == 200
        db.refresh(m)
        assert m.past_memberships == [{"from": None, "to": "2025-12-01"}]
        assert self._penalty_total(client, auth_headers, m.id) == 15.0

    def test_rejoining_later_keeps_both_spells(
        self, client: TestClient, db, club, admin_user, auth_headers, admin_headers,
    ):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        m = RegularMember(club_id=club.id, name="Zurück", is_guest=True, deactivated_at=datetime(2024, 5, 1))
        db.add(m)
        db.commit()
        for month in (3, 6, 9):  # member, guest, member again
            self._evening_with_penalties(db, club, admin_user, m, datetime(2024, month, 1, 20, tzinfo=timezone.utc))
        r = client.patch(f"/api/v1/club/regular-members/{m.id}/reactivate", headers=admin_headers,
                         json={"joined_at": "2024-08-01"})
        assert r.status_code == 200
        assert self._penalty_total(client, auth_headers, m.id) == 35.0

        url = f"/api/v1/club/regular-members/{m.id}"
        spells = [{"from": None, "to": "2024-05-01"}, {"from": "2024-08-01", "to": None}]
        rows = client.get("/api/v1/club/regular-members", headers=auth_headers).json()
        assert next(x for x in rows if x["id"] == m.id)["memberships"] == spells
        # Never gone after all; members may not change it
        whole = {"name": "Zurück", "memberships": [{"from": None, "to": None}]}
        assert client.put(url, headers=auth_headers, json=whole).json()["memberships"] == spells
        assert client.put(url, headers=admin_headers, json=whole).json()["memberships"] == whole["memberships"]
        assert self._penalty_total(client, auth_headers, m.id) == 45.0
        for refused in ([], spells):  # a gap takes leaving and rejoining
            r = client.put(url, headers=admin_headers, json={"name": "Zurück", "memberships": refused})
            assert r.status_code == 400

    def test_promoted_guest_leaving_and_rejoining_keeps_original_membership(
        self, client: TestClient, db, club, admin_user, auth_headers, admin_headers,
    ):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        g = RegularMember(club_id=club.id, name="Wechsel", is_guest=True)
        db.add(g)
        db.commit()
        db.refresh(g)
        self._evening_with_penalties(db, club, admin_user, g, datetime(2024, 3, 1, 20, tzinfo=timezone.utc),
                                     absence=False)  # guest
        client.patch(f"/api/v1/club/regular-members/{g.id}/reactivate", headers=admin_headers,
                     json={"joined_at": "2024-05-01"})
        self._evening_with_penalties(db, club, admin_user, g, datetime(2024, 6, 1, 20, tzinfo=timezone.utc))  # member
        assert client.delete(f"/api/v1/club/regular-members/{g.id}?left_on=2025-12-01",
                             headers=admin_headers).status_code == 200
        # While gone (guest again): the guest window before joining stays capped, the member window is full
        guests = client.get("/api/v1/club/guest-balances", headers=auth_headers).json()
        assert next(r for r in guests if r["regular_member_id"] == g.id)["penalty_total"] == 20.0

        client.patch(f"/api/v1/club/regular-members/{g.id}/reactivate", headers=admin_headers,
                     json={"joined_at": "2026-01-01"})
        db.refresh(g)
        assert g.past_memberships == [{"from": "2024-05-01", "to": "2025-12-01"}]
        assert self._penalty_total(client, auth_headers, g.id) == 20.0

    def test_join_date_defaults_to_the_club_day(
        self, client: TestClient, db, club, admin_headers,
    ):
        g = RegularMember(club_id=club.id, name="Heute", is_guest=True)
        db.add(g)
        db.commit()
        db.refresh(g)
        assert client.patch(f"/api/v1/club/regular-members/{g.id}/reactivate",
                            headers=admin_headers).status_code == 200
        db.refresh(g)
        # Midnight of the club's wall-clock day: tonight's evening already counts as a member evening
        assert (g.joined_at.hour, g.joined_at.minute, g.joined_at.second) == (0, 0, 0)

    def test_join_date_validation_and_admin_only(
        self, client: TestClient, db, club, auth_headers, admin_headers,
    ):
        g = RegularMember(club_id=club.id, name="Datum", is_guest=True)
        db.add(g)
        db.commit()
        db.refresh(g)
        r_bad = client.patch(f"/api/v1/club/regular-members/{g.id}/reactivate", headers=admin_headers,
                             json={"joined_at": "kein-datum"})
        assert r_bad.status_code == 400
        client.patch(f"/api/v1/club/regular-members/{g.id}/reactivate", headers=admin_headers,
                     json={"joined_at": "2024-05-01"})

        # A member may edit the name, but the join date stays untouched
        r = client.put(f"/api/v1/club/regular-members/{g.id}", headers=auth_headers,
                       json={"name": "Datum", "is_guest": False, "joined_at": "2020-01-01"})
        assert r.status_code == 200
        db.refresh(g)
        assert g.joined_at.date().isoformat() == "2024-05-01"

        r_bad_put = client.put(f"/api/v1/club/regular-members/{g.id}", headers=admin_headers,
                               json={"name": "Datum", "is_guest": False, "joined_at": "2024-13-45"})
        assert r_bad_put.status_code == 400

    def test_my_balance_applies_the_guest_cap_before_joining(
        self, client: TestClient, db, club, user, admin_user, auth_headers, admin_headers,
    ):
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        g = RegularMember(club_id=club.id, name="Ich", is_guest=True)
        db.add(g)
        db.commit()
        db.refresh(g)
        user.regular_member_id = g.id
        db.commit()
        self._evening_with_penalties(db, club, admin_user, g, datetime(2024, 3, 1, 20, tzinfo=timezone.utc),
                                     absence=False)
        client.patch(f"/api/v1/club/regular-members/{g.id}/reactivate", headers=admin_headers,
                     json={"joined_at": "2024-05-01"})
        self._evening_with_penalties(db, club, admin_user, g, datetime(2024, 6, 1, 20, tzinfo=timezone.utc))

        r = client.get("/api/v1/club/my-balance", headers=auth_headers)
        assert r.status_code == 200
        assert r.json()["penalty_total"] == 20.0  # 5€ (capped, no absence) + 15€

    def test_member_removed_without_exit_date_is_not_capped_on_rejoin(
        self, client: TestClient, db, club, admin_user, auth_headers, admin_headers,
    ):
        """Removed before exit dates were recorded: is_guest=True, no deactivated_at, but absence penalties."""
        db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        m = RegularMember(club_id=club.id, name="Altfall", is_guest=False)
        db.add(m)
        db.commit()
        db.refresh(m)
        self._evening_with_penalties(db, club, admin_user, m, datetime(2024, 3, 1, 20, tzinfo=timezone.utc))
        m.is_guest = True
        db.commit()

        client.patch(f"/api/v1/club/regular-members/{m.id}/reactivate", headers=admin_headers,
                     json={"joined_at": "2026-01-01"})
        db.refresh(m)
        assert m.joined_at is None
        assert self._penalty_total(client, auth_headers, m.id) == 15.0
