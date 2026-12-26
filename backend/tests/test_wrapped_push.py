"""Tests for app/core/wrapped_push.py: the push on the day after the first evening of the year."""
import asyncio
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from sqlalchemy.orm import Session

from core.reminders import send_all_reminders
from core.wrapped_push import announce_wrapped
from models.app_state import AppState
from models.club import Club
from models.evening import Evening, EveningPlayer, RegularMember
from models.push import NotificationLog
from models.user import User

FIRST = date(2027, 1, 8)
NEXT_DAY = FIRST + timedelta(days=1)


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club, user: User):
    db.query(NotificationLog).delete()  # other modules leave theirs in the shared database
    db.commit()
    yield
    db.rollback()
    user.regular_member_id = None
    user.preferred_locale = None
    db.commit()
    db.query(AppState).delete()
    db.query(NotificationLog).delete()
    db.query(EveningPlayer).delete()
    db.query(Evening).filter(Evening.club_id == club.id).delete()
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete()
    db.commit()


def _evening(db: Session, club: Club, day: date, closed: bool = True) -> Evening:
    e = Evening(club_id=club.id, is_closed=closed,
                date=datetime(day.year, day.month, day.day, 20, tzinfo=timezone.utc))
    db.add(e)
    db.commit()
    return e


@pytest.fixture()
def bowled_2026(db: Session, club: Club, user: User) -> Evening:
    """The signed-in member bowled in 2026, so there is a review for them."""
    member = RegularMember(club_id=club.id, name="Alice")
    db.add(member)
    db.commit()
    user.regular_member_id = member.id
    evening = _evening(db, club, date(2026, 12, 11))
    db.add(EveningPlayer(evening_id=evening.id, regular_member_id=member.id, name="Alice"))
    db.commit()
    return evening


def _logged(db: Session) -> list[NotificationLog]:
    return db.query(NotificationLog).all()


class TestAnnounceWrapped:
    def test_goes_out_once_on_the_day_after(self, db: Session, club: Club, user: User, bowled_2026: Evening):
        first = _evening(db, club, FIRST)
        assert announce_wrapped(db, club, FIRST) == 0
        assert announce_wrapped(db, club, NEXT_DAY) == 1
        [log] = _logged(db)
        assert (log.user_id, log.category, log.url) == (user.id, "committee", "/#committee")
        assert "2026" in log.title

        # Neither the next evening nor closing the first one again repeats it
        first.is_closed = False
        db.commit()
        _evening(db, club, date(2027, 1, 22))
        assert announce_wrapped(db, club, date(2027, 1, 23)) == 0

    def test_waits_for_the_evening_to_be_closed(self, db: Session, club: Club, bowled_2026: Evening):
        first = _evening(db, club, FIRST, closed=False)
        assert announce_wrapped(db, club, NEXT_DAY) == 0
        first.is_closed = True
        db.commit()
        assert announce_wrapped(db, club, NEXT_DAY + timedelta(days=3)) == 1

    def test_silent_before_the_new_year(self, db: Session, club: Club, bowled_2026: Evening):
        assert announce_wrapped(db, club, date(2026, 12, 12)) == 0
        assert announce_wrapped(db, club, date(2027, 1, 2)) == 0

    def test_silent_once_it_left_the_news(self, db: Session, club: Club, bowled_2026: Evening):
        _evening(db, club, FIRST)
        assert announce_wrapped(db, club, FIRST + timedelta(days=32)) == 0
        assert announce_wrapped(db, club, FIRST + timedelta(days=31)) == 1

    def test_skips_members_without_a_review(self, db: Session, club: Club, user: User):
        member = RegularMember(club_id=club.id, name="Neu")
        db.add(member)
        db.commit()
        user.regular_member_id = member.id
        db.commit()
        _evening(db, club, FIRST)
        assert announce_wrapped(db, club, NEXT_DAY) == 0
        assert _logged(db) == []

    def test_uses_the_members_language(self, db: Session, club: Club, user: User, bowled_2026: Evening):
        user.preferred_locale = "en"
        _evening(db, club, FIRST)
        assert announce_wrapped(db, club, NEXT_DAY) == 1
        assert "year review" in _logged(db)[0].title

    def test_runs_daily_even_without_club_settings(self, db: Session, club: Club):
        with patch("core.reminders.announce_wrapped", return_value=0) as announce:
            asyncio.run(send_all_reminders(db))
        assert club.id in [call.args[1].id for call in announce.call_args_list]
