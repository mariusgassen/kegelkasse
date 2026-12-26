"""Unit tests for backend/app/services/treasury.py — Decimal precision and canonical balances."""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from models.club import Club, ClubSettings
from models.evening import Evening, EveningPlayer, RegularMember
from models.payment import MemberPayment
from models.penalty import PenaltyLog, PenaltyMode
from models.user import User
from services.membership import before_leave, memberships, set_memberships, was_guest
from services.treasury import (
    compute_guest_balances,
    compute_member_balance_map,
    compute_member_balances,
    compute_single_member_balance,
    penalty_euro,
    penalty_euro_decimal,
    round_money,
    to_decimal,
)


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    yield
    db.query(MemberPayment).filter(MemberPayment.club_id == club.id).delete(synchronize_session=False)
    evening_ids = [r[0] for r in db.query(Evening.id).filter(Evening.club_id == club.id).all()]
    if evening_ids:
        db.query(PenaltyLog).filter(PenaltyLog.evening_id.in_(evening_ids)).delete(synchronize_session=False)
        db.query(EveningPlayer).filter(EveningPlayer.evening_id.in_(evening_ids)).delete(synchronize_session=False)
        db.query(Evening).filter(Evening.id.in_(evening_ids)).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    db.commit()


class TestMoneyPrecision:
    def test_decimal_avoids_float_drift(self):
        # Float math gets half-cent cases wrong: 2.01 / 2 is 1.00499999… as a float.
        assert round(2.01 / 2, 2) == 1.0
        assert round_money(to_decimal(2.01) / 2) == 1.01
        # …and leaks representation error into sums.
        assert sum([0.1] * 3) != 0.3
        assert sum((to_decimal(0.1) for _ in range(3)), Decimal("0")) == Decimal("0.3")

    def test_half_up_rounding_and_negative_zero(self):
        assert round_money(Decimal("1.005")) == 1.01
        assert round_money(Decimal("-0.001")) == 0.0

    def test_penalty_euro_count_mode(self):
        log = PenaltyLog(
            evening_id=1,
            player_name="A",
            penalty_type_name="Klingel",
            amount=3,
            mode=PenaltyMode.count,
            unit_amount=0.10,
            client_timestamp=1.0,
        )
        assert penalty_euro_decimal(log) == Decimal("0.30")
        assert penalty_euro(log) == 0.3

    def test_before_leave_handles_naive_and_aware(self):
        naive = datetime(2025, 5, 1, 19, 0)
        aware = datetime(2025, 6, 1, 0, 0, tzinfo=timezone.utc)
        assert before_leave(naive, aware) is True
        assert before_leave(aware, naive) is False
        assert before_leave(naive, None) is False

    def test_before_leave_converts_other_timezones_to_utc(self):
        cest = timezone(timedelta(hours=2))
        # 01:00 CEST on 1 June is still 31 May 23:00 UTC — i.e. before a 1 June 00:00 UTC exit.
        evening = datetime(2025, 6, 1, 1, 0, tzinfo=cest)
        left_at = datetime(2025, 6, 1, 0, 0)
        assert before_leave(evening, left_at) is True


class TestCanonicalBalances:
    def test_single_and_club_balances_match_with_writeoffs_and_deleted(
        self, db: Session, club: Club, user: User
    ):
        member = RegularMember(club_id=club.id, name="Precision Paul")
        db.add(member)
        db.commit()
        db.refresh(member)

        evening = Evening(club_id=club.id, date=datetime(2026, 2, 10, 19, 0, tzinfo=timezone.utc), created_by=user.id)
        db.add(evening)
        db.commit()
        db.refresh(evening)

        player = EveningPlayer(evening_id=evening.id, regular_member_id=member.id, name="Precision Paul")
        db.add(player)
        db.commit()
        db.refresh(player)

        # Classic float trap: 0.10 + 0.20 + 0.30 = 0.60
        for amt in (0.10, 0.20, 0.30):
            db.add(
                PenaltyLog(
                    evening_id=evening.id,
                    player_id=player.id,
                    player_name="Precision Paul",
                    penalty_type_name="Klein",
                    amount=amt,
                    mode=PenaltyMode.euro,
                    client_timestamp=1.0,
                    created_by=user.id,
                )
            )
        # Soft-deleted penalty and soft-deleted payment must both be ignored
        db.add(
            PenaltyLog(
                evening_id=evening.id,
                player_id=player.id,
                player_name="Precision Paul",
                penalty_type_name="Storno",
                amount=99.0,
                mode=PenaltyMode.euro,
                is_deleted=True,
                client_timestamp=2.0,
                created_by=user.id,
            )
        )
        db.add(
            MemberPayment(
                club_id=club.id,
                regular_member_id=member.id,
                amount=0.40,
                created_by=user.id,
            )
        )
        db.add(
            MemberPayment(
                club_id=club.id,
                regular_member_id=member.id,
                amount=0.20,
                is_writeoff=True,
                created_by=user.id,
            )
        )
        db.add(
            MemberPayment(
                club_id=club.id,
                regular_member_id=member.id,
                amount=50.0,
                is_deleted=True,
                created_by=user.id,
            )
        )
        db.commit()

        club_rows = compute_member_balances(db, club.id)
        by_id = {r["regular_member_id"]: r for r in club_rows}
        single = compute_single_member_balance(db, club.id, member.id)
        balance_map = compute_member_balance_map(db, club.id)

        assert by_id[member.id]["penalty_total"] == 0.6
        assert by_id[member.id]["payments_total"] == 0.6
        assert by_id[member.id]["writeoff_total"] == 0.2
        assert by_id[member.id]["balance"] == 0.0
        assert single == {
            "regular_member_id": member.id,
            "penalty_total": 0.6,
            "payments_total": 0.6,
            "writeoff_total": 0.2,
            "balance": 0.0,
        }
        assert balance_map[member.id] == 0.0

    def test_guest_cap_applied_only_after_leave(self, db: Session, club: Club, user: User):
        settings = db.query(ClubSettings).filter(ClubSettings.club_id == club.id).first()
        if not settings:
            settings = ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0})
            db.add(settings)
        else:
            settings.extra = {**(settings.extra or {}), "guest_penalty_cap": 5.0}
        db.commit()

        guest = RegularMember(
            club_id=club.id,
            name="Ex Member",
            is_guest=True,
            deactivated_at=datetime(2026, 3, 1, 0, 0, tzinfo=timezone.utc),
        )
        db.add(guest)
        db.commit()
        db.refresh(guest)

        ev_before = Evening(club_id=club.id, date=datetime(2026, 2, 1, 19, 0, tzinfo=timezone.utc), created_by=user.id)
        ev_after = Evening(club_id=club.id, date=datetime(2026, 4, 1, 19, 0, tzinfo=timezone.utc), created_by=user.id)
        db.add_all([ev_before, ev_after])
        db.commit()
        db.refresh(ev_before)
        db.refresh(ev_after)

        p1 = EveningPlayer(evening_id=ev_before.id, regular_member_id=guest.id, name="Ex Member")
        p2 = EveningPlayer(evening_id=ev_after.id, regular_member_id=guest.id, name="Ex Member")
        db.add_all([p1, p2])
        db.commit()
        db.refresh(p1)
        db.refresh(p2)

        # Before exit: 8 € uncapped; after exit: 9 € capped to 5 € → total 13 €
        db.add_all([
            PenaltyLog(
                evening_id=ev_before.id, player_id=p1.id, player_name="Ex Member",
                penalty_type_name="A", amount=8.0, mode=PenaltyMode.euro, client_timestamp=1.0, created_by=user.id,
            ),
            PenaltyLog(
                evening_id=ev_after.id, player_id=p2.id, player_name="Ex Member",
                penalty_type_name="B", amount=9.0, mode=PenaltyMode.euro, client_timestamp=2.0, created_by=user.id,
            ),
        ])
        db.commit()

        rows = compute_guest_balances(db, club.id)
        assert len(rows) == 1
        assert rows[0]["penalty_total"] == pytest.approx(13.0)
        assert rows[0]["balance"] == pytest.approx(-13.0)


class TestYearModeAndGuests:
    def test_year_mode_reports_writeoffs_of_that_year(self, db: Session, club: Club, user: User):
        member = RegularMember(club_id=club.id, name="Year Writeoff")
        db.add(member)
        db.commit()
        db.refresh(member)
        db.add_all([
            MemberPayment(club_id=club.id, regular_member_id=member.id, amount=3.0, is_writeoff=True,
                          created_by=user.id, created_at=datetime(2025, 6, 1, tzinfo=timezone.utc)),
            MemberPayment(club_id=club.id, regular_member_id=member.id, amount=7.0, is_writeoff=True,
                          created_by=user.id, created_at=datetime(2024, 6, 1, tzinfo=timezone.utc)),
        ])
        db.commit()

        row = {r["regular_member_id"]: r for r in compute_member_balances(db, club.id, year=2025)}[member.id]
        assert row["payments_total"] == 3.0
        assert row["writeoff_total"] == 3.0

    def test_single_balance_of_guest_matches_guest_list(self, db: Session, club: Club, user: User):
        settings = db.query(ClubSettings).filter(ClubSettings.club_id == club.id).first()
        if not settings:
            db.add(ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5.0}))
        else:
            settings.extra = {**(settings.extra or {}), "guest_penalty_cap": 5.0}
        guest = RegularMember(club_id=club.id, name="Capped Guest", is_guest=True)
        db.add(guest)
        db.commit()
        db.refresh(guest)
        ev = Evening(club_id=club.id, date=datetime(2026, 4, 1, 19, 0, tzinfo=timezone.utc), created_by=user.id)
        db.add(ev)
        db.commit()
        db.refresh(ev)
        p = EveningPlayer(evening_id=ev.id, regular_member_id=guest.id, name="Capped Guest")
        db.add(p)
        db.commit()
        db.refresh(p)
        db.add(PenaltyLog(
            evening_id=ev.id, player_id=p.id, player_name="Capped Guest", penalty_type_name="X",
            amount=9.0, mode=PenaltyMode.euro, client_timestamp=1.0, created_by=user.id,
        ))
        db.commit()

        single = compute_single_member_balance(db, club.id, guest.id)
        listed = {r["regular_member_id"]: r for r in compute_guest_balances(db, club.id)}[guest.id]
        assert single["penalty_total"] == listed["penalty_total"] == 5.0
        assert single["balance"] == listed["balance"] == -5.0


class TestMemberships:
    def _member(self, **kw) -> RegularMember:
        return RegularMember(name="X", **{"is_guest": False, "past_memberships": [], **kw})

    def test_every_spell_counts(self):
        m = self._member(joined_at=datetime(2026, 1, 1), past_memberships=[{"from": "2024-01-01", "to": "2024-06-01"}])
        days = [(2023, 12, 1), (2024, 3, 1), (2024, 6, 1), (2025, 1, 1), (2026, 1, 1)]
        assert [was_guest(m, datetime(*d, 20)) for d in days] == [True, False, True, True, False]

    def test_set_and_read_back(self):
        m = self._member(is_guest=True, joined_at=datetime(2023, 1, 1), deactivated_at=datetime(2025, 5, 5, 13, 30),
                         past_memberships=[{"from": None, "to": "2021-01-01"}])
        spells = [(None, date(2020, 1, 1)), (date(2024, 1, 1), date(2025, 5, 5))]
        set_memberships(m, spells)
        assert memberships(m) == [{"from": None, "to": "2020-01-01"}, {"from": "2024-01-01", "to": "2025-05-05"}]
        assert m.deactivated_at == datetime(2025, 5, 5, 13, 30)  # same day: the time stays
        set_memberships(m, [])
        assert (memberships(m), m.joined_at, m.deactivated_at) == ([], None, None)

    @pytest.mark.parametrize("member, spells", [
        ({}, []),
        ({}, [(date(2024, 1, 1), date(2025, 1, 1))]),
        ({}, [(None, date(2025, 1, 1)), (date(2024, 1, 1), None)]),
        ({}, [(None, date(2025, 1, 1)), (None, None)]),
        ({}, [(None, None), (date(2024, 1, 1), None)]),
        ({"is_guest": True}, [(date(2024, 1, 1), None)]),
        ({"is_guest": True}, [(date(2024, 1, 1), date(2023, 1, 1))]),
        ({"is_guest": True}, [(date(2024, 1, 1), date(2099, 1, 1))]),
        ({"deactivated_at": datetime(2025, 1, 1)}, []),
        # New spells take joining, leaving or rejoining
        ({"is_guest": True}, [(date(2024, 1, 1), date(2025, 1, 1))]),
        ({}, [(None, date(2024, 1, 1)), (date(2025, 1, 1), None)]),
        ({"is_guest": True, "deactivated_at": datetime(2025, 1, 1)},
         [(None, date(2023, 1, 1)), (date(2024, 1, 1), date(2025, 1, 1))]),
    ])
    def test_refuses_what_does_not_fit(self, member, spells):
        with pytest.raises(ValueError):
            set_memberships(self._member(**member), spells)
