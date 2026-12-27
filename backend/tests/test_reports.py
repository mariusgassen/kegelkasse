"""
Tests for the report export endpoint:
  GET /reports/export?format=xlsx
  GET /reports/data   (JSON the app renders into its PDF)
"""
import pytest
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from core.security import create_access_token, get_password_hash
from models.club import Club
from models.evening import Evening, EveningPlayer, RegularMember
from models.penalty import PenaltyLog, PenaltyType
from models.user import User, UserRole


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    yield
    from models.drink import DrinkRound
    from models.game import Game, GameThrowLog
    from models.evening import EveningHighlight
    from models.payment import MemberPayment, ClubExpense
    evenings = db.query(Evening).filter(Evening.club_id == club.id).all()
    for e in evenings:
        db.query(GameThrowLog).filter(GameThrowLog.game_id.in_(
            db.query(Game.id).filter(Game.evening_id == e.id)
        )).delete(synchronize_session=False)
        db.query(PenaltyLog).filter(PenaltyLog.evening_id == e.id).delete(synchronize_session=False)
        db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).delete(synchronize_session=False)
        db.query(DrinkRound).filter(DrinkRound.evening_id == e.id).delete(synchronize_session=False)
        db.query(Game).filter(Game.evening_id == e.id).delete(synchronize_session=False)
        db.query(EveningHighlight).filter(EveningHighlight.evening_id == e.id).delete(synchronize_session=False)
    db.query(Evening).filter(Evening.club_id == club.id).delete(synchronize_session=False)
    db.query(PenaltyType).filter(PenaltyType.club_id == club.id).delete(synchronize_session=False)
    db.query(MemberPayment).filter(MemberPayment.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubExpense).filter(ClubExpense.club_id == club.id).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def admin_user(db: Session, club: Club) -> User:
    u = User(
        email="reportadmin@test.de",
        name="Report Admin",
        hashed_password=get_password_hash("pass"),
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


# ---------------------------------------------------------------------------
# GET /reports/export
# ---------------------------------------------------------------------------

class TestExportReport:
    def test_xlsx_format_returns_excel(self, client, admin_headers):
        r = client.get("/api/v1/reports/export?format=xlsx", headers=admin_headers)
        assert r.status_code == 200
        ct = r.headers["content-type"]
        assert "spreadsheetml" in ct or "officedocument" in ct
        # Excel files start with PK (zip header)
        assert r.content[:2] == b"PK"

    def test_pdf_format_is_no_longer_served(self, client, admin_headers):
        # The PDF is built in the app from /reports/data.
        r = client.get("/api/v1/reports/export?format=pdf", headers=admin_headers)
        assert r.status_code == 400

    def test_default_format_is_xlsx(self, client, admin_headers):
        r = client.get("/api/v1/reports/export", headers=admin_headers)
        assert r.status_code == 200
        assert r.content[:2] == b"PK"

    def test_invalid_format_returns_400(self, client, admin_headers):
        r = client.get("/api/v1/reports/export?format=csv", headers=admin_headers)
        assert r.status_code == 400

    def test_member_cannot_export(self, client, auth_headers):
        r = client.get("/api/v1/reports/export", headers=auth_headers)
        assert r.status_code == 403

    def test_401_without_auth(self, client):
        r = client.get("/api/v1/reports/export")
        assert r.status_code == 401

    def test_year_filter_xlsx(self, client, admin_headers):
        r = client.get("/api/v1/reports/export?format=xlsx&year=2025", headers=admin_headers)
        assert r.status_code == 200
        assert r.content[:2] == b"PK"

    def test_xlsx_content_disposition_contains_filename(self, client, admin_headers):
        r = client.get("/api/v1/reports/export?format=xlsx", headers=admin_headers)
        cd = r.headers.get("content-disposition", "")
        assert "kegelkasse_report" in cd
        assert ".xlsx" in cd

    def test_export_with_data(self, client, admin_headers, db, club, admin_user):
        """Ensure export works correctly when there is actual data in the DB."""
        import time
        from models.penalty import PenaltyMode
        member = RegularMember(club_id=club.id, name="Export Test Member", is_active=True)
        db.add(member)
        db.flush()
        evening = Evening(club_id=club.id, date=datetime(2025, 3, 1), is_closed=True)
        db.add(evening)
        db.flush()
        player = EveningPlayer(evening_id=evening.id, regular_member_id=member.id, name="Export Test Member")
        db.add(player)
        db.flush()
        log = PenaltyLog(
            evening_id=evening.id,
            player_id=player.id,
            player_name="Export Test Member",
            penalty_type_name="Strafe",
            amount=2.0,
            unit_amount=2.0,
            mode=PenaltyMode.euro,
            client_timestamp=time.time() * 1000,
        )
        db.add(log)
        db.commit()
        r = client.get("/api/v1/reports/export?format=xlsx", headers=admin_headers)
        assert r.status_code == 200
        assert r.content[:2] == b"PK"


# ---------------------------------------------------------------------------
# GET /reports/data
# ---------------------------------------------------------------------------

class TestReportData:
    def test_requires_auth(self, client):
        assert client.get("/api/v1/reports/data").status_code == 401

    def test_member_allowed(self, client, auth_headers):
        assert client.get("/api/v1/reports/data", headers=auth_headers).status_code == 200

    def test_empty_club_has_full_shape(self, client, admin_headers):
        r = client.get("/api/v1/reports/data", headers=admin_headers)
        assert r.status_code == 200
        body = r.json()
        assert body["period_label"] == "Gesamt"
        assert body["summary"]["evenings"] == 0
        assert body["bookings"] == []
        assert body["evenings"] == []
        assert body["monthly"]["months"] == []

    def test_year_sets_period_label(self, client, admin_headers):
        r = client.get("/api/v1/reports/data?year=2025", headers=admin_headers)
        assert r.json()["period_label"] == "2025"

    def test_aggregates_penalties_per_member(self, client, admin_headers, db, club):
        import time
        from models.penalty import PenaltyMode
        member = RegularMember(club_id=club.id, name="Data Member", nickname="Dati", is_active=True)
        db.add(member)
        db.flush()
        evening = Evening(club_id=club.id, date=datetime(2025, 3, 1), venue="Bahn 1", is_closed=True)
        db.add(evening)
        db.flush()
        player = EveningPlayer(evening_id=evening.id, regular_member_id=member.id, name="Data Member")
        db.add(player)
        db.flush()
        db.add(PenaltyLog(
            evening_id=evening.id, player_id=player.id, player_name="Data Member",
            penalty_type_name="Strafe", amount=2.5, unit_amount=2.5, mode=PenaltyMode.euro,
            client_timestamp=time.time() * 1000,
        ))
        db.commit()

        body = client.get("/api/v1/reports/data?year=2025", headers=admin_headers).json()

        assert body["summary"]["total_penalties"] == 2.5
        assert body["summary"]["evenings"] == 1
        acct = next(a for a in body["accounts"] if a["name"] == "Data Member")
        assert acct["nickname"] == "Dati"
        assert acct["penalties"] == 2.5
        assert acct["balance"] == -2.5
        assert {"nickname": "Dati", "type": "Strafe", "count": 1, "total": 2.5} in body["penalties_by_person"]
        assert body["evenings"][0]["venue"] == "Bahn 1"
        assert body["evenings"][0]["penalties"] == 2.5
        assert body["monthly"]["months"] == ["Mrz"]
        row = next(m for m in body["monthly"]["regular"] if m["name"] == "Dati")
        assert row["months"] == [2.5]


class TestReportDataCapsAndActive:
    """Guest cap, deactivated members and soft-deleted bookings in GET /reports/data."""

    def _evening_with_penalties(self, db, club, member, amounts, day=1):
        import time
        from models.penalty import PenaltyMode
        evening = Evening(club_id=club.id, date=datetime(2025, 3, day), venue="Bahn", is_closed=True)
        db.add(evening)
        db.flush()
        player = EveningPlayer(evening_id=evening.id, regular_member_id=member.id, name=member.name)
        db.add(player)
        db.flush()
        for a in amounts:
            db.add(PenaltyLog(
                evening_id=evening.id, player_id=player.id, player_name=member.name,
                penalty_type_name="Strafe", amount=a, unit_amount=a, mode=PenaltyMode.euro,
                client_timestamp=time.time() * 1000,
            ))
        db.commit()

    def test_guest_penalties_are_capped_per_evening_everywhere(self, client, admin_headers, db, club):
        from models.club import ClubSettings
        settings = db.query(ClubSettings).filter(ClubSettings.club_id == club.id).first()
        if settings is None:
            settings = ClubSettings(club_id=club.id, extra={})
            db.add(settings)
        settings.extra = {**(settings.extra or {}), "guest_penalty_cap": 5.0}
        guest = RegularMember(club_id=club.id, name="Gast G", is_active=True, is_guest=True)
        db.add(guest)
        db.commit()
        self._evening_with_penalties(db, club, guest, [4.0, 4.0, 4.0], day=1)  # 12 raw -> 5
        self._evening_with_penalties(db, club, guest, [2.0], day=8)  # under the cap -> 2

        body = client.get("/api/v1/reports/data?year=2025", headers=admin_headers).json()

        assert body["summary"]["total_penalties"] == 7.0
        assert [e["penalties"] for e in body["evenings"]] == [2.0, 5.0]
        row = next(m for m in body["monthly"]["guests"] if m["name"] == "Gast G")
        assert row["months"] == [7.0]
        assert row["penalties"] == 7.0
        assert body["monthly"]["guest_penalty_cap"] == 5.0
        db.delete(settings)
        db.commit()

    def test_deactivated_member_not_counted_as_active_but_keeps_account(self, client, admin_headers, db, club):
        db.add_all([
            RegularMember(club_id=club.id, name="Aktiv", is_active=True),
            RegularMember(club_id=club.id, name="Weg", is_active=True, deactivated_at=datetime(2025, 2, 1)),
        ])
        db.commit()
        body = client.get("/api/v1/reports/data", headers=admin_headers).json()
        assert body["summary"]["members"] == 1
        acct = {a["name"]: a for a in body["accounts"]}
        assert acct["Weg"]["deactivated"] is True
        assert acct["Aktiv"]["deactivated"] is False

    def test_deleted_payments_are_excluded(self, client, admin_headers, db, club):
        from models.payment import MemberPayment
        m = RegularMember(club_id=club.id, name="Zahler", is_active=True)
        db.add(m)
        db.flush()
        db.add_all([
            MemberPayment(club_id=club.id, regular_member_id=m.id, amount=10.0),
            MemberPayment(club_id=club.id, regular_member_id=m.id, amount=99.0, is_deleted=True),
        ])
        db.commit()
        body = client.get("/api/v1/reports/data", headers=admin_headers).json()
        assert body["summary"]["total_payments"] == 10.0
        assert len(body["bookings"]) == 1

    def test_kassenstand_is_cash_minus_expenses_and_member_credit_like_the_kasse(self, client, admin_headers, db, club):
        from models.payment import MemberPayment, ClubExpense
        m = RegularMember(club_id=club.id, name="Kassierer", is_active=True)
        db.add(m)
        db.flush()
        self._evening_with_penalties(db, club, m, [50.0])
        db.add_all([
            MemberPayment(club_id=club.id, regular_member_id=m.id, amount=100.0),
            MemberPayment(club_id=club.id, regular_member_id=m.id, amount=30.0, is_writeoff=True),
            ClubExpense(club_id=club.id, description="Bahn", amount=40.0),
        ])
        db.commit()
        body = client.get("/api/v1/reports/data", headers=admin_headers).json()
        # 50 penalties, 100 cash + 30 write-off → 80 member credit; write-offs & credit are not club cash:
        # 100 paid in - 80 credit - 40 expenses = -20.0
        assert body["summary"]["total_credit"] == 80.0
        assert body["summary"]["kassenstand"] == -20.0
        assert body["summary"]["total_payments"] == 100.0
        assert any(b["type"] == "Abschreibung" for b in body["bookings"])

    def test_booking_date_wins_over_created_at(self, client, admin_headers, db, club):
        from datetime import date
        from models.payment import MemberPayment
        m = RegularMember(club_id=club.id, name="Datum", is_active=True)
        db.add(m)
        db.flush()
        db.add(MemberPayment(club_id=club.id, regular_member_id=m.id, amount=10.0, date=date(2020, 3, 5)))
        db.commit()
        body = client.get("/api/v1/reports/data?year=2020", headers=admin_headers).json()
        assert body["summary"]["total_payments"] == 10.0
        assert body["bookings"][0]["date"] == "05.03.2020"
        acc = next(a for a in body["accounts"] if a["name"] == "Datum")
        assert acc["months"][0]["payments"] == 10.0
        other = client.get("/api/v1/reports/data?year=2019", headers=admin_headers).json()
        assert other["summary"]["total_payments"] == 0

    def test_account_month_balances_are_running_and_in_excel(self, client, admin_headers, db, club):
        import io
        from openpyxl import load_workbook
        from models.payment import MemberPayment
        m = RegularMember(club_id=club.id, name="Konto", is_active=True)
        db.add(m)
        db.flush()
        self._evening_with_penalties(db, club, m, [50.0])
        db.add(MemberPayment(club_id=club.id, regular_member_id=m.id, amount=20.0))
        db.commit()
        body = client.get("/api/v1/reports/data", headers=admin_headers).json()
        acc = next(a for a in body["accounts"] if a["name"] == "Konto")
        assert acc["months"][-1]["balance"] == acc["balance"] == -30.0
        assert sum(x["payments"] for x in acc["months"]) == 20.0
        assert sum(x["penalties"] for x in acc["months"]) == 50.0
        r = client.get("/api/v1/reports/export?format=xlsx", headers=admin_headers)
        wb = load_workbook(io.BytesIO(r.content))
        monthly = [[c.value for c in row] for row in wb["Konten pro Monat"].iter_rows(min_row=2)]
        assert any(row[0] == "Konto" and row[1] == "Einzahlung" for row in monthly)
        schulden = [row for row in monthly if row[1] == "Schulden" and not row[0]]
        assert any(sum(v for v in row[2:] if v) == 50.0 for row in schulden)
        assert not [c.value for c in wb["Konten pro Monat"][1]][1]
        ws = wb["Mitglieder-Konten"]
        header = [c.value for c in ws[1]]
        assert any(str(h).startswith("Saldo Ende") for h in header)
        rows5 = [[c.value for c in row] for row in wb["Strafen nach Abend"].iter_rows(min_row=2)]
        # one heading row per evening carrying its total (column G), then the penalties
        assert rows5[0][6] == 50.0 and rows5[0][2] is None
        assert "Offen (€)" in header

    def test_guest_cap_only_applies_from_the_exit_on(self, client, admin_headers, db, club):
        from models.club import ClubSettings
        settings = db.query(ClubSettings).filter(ClubSettings.club_id == club.id).first()
        if settings is None:
            settings = ClubSettings(club_id=club.id, extra={})
            db.add(settings)
        settings.extra = {**(settings.extra or {}), "guest_penalty_cap": 5.0}
        ex = RegularMember(club_id=club.id, name="Ex", is_active=True, is_guest=True,
                           deactivated_at=datetime(2025, 3, 5))
        db.add(ex)
        db.commit()
        self._evening_with_penalties(db, club, ex, [4.0, 4.0, 4.0], day=1)   # as member: 12 in full
        self._evening_with_penalties(db, club, ex, [4.0, 4.0, 4.0], day=10)  # as guest: capped to 5
        body = client.get("/api/v1/reports/data?year=2025", headers=admin_headers).json()
        assert body["summary"]["total_penalties"] == 17.0
        db.delete(settings)
        db.commit()

    def test_bookings_name_income_and_payouts_and_show_gross_expenses(self, client, admin_headers, db, club):
        import io
        from openpyxl import load_workbook
        from models.payment import MemberPayment, ClubExpense
        m = RegularMember(club_id=club.id, name="Kassierer", is_active=True)
        db.add(m)
        db.flush()
        db.add_all([
            MemberPayment(club_id=club.id, regular_member_id=m.id, amount=100.0),
            MemberPayment(club_id=club.id, regular_member_id=m.id, amount=-15.0),
            ClubExpense(club_id=club.id, description="Bahn", amount=40.0),
            ClubExpense(club_id=club.id, description="Zuschuss", amount=-30.0),
        ])
        db.commit()
        body = client.get("/api/v1/reports/data", headers=admin_headers).json()
        assert {(b["type"], b["amount"]) for b in body["bookings"]} == {
            ("Einzahlung", 100.0), ("Auszahlung", -15.0), ("Ausgabe", -40.0), ("Einnahme", 30.0),
        }
        wb = load_workbook(io.BytesIO(client.get("/api/v1/reports/export?format=xlsx", headers=admin_headers).content))
        overview = {row[0].value: row[1].value for row in wb["Übersicht"].iter_rows(min_row=6, max_row=13)}
        assert overview["Ausgaben (gesamt)"] == "40,00 €"
        assert overview["Sonstige Einnahmen"] == "30,00 €"
        assert overview["Kassenbestand"] == "75,00 €"

    def test_kassenstand_includes_outstanding_debt(self, client, admin_headers, db, club):
        from models.payment import MemberPayment
        debtor = RegularMember(club_id=club.id, name="Schuldner", is_active=True)
        db.add(debtor)
        db.flush()
        self._evening_with_penalties(db, club, debtor, [50.0])
        db.add(MemberPayment(club_id=club.id, regular_member_id=debtor.id, amount=20.0))
        db.commit()
        body = client.get("/api/v1/reports/data", headers=admin_headers).json()
        # 20 paid + 30 open = 50
        assert body["summary"]["total_payments"] == 20.0
        assert body["summary"]["total_outstanding"] == 30.0
        assert body["summary"]["kassenstand"] == 50.0

    def test_a_single_open_cent_is_counted(self, client, admin_headers, db, club):
        from models.payment import MemberPayment
        m = RegularMember(club_id=club.id, name="Centschuldner", is_active=True)
        db.add(m)
        db.flush()
        self._evening_with_penalties(db, club, m, [68.63])
        db.add(MemberPayment(club_id=club.id, regular_member_id=m.id, amount=68.62))
        db.commit()
        body = client.get("/api/v1/reports/data", headers=admin_headers).json()
        assert body["summary"]["total_outstanding"] == 0.01

    def test_guest_cap_preserved_before_joined_at(self, client, admin_headers, db, club):
        from models.club import ClubSettings
        from models.penalty import PenaltyMode
        settings = db.query(ClubSettings).filter(ClubSettings.club_id == club.id).first()
        if settings is None:
            settings = ClubSettings(club_id=club.id, extra={})
            db.add(settings)
        settings.extra = {**(settings.extra or {}), "guest_penalty_cap": 5.0}
        promoted = RegularMember(
            club_id=club.id, name="Neumitglied", is_active=True, is_guest=False,
            joined_at=datetime(2025, 3, 5, tzinfo=timezone.utc),
        )
        db.add(promoted)
        db.commit()
        # Before join (Mar 1): 12€ regular penalties (capped to 5€) + 3€ absence penalty (ignored)
        self._evening_with_penalties(db, club, promoted, [4.0, 4.0, 4.0], day=1)
        ev_pre = db.query(Evening).filter(Evening.club_id == club.id).order_by(Evening.id.desc()).first()
        db.add(PenaltyLog(
            evening_id=ev_pre.id, player_id=None, regular_member_id=promoted.id,
            player_name=promoted.name, penalty_type_name="Abwesenheit",
            amount=3.0, unit_amount=3.0, mode=PenaltyMode.euro, client_timestamp=1.0,
        ))
        db.commit()
        # After join (Mar 10): 12€ counted in full
        self._evening_with_penalties(db, club, promoted, [4.0, 4.0, 4.0], day=10)
        try:
            body = client.get("/api/v1/reports/data?year=2025", headers=admin_headers).json()
            assert body["summary"]["total_penalties"] == 17.0
            acct = next(a for a in body["accounts"] if a["name"] == "Neumitglied")
            assert acct["penalties"] == 17.0
        finally:
            db.delete(settings)
            db.commit()

    def test_yearly_report_does_not_treat_prior_year_debt_payment_as_credit(self, client, admin_headers, db, club):
        from datetime import date
        import io
        from openpyxl import load_workbook
        from models.payment import MemberPayment
        from models.penalty import PenaltyMode
        m = RegularMember(club_id=club.id, name="Schuldner", is_active=True)
        db.add(m)
        db.flush()
        # 2025: 50€ penalty (helper creates 2025-03-01 evening); 2024: another 50€ penalty, 0 paid → -50€ balance at end of 2024
        self._evening_with_penalties(db, club, m, [50.0], day=1)
        ev_2024 = Evening(club_id=club.id, date=datetime(2024, 11, 1), venue="Bahn", is_closed=True)
        db.add(ev_2024)
        db.flush()
        ep_2024 = EveningPlayer(evening_id=ev_2024.id, regular_member_id=m.id, name=m.name)
        db.add(ep_2024)
        db.flush()
        db.add(PenaltyLog(
            evening_id=ev_2024.id, player_id=ep_2024.id, player_name=m.name,
            penalty_type_name="Strafe", amount=50.0, unit_amount=50.0, mode=PenaltyMode.euro,
            client_timestamp=1.0,
        ))
        # Pay 130€ in 2025: 50 settles 2024 debt, 50 settles 2025 penalty, 30 is real credit → bal_end = +30
        db.add(MemberPayment(club_id=club.id, regular_member_id=m.id, amount=130.0, date=date(2025, 4, 1)))
        db.commit()

        # 2024: 50€ open debt already counts into 2024 Kassenstand (50€).
        # 2025: 130€ paid − 30€ credit − 50€ settled prior-year open debt = 50€; sum across years = 100€ (all-time).
        body_2024 = client.get("/api/v1/reports/data?year=2024", headers=admin_headers).json()
        assert body_2024["summary"]["total_outstanding"] == 50.0
        assert body_2024["summary"]["kassenstand"] == 50.0

        body = client.get("/api/v1/reports/data?year=2025", headers=admin_headers).json()
        assert body["summary"]["total_payments"] == 130.0
        assert body["summary"]["total_credit"] == 30.0
        assert body["summary"]["total_outstanding"] == -50.0
        assert body["summary"]["kassenstand"] == 50.0

        # Excel overview: all-time vs year report labels and net assets
        r_all = client.get("/api/v1/reports/export?format=xlsx", headers=admin_headers)
        wb = load_workbook(io.BytesIO(r_all.content))
        overview = {row[0].value: row[1].value for row in wb["Übersicht"].iter_rows(min_row=6, max_row=13)}
        assert overview["Guthaben der Mitglieder"] == "30,00 €"
        assert overview["Offene Forderungen"] == "0,00 €"
        assert overview["Kassenbestand"] == "130,00 €"
        assert overview["Vereinsvermögen"] == "100,00 €"

        r_year = client.get("/api/v1/reports/export?format=xlsx&year=2025", headers=admin_headers)
        wb_year = load_workbook(io.BytesIO(r_year.content))
        overview_year = {row[0].value: row[1].value for row in wb_year["Übersicht"].iter_rows(min_row=6, max_row=13)}
        assert overview_year["Veränderung Guthaben der Mitglieder"] == "30,00 €"
        assert overview_year["Veränderung Offene Forderungen"] == "-50,00 €"
        assert overview_year["Veränderung Vereinsvermögen"] == "50,00 €"
