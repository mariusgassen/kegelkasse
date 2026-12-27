"""The same penalties add up to the same total everywhere, also with sums entered from paper."""
from datetime import date, datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from api.v1 import wrapped_prep
from core.security import create_access_token, get_password_hash
from models.audit import AuditLog
from models.club import Club, ClubSettings
from models.evening import Evening, EveningPlayer, RegularMember
from models.game import Game
from models.payment import ClubExpense, MemberPayment
from models.penalty import PenaltyLog
from models.user import User, UserRole

FEBRUARY = datetime(2026, 2, 10, 20, tzinfo=timezone.utc)
MARCH = datetime(2026, 3, 10, 20, tzinfo=timezone.utc)
APRIL = datetime(2026, 4, 14, 20, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club, monkeypatch):
    monkeypatch.setattr(wrapped_prep, "wall_now", lambda: datetime(2026, 12, 27, 12, tzinfo=timezone.utc))
    yield
    db.rollback()
    for model in (AuditLog, Game, ClubExpense, MemberPayment, PenaltyLog, EveningPlayer, Evening,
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
                    ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5})])
        db.flush()
        self.february = self.evening(club, FEBRUARY, self.karl, self.tina, self.gustav)
        self.march = self.evening(club, MARCH, self.karl, self.tina)
        self.april = self.evening(club, APRIL, self.karl)
        self.book(self.february, self.karl, 90, "Nachtrag")
        self.book(self.february, self.tina, 30, "Nachtrag")
        self.book(self.february, self.gustav, 9, "Nachtrag")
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


def _facts(client, headers) -> dict:
    return client.get("/api/v1/wrapped-prep/2026", headers=headers).json()["facts"]


class TestYearSums:
    def test_all_ways_of_adding_up_agree(self, client: TestClient, db: Session, treasurer, year):
        """Also with somebody who came as a guest first and joined during the year."""
        year.tina.joined_at = datetime(2026, 3, 1)
        year.book(year.march, year.tina, 2, "Pudel")
        db.commit()
        facts = _facts(client, treasurer)
        assert facts["sums"] == dict.fromkeys(("club", "members_and_guests", "evenings", "types"), 178)
        # Tina (30) and Gustav (9) pay 5 each as guests
        assert facts["club"]["pays_total"] == 178 - 25 - 4
        report = client.get("/api/v1/reports/data?year=2026", headers=treasurer).json()
        assert report["summary"]["total_penalties"] == facts["club"]["pays_total"]

    def test_the_cap_also_holds_for_guests_without_an_account(self, client: TestClient, db: Session, treasurer, year):
        player = EveningPlayer(evening_id=year.april.id, name="Laufkundschaft")
        db.add(player)
        db.flush()
        db.add(PenaltyLog(evening_id=year.april.id, player_id=player.id, player_name=player.name,
                          penalty_type_name="Pudel", amount=20, client_timestamp=1))
        db.commit()
        report = client.get("/api/v1/reports/data?year=2026", headers=treasurer).json()
        assert report["summary"]["total_penalties"] == 90 + 30 + 5 + 3 + 44 + 5
        assert _facts(client, treasurer)["club"]["pays_total"] == report["summary"]["total_penalties"]

    def test_marks_evenings_kept_on_paper(self, client: TestClient, db: Session, treasurer, year):
        """A correction next to ordinary penalties does not make one, and a game does not unmake it."""
        year.book(year.march, year.tina, 30, "Nachtrag")
        db.add(Game(evening_id=year.march.id, name="Fuchsjagd", status="finished", client_timestamp=1))
        db.commit()
        assert [e["only_sums"] for e in _facts(client, treasurer)["evenings"]] == [False, True, False]

    def test_opening_balances_dated_the_year_before(self, client: TestClient, db: Session, club: Club, treasurer, year):
        eve = date(2025, 12, 31)
        db.add_all([
            ClubExpense(club_id=club.id, amount=-980, description="Kassenstand", date=eve),
            MemberPayment(club_id=club.id, regular_member_id=year.karl.id, amount=50, date=eve),
            MemberPayment(club_id=club.id, regular_member_id=year.tina.id, amount=-30, date=eve),
        ])
        db.commit()
        treasury = _facts(client, treasurer)["treasury"]
        assert (treasury["opening_cash"], treasury["deposits"], treasury["payouts"], treasury["other_income"],
                treasury["closing_cash"]) == (1000, 0, 0, 0, 1000)
        balances = client.get("/api/v1/club/member-balances", headers=treasurer).json()
        assert {b["name"]: b["balance"] for b in balances} == {"Karl": 50 - 93, "Tina": -30 - 30, "Eileen": -44}


class TestAbsenceFees:
    def test_only_for_members_of_that_day(self, client: TestClient, db: Session, treasurer, year):
        """Recalculating an old evening does not charge somebody who joined later."""
        year.eileen.joined_at = datetime(2026, 3, 1)
        db.commit()
        for e in (year.february, year.march):
            assert client.post(f"/api/v1/evening/{e.id}/absence-penalties", headers=treasurer).status_code == 200
        fees = db.query(PenaltyLog).filter_by(regular_member_id=year.eileen.id, penalty_type_name="Abwesenheit").all()
        assert [fee.evening_id for fee in fees] == [year.march.id]
