"""Sorting sums booked by hand: opening balance, evenings from paper, corrections."""
import io
from datetime import date, datetime, timezone

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy.orm import Session

from api.v1 import wrapped_prep
from core.security import create_access_token, get_password_hash
from models.audit import AuditLog
from models.club import Club, ClubSettings
from models.evening import Evening, EveningPlayer, RegularMember
from models.payment import ClubExpense, MemberPayment
from models.penalty import PenaltyLog
from models.season import SeasonSnapshot
from models.user import User, UserRole

URL = "/api/v1/corrections"
FEBRUARY = datetime(2026, 2, 10, 20, tzinfo=timezone.utc)
MARCH = datetime(2026, 3, 10, 20, tzinfo=timezone.utc)
APRIL = datetime(2026, 4, 14, 20, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club, monkeypatch):
    monkeypatch.setattr(wrapped_prep, "wall_now", lambda: datetime(2026, 12, 27, 12, tzinfo=timezone.utc))
    yield
    db.rollback()
    for model in (AuditLog, SeasonSnapshot, ClubExpense, MemberPayment, PenaltyLog, EveningPlayer, Evening,
                  RegularMember, ClubSettings):
        db.query(model).delete(synchronize_session=False)
    db.expire_all()
    db.query(User).filter(User.email.like("%@corr.de")).delete(synchronize_session=False)
    db.commit()


def _headers(db: Session, club: Club, role: UserRole) -> dict:
    u = User(email=f"{role.value}@corr.de", name=role.value, hashed_password=get_password_hash("x"),
             roles=[role.value], club_id=club.id, is_active=True)
    db.add(u)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


@pytest.fixture()
def treasurer(db: Session, club: Club) -> dict:
    return _headers(db, club, UserRole.treasurer)


class Year:
    """February: Karl, Tina and the guest are there, Eileen is not. March: Karl and Tina. April: Karl."""

    def __init__(self, db: Session, club: Club):
        self.db = db
        self.karl, self.tina, self.eileen = (RegularMember(club_id=club.id, name=n) for n in ("Karl", "Tina", "Eileen"))
        self.gustav = RegularMember(club_id=club.id, name="Gustav", is_guest=True)
        db.add_all([self.karl, self.tina, self.eileen, self.gustav,
                    ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5, "app_start": "2026-04"})])
        db.flush()
        self.february = self.evening(club, FEBRUARY, self.karl, self.tina, self.gustav)
        self.march = self.evening(club, MARCH, self.karl, self.tina)
        self.april = self.evening(club, APRIL, self.karl)
        self.opening = self.book(self.february, self.karl, 90, "Nachtrag")
        self.paper = self.book(self.february, self.tina, 30, "Nachtrag")
        self.fix = self.book(self.february, self.gustav, 9, "Nachtrag")
        self.book(self.february, self.karl, 3, "Pudel")
        # (90 + 30 + 9 + 3) / 3
        self.fee = PenaltyLog(evening_id=self.february.id, regular_member_id=self.eileen.id, player_name="Eileen",
                              penalty_type_name="Abwesenheit", amount=44, client_timestamp=1)
        db.add(self.fee)
        db.commit()

    def evening(self, club: Club, day: datetime, *there: RegularMember) -> Evening:
        e = Evening(club_id=club.id, date=day, is_closed=True)
        self.db.add(e)
        self.db.flush()
        self.db.add_all([EveningPlayer(evening_id=e.id, regular_member_id=m.id, name=m.name) for m in there])
        self.db.flush()
        return e

    def book(self, e: Evening, m: RegularMember, amount: float, name: str) -> PenaltyLog:
        p = self.db.query(EveningPlayer).filter_by(evening_id=e.id, regular_member_id=m.id).one()
        log = PenaltyLog(evening_id=e.id, player_id=p.id, player_name=m.name, penalty_type_name=name,
                         amount=amount, client_timestamp=1)
        self.db.add(log)
        self.db.flush()
        return log


@pytest.fixture()
def year(db: Session, club: Club) -> Year:
    return Year(db, club)


def _sort(client, headers, log: PenaltyLog, kind: str | None, **more):
    return client.patch(f"{URL}/entries/{log.id}", headers=headers, json={"kind": kind, **more})


def _state(client, headers) -> dict:
    r = client.get(f"{URL}/2026", headers=headers)
    assert r.status_code == 200
    return r.json()


def _facts(client, headers) -> dict:
    return client.get("/api/v1/wrapped-prep/2026", headers=headers).json()["facts"]


def _balances(client, headers) -> dict:
    rows = [r for kind in ("member", "guest") for r in client.get(f"/api/v1/club/{kind}-balances", headers=headers).json()]
    return {r["name"]: r["balance"] for r in rows}


class TestAccess:
    def test_requires_auth(self, client: TestClient):
        assert client.get(f"{URL}/2026").status_code in (401, 403)

    def test_only_the_treasurer(self, client: TestClient, db: Session, club: Club, treasurer, year):
        for role in (UserRole.member, UserRole.admin):
            headers = _headers(db, club, role)
            assert client.get(f"{URL}/2026", headers=headers).status_code == 403
            assert _sort(client, headers, year.opening, "opening").status_code == 403
            assert client.post(f"{URL}/fees/{year.february.id}", headers=headers).status_code == 403
            assert client.put(f"{URL}/app-start", headers=headers, json={"month": "2026-04"}).status_code == 403

    def test_other_clubs_stay_out_of_reach(self, client: TestClient, db: Session, treasurer, year):
        other = Club(name="Andere", slug="andere-corr")
        db.add(other)
        db.flush()
        foreign = Evening(club_id=other.id, date=MARCH, is_closed=True)
        db.add(foreign)
        db.flush()
        log = PenaltyLog(evening_id=foreign.id, player_name="X", penalty_type_name="Nachtrag", amount=1, client_timestamp=1)
        db.add(log)
        db.commit()
        assert _sort(client, treasurer, log, "paper").status_code == 404
        assert _sort(client, treasurer, year.paper, "paper", evening_id=foreign.id).status_code == 404
        assert client.post(f"{URL}/fees/{foreign.id}", headers=treasurer).status_code == 404
        db.delete(log)
        db.delete(foreign)
        db.delete(other)
        db.commit()


class TestSorting:
    def test_nothing_is_guessed(self, client: TestClient, treasurer, year):
        state = _state(client, treasurer)
        assert [(e["name"], e["kind"]) for e in state["entries"]] == [("Karl", None), ("Tina", None), ("Gustav", None)]
        assert state["sums"]["unsorted"] == {"count": 3, "amount": 129}
        assert state["fees"] == []

    def test_the_total_of_all_kinds_stays(self, client: TestClient, treasurer, year):
        _sort(client, treasurer, year.opening, "opening")
        _sort(client, treasurer, year.paper, "paper", evening_id=year.march.id)
        _sort(client, treasurer, year.fix, "correction")
        sums = _state(client, treasurer)["sums"]
        assert {k: v["amount"] for k, v in sums.items()} == {"opening": 90, "paper": 30, "correction": 9, "unsorted": 0}
        assert _facts(client, treasurer)["club"]["corrections"] == sums

    def test_nobody_owes_more_or_less_by_sorting(self, client: TestClient, treasurer, year):
        before = _balances(client, treasurer)
        assert before == {"Karl": -93, "Tina": -30, "Eileen": -44, "Gustav": -5}
        _sort(client, treasurer, year.opening, "opening")
        _sort(client, treasurer, year.fix, "opening")
        _sort(client, treasurer, year.paper, "paper", evening_id=year.march.id)
        assert _balances(client, treasurer) == before

    def test_opening_balance_is_no_penalty_of_the_year(self, client: TestClient, treasurer, year):
        _sort(client, treasurer, year.opening, "opening")
        stats = client.get("/api/v1/stats/year/2026", headers=treasurer).json()
        assert stats["total_penalties"] == 30 + 9 + 3 + 44
        assert next(p["penalty_total"] for p in stats["players"] if p["name"] == "Karl") == 3
        facts = _facts(client, treasurer)
        assert {m["name"]: (m["penalty_total"], m["penalty_rank"]) for m in facts["members"]} == {
            "Eileen": (44, 1), "Tina": (30, 2), "Karl": (3, 3)}
        season = client.get("/api/v1/stats/records", headers=treasurer).json()["seasons"][0]
        assert season["penalty_total"] == 86

    def test_moves_only_to_where_the_person_was(self, client: TestClient, db: Session, treasurer, year):
        entry = next(e for e in _state(client, treasurer)["entries"] if e["name"] == "Tina")
        assert entry["evening_ids"] == [year.february.id, year.march.id]
        assert _sort(client, treasurer, year.paper, "paper", evening_id=year.april.id).status_code == 400
        assert _sort(client, treasurer, year.paper, "paper", evening_id=year.march.id).status_code == 200
        db.refresh(year.paper)
        assert (year.paper.evening_id, year.paper.player.evening_id) == (year.march.id, year.march.id)
        assert {e["date"][:10]: e["correction_total"] for e in _facts(client, treasurer)["evenings"]} == {
            "2026-02-10": 99, "2026-03-10": 30, "2026-04-14": 0}

    def test_ordinary_penalties_cannot_be_sorted(self, client: TestClient, treasurer, year):
        assert _sort(client, treasurer, year.fee, "opening").status_code == 404
        assert _sort(client, treasurer, year.opening, "quatsch").status_code == 422

    def test_closed_season(self, client: TestClient, db: Session, club: Club, treasurer, year):
        db.add(SeasonSnapshot(club_id=club.id, year=2026, ranking_data=[]))
        db.commit()
        assert _state(client, treasurer)["season_closed"] is True
        assert _sort(client, treasurer, year.opening, "opening").status_code == 400


class TestAbsenceFees:
    def _fee(self, db: Session, year: Year) -> float:
        db.refresh(year.fee)
        return year.fee.amount

    def test_wait_for_the_treasurer(self, client: TestClient, db: Session, treasurer, year):
        _sort(client, treasurer, year.opening, "opening")
        assert self._fee(db, year) == 44
        assert _state(client, treasurer)["fees"] == [{
            "evening_id": year.february.id, "date": year.february.date.isoformat(),
            "average_before": 44, "average_after": 14,
            "people": [{"name": "Eileen", "before": 44, "after": 14}]}]
        url = f"{URL}/fees/{year.february.id}"
        assert client.post(url, headers=treasurer).status_code == 200
        assert self._fee(db, year) == 14
        assert _state(client, treasurer)["fees"] == []
        assert client.post(url, headers=treasurer).status_code == 409

    def test_only_for_members_of_that_day(self, client: TestClient, db: Session, treasurer, year):
        """Recalculating an old evening does not charge somebody who joined later."""
        year.eileen.joined_at = datetime(2026, 3, 1)
        db.commit()
        for e in (year.february, year.march):
            assert client.post(f"/api/v1/evening/{e.id}/absence-penalties", headers=treasurer).status_code == 200
        fees = db.query(PenaltyLog).filter_by(regular_member_id=year.eileen.id, penalty_type_name="Abwesenheit").all()
        assert [fee.evening_id for fee in fees] == [year.march.id]

    def test_undone_leaves_nothing_to_decide(self, client: TestClient, treasurer, year):
        _sort(client, treasurer, year.opening, "opening")
        _sort(client, treasurer, year.opening, None)
        assert _state(client, treasurer)["fees"] == []

    def test_later_bookings_keep_the_decision_open(self, client: TestClient, db: Session, treasurer, year):
        """Another penalty moves the fee as always, but does not slip the undecided change in."""
        _sort(client, treasurer, year.opening, "opening")
        player = db.query(EveningPlayer).filter_by(evening_id=year.february.id, regular_member_id=year.tina.id).one()
        client.post(f"/api/v1/evening/{year.february.id}/penalties", headers=treasurer, json={
            "player_ids": [player.id], "penalty_type_name": "Pudel", "amount": 3, "client_timestamp": 9})
        assert self._fee(db, year) == 45
        fees = _state(client, treasurer)["fees"]
        assert (fees[0]["average_before"], fees[0]["average_after"]) == (45, 15)

    def test_deleting_an_opening_entry_keeps_the_decision_open(self, client: TestClient, db: Session, treasurer, year):
        _sort(client, treasurer, year.opening, "opening")
        client.delete(f"/api/v1/evening/{year.february.id}/penalties/{year.opening.id}", headers=treasurer)
        assert self._fee(db, year) == 44
        client.post(f"{URL}/fees/{year.february.id}", headers=treasurer)
        assert self._fee(db, year) == 14


class TestExport:
    def test_all_ways_of_adding_up_agree(self, client: TestClient, db: Session, treasurer, year):
        """Also with somebody who came as a guest first and joined during the year."""
        year.tina.joined_at = datetime(2026, 3, 1)
        db.commit()
        _sort(client, treasurer, year.opening, "opening")
        year.book(year.march, year.tina, 2, "Pudel")
        db.commit()
        facts = _facts(client, treasurer)
        assert facts["sums"] == dict.fromkeys(("club", "members_and_guests", "evenings", "types"), 88)
        # Tina (30) and Gustav (9) pay 5 each as guests
        assert facts["club"]["pays_total"] == 88 - 25 - 4
        report = client.get("/api/v1/reports/data?year=2026", headers=treasurer).json()
        assert report["summary"]["total_penalties"] == facts["club"]["pays_total"]

    def test_marks_the_months_before_the_app(self, client: TestClient, treasurer, year):
        facts = _facts(client, treasurer)
        assert (facts["app_start"], facts["incomplete_months"]) == ("2026-04", ["2026-01", "2026-02", "2026-03"])
        assert [e["before_app"] for e in facts["evenings"]] == [True, True, False]
        assert client.put(f"{URL}/app-start", headers=treasurer, json={"month": "2026-03"}).status_code == 200
        assert _facts(client, treasurer)["incomplete_months"] == ["2026-01", "2026-02"]
        assert client.put(f"{URL}/app-start", headers=treasurer, json={"month": "April"}).status_code == 422

    def test_reports_tell_the_kinds_apart(self, client: TestClient, treasurer, year):
        _sort(client, treasurer, year.opening, "opening")
        _sort(client, treasurer, year.paper, "paper")
        data = client.get("/api/v1/reports/data?year=2026", headers=treasurer).json()
        assert data["summary"]["carried_over"] == 90
        assert data["summary"]["total_penalties"] == 30 + 5 + 3 + 44
        karl = next(a for a in data["accounts"] if a["name"] == "Karl")
        assert (karl["penalties"], karl["carried_over"], karl["balance"], karl["months"][-1]["balance"]) == (3, 90, -93, -93)
        assert {"nickname": "Tina", "type": "Papier-Nachtrag", "count": 1, "total": 30} in data["penalties_by_person"]
        r = client.get("/api/v1/reports/export?year=2026", headers=treasurer)
        overview = {row[0]: row[1] for row in load_workbook(io.BytesIO(r.content))["Übersicht"].iter_rows(values_only=True)}
        assert {"Nachträge: Übertrag (Anfangsstand)", "Nachträge: Papier-Nachtrag", "Nachträge: Korrektur",
                "Nachträge: nicht zugeordnet"} <= overview.keys()

    def test_old_money_booked_during_the_year(self, client: TestClient, db: Session, club: Club, treasurer, year):
        db.add_all([
            ClubExpense(club_id=club.id, amount=-500, description="Altbestand", date=date(2026, 4, 20)),
            ClubExpense(club_id=club.id, amount=40, description="Bahn", date=date(2026, 4, 20)),
            MemberPayment(club_id=club.id, regular_member_id=year.karl.id, amount=20, date=date(2026, 1, 1)),
            MemberPayment(club_id=club.id, regular_member_id=year.karl.id, amount=10, date=date(2026, 5, 1)),
        ])
        db.commit()
        assert [(c["label"], c["amount"]) for c in _state(client, treasurer)["cash"]] == [("Karl", 20), ("Altbestand", 500)]
        db.query(ClubExpense).filter_by(description="Altbestand").update({"date": date(2025, 12, 31)})
        db.commit()
        assert _facts(client, treasurer)["treasury"]["opening_cash"] == 500

    def test_closing_the_season_keeps_carried_over_debt_open(self, client: TestClient, treasurer, year):
        _sort(client, treasurer, year.opening, "opening")
        r = client.post("/api/v1/season/close", headers=treasurer, json={"year": 2026, "settle_member_ids": []})
        assert r.status_code == 201
        assert r.json()["total_penalties"] == 3 + 30 + 44
        assert _balances(client, treasurer)["Karl"] == -93
