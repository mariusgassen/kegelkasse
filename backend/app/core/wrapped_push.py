"""Year review push: tells the members that last year's review is out.

The app shows a year's review once the first evening of a later year is closed (``wrappedRelease``
in ``frontend/src/lib/wrapped.ts``). The push follows with the daily reminder run of the next day,
so that nobody gets it on their phone while the others are still bowling.
"""
import logging
from datetime import date, timedelta

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.i18n import t
from core.push import notify_user
from models.app_state import AppState
from models.club import Club
from models.evening import Evening
from models.user import User

logger = logging.getLogger(__name__)

# As long as the review stays in the news. Past that, a push would point at nothing.
NEWS_DAYS = 31


def released_review(db: Session, club_id: int, today: date) -> int | None:
    """The year whose review came out before ``today`` and is still in the news, or None."""
    closed = db.query(func.min(Evening.date)).filter(Evening.club_id == club_id, Evening.is_closed.is_(True))
    first = closed.filter(Evening.date >= date(today.year, 1, 1)).scalar()
    if first is None or not today - timedelta(days=NEWS_DAYS) <= first.date() < today:
        return None
    return today.year - 1


def _claim(db: Session, club_id: int, year: int) -> bool:
    """Record the announcement; False if it already went out, e.g. before the evening was reopened."""
    key = f"wrapped_announced:{club_id}:{year}"
    if db.get(AppState, key):
        return False
    db.add(AppState(key=key, value=date.today().isoformat()))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    return True


def announce_wrapped(db: Session, club: Club, today: date) -> int:
    """Notify every member who has a review of the released year; returns how many were notified."""
    from api.v1.stats import wrapped_years  # lazy: api layer imports core
    year = released_review(db, club.id, today)
    if year is None or not _claim(db, club.id, year):
        return 0
    users = db.query(User).filter(
        User.club_id == club.id, User.is_active.is_(True), User.regular_member_id.isnot(None)).all()
    sent = 0
    email_cache: dict = {}
    telegram_cache: dict = {}
    for user in users:
        if year not in wrapped_years(db, club.id, user.regular_member_id):
            continue
        sent += notify_user(
            db, user,
            t(user.preferred_locale, "wrapped.push.title", year=year),
            t(user.preferred_locale, "wrapped.push.body"),
            "/#committee",
            category="committee",
            email_cache=email_cache, telegram_cache=telegram_cache,
        )
    logger.info("Announced year review %s of club %s to %d member(s)", year, club.id, sent)
    return sent
