"""Recurring evenings ("every 2nd Friday of the month").

A series is a rule, its evenings are ordinary ScheduledEvening rows. They are created only
SERIES_HORIZON_DAYS ahead; the daily job moves that window along, so an open-ended series runs on
without anyone renewing it and without flooding the calendar.

``generated_until`` is the watermark: a day up to it is never created again. That is what lets a
single evening be moved or cancelled without the series bringing it back.
"""
import logging
from collections.abc import Iterator
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal, Optional

from sqlalchemy.orm import Session

from core.clubtime import wall_now
from models.evening import Evening
from models.schedule import EveningSeries, ScheduledEvening

logger = logging.getLogger(__name__)

SERIES_HORIZON_DAYS = 365

SeriesRepeat = Literal["week1", "week2", "week4", "month_nth", "month_last"]
_WEEKS = {"week1": 1, "week2": 2, "week4": 4}


def _nth(day: date) -> int:
    """1 for the first such weekday of the month, 2 for the second, …"""
    return (day.day - 1) // 7 + 1


def _is_last(day: date) -> bool:
    return (day + timedelta(days=7)).month != day.month


def rule_fits(start: date, repeat: str) -> bool:
    """Whether the first date itself follows the rule. Not every month has a 5th weekday."""
    if repeat == "month_nth":
        return _nth(start) <= 4
    if repeat == "month_last":
        return _is_last(start)
    return repeat in _WEEKS


def occurrences(start: date, repeat: str, until: date) -> Iterator[date]:
    """Every date of the rule from ``start`` to ``until``, both inclusive."""
    if repeat in _WEEKS:
        day = start
        while day <= until:
            yield day
            day += timedelta(weeks=_WEEKS[repeat])
        return
    first = start.replace(day=1)
    while first <= until:
        day = first + timedelta(days=(start.weekday() - first.weekday()) % 7)
        if repeat == "month_nth":
            day += timedelta(weeks=_nth(start) - 1)
        else:
            while not _is_last(day):
                day += timedelta(weeks=1)
        if start <= day <= until:
            yield day
        first = (first + timedelta(days=32)).replace(day=1)


def ical_rrule(series: EveningSeries) -> str:
    """The rule as an iCal RRULE without its end; valid for any start that is itself an occurrence."""
    if series.repeat in _WEEKS:
        return f"FREQ=WEEKLY;INTERVAL={_WEEKS[series.repeat]}"
    start = _utc(series.start_at).date()
    position = -1 if series.repeat == "month_last" else _nth(start)
    return f"FREQ=MONTHLY;BYDAY={position}{('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')[start.weekday()]}"


def next_after_window(series: EveningSeries) -> Optional[date]:
    """First date of the rule that has no evening yet because it lies beyond the window."""
    if series.is_ended or series.generated_until is None:
        return None
    limit = series.generated_until + timedelta(days=70)  # longer than any gap between two dates
    if series.until:
        limit = min(limit, series.until)
    return next((day for day in occurrences(_utc(series.start_at).date(), series.repeat, limit)
                 if day > series.generated_until), None)


def _utc(dt: datetime) -> datetime:
    return dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)


def extend_series(db: Session, series: EveningSeries, today: Optional[date] = None) -> list[ScheduledEvening]:
    """Create the evenings that are missing up to the horizon. The caller commits.

    Days that already have an evening of the club are left alone.
    """
    today = today or wall_now().date()
    start_at = _utc(series.start_at)
    start = start_at.date()
    # At least the first evening is always created, however far away it is.
    target = max(today + timedelta(days=SERIES_HORIZON_DAYS), start)
    if series.until:
        target = min(target, series.until)
    after = series.generated_until or today - timedelta(days=1)
    if series.is_ended or target <= after:
        return []
    taken = {
        _utc(at).date() for (at,) in db.query(ScheduledEvening.scheduled_at).filter(
            ScheduledEvening.club_id == series.club_id,
            ScheduledEvening.is_deleted == False,  # noqa: E712 — SQLAlchemy filter
        )
    }
    created = [
        ScheduledEvening(
            club_id=series.club_id,
            series_id=series.id,
            created_by=series.created_by,
            scheduled_at=datetime.combine(day, start_at.time(), tzinfo=UTC),
            venue=series.venue,
            note=series.note,
            guest_requests_enabled=series.guest_requests_enabled,
        )
        for day in occurrences(start, series.repeat, target)
        if day > after and day >= today and day not in taken
    ]
    db.add_all(created)
    series.generated_until = target
    return created


def extend_all_series(db: Session, today: Optional[date] = None) -> int:
    """Daily job: move the window of every running series along."""
    count = 0
    ids = [i for (i,) in db.query(EveningSeries.id).filter(EveningSeries.is_ended == False)]  # noqa: E712
    for series_id in ids:
        try:
            # Locked and re-read, so two workers cannot both create the same evenings.
            series = db.query(EveningSeries).filter(
                EveningSeries.id == series_id).populate_existing().with_for_update().first()
            created = extend_series(db, series, today) if series else []
            db.commit()
            count += len(created)
        except Exception:
            # One broken series must not stop the others.
            db.rollback()
            logger.exception("Extending evening series %d failed", series_id)
    return count


def _untouched_evenings(db: Session, club_id: int, now: datetime):
    """The only evenings a series may ever touch: still ahead and never started.

    Past evenings and anything with a played (or running) evening behind it stay exactly as they are.
    """
    started = db.query(Evening.scheduled_evening_id).filter(Evening.scheduled_evening_id.isnot(None))
    return db.query(ScheduledEvening).filter(
        ScheduledEvening.club_id == club_id,
        ScheduledEvening.is_deleted == False,  # noqa: E712 — SQLAlchemy filter
        ScheduledEvening.scheduled_at > now,
        ScheduledEvening.id.notin_(started),
    )


def _changeable_evenings(db: Session, series: EveningSeries, now: datetime) -> list[ScheduledEvening]:
    return _untouched_evenings(db, series.club_id, now).filter(ScheduledEvening.series_id == series.id).all()


def on_rule(series: EveningSeries, day: date) -> bool:
    """Whether a day follows the rhythm, also before the first date of the series."""
    start = _utc(series.start_at).date()
    if series.until and day > series.until:
        return False
    if series.repeat in _WEEKS:
        return (day - start).days % (7 * _WEEKS[series.repeat]) == 0
    if day.weekday() != start.weekday():
        return False
    return _is_last(day) if series.repeat == "month_last" else _nth(day) == _nth(start)


def adoptable_evenings(db: Session, series: EveningSeries, now: Optional[datetime] = None) -> list[ScheduledEvening]:
    """Upcoming single evenings that can join the series.

    Any day qualifies: evenings planned by hand often lie before the first date of the series or were
    moved off the rhythm. ``on_rule`` tells which ones fit, the user decides.
    """
    return _untouched_evenings(db, series.club_id, now or wall_now()).filter(
        ScheduledEvening.series_id.is_(None)).order_by(ScheduledEvening.scheduled_at).all()


def adopt_evenings(db: Session, series: EveningSeries, evening_ids: list[int], now: Optional[datetime] = None) -> int:
    """Make the chosen evenings part of the series. Their time, venue and answers stay. The caller commits."""
    evenings = [se for se in adoptable_evenings(db, series, now) if se.id in evening_ids]
    for se in evenings:
        se.series_id = series.id
    return len(evenings)


def end_series(db: Session, series: EveningSeries, now: Optional[datetime] = None) -> int:
    """Stop the series and cancel its upcoming evenings. The caller commits."""
    upcoming = _changeable_evenings(db, series, now or wall_now())
    for se in upcoming:
        se.is_deleted = True
    series.is_ended = True
    return len(upcoming)


def update_series(
    db: Session,
    series: EveningSeries,
    *,
    start_time: time,
    until: Optional[date],
    venue: Optional[str],
    note: Optional[str],
    guest_requests_enabled: bool,
    now: Optional[datetime] = None,
) -> tuple[int, int]:
    """Change the series and its upcoming evenings; returns (created, cancelled). The caller commits.

    An evening that was changed on its own keeps what differs from the series, so moving one evening
    or giving it another venue survives a later change to the whole series.
    """
    now = now or wall_now()
    old_time = _utc(series.start_at).time()
    new = {"venue": venue, "note": note, "guest_requests_enabled": guest_requests_enabled}
    old = {field: getattr(series, field) for field in new}
    cancelled = 0
    for se in _changeable_evenings(db, series, now):
        at = _utc(se.scheduled_at)
        if until and at.date() > until:
            se.is_deleted = True
            cancelled += 1
            continue
        if at.time() == old_time:
            se.scheduled_at = datetime.combine(at.date(), start_time, tzinfo=UTC)
        for field, value in new.items():
            if (getattr(se, field) or None) == (old[field] or None):
                setattr(se, field, value)
    series.start_at = datetime.combine(_utc(series.start_at).date(), start_time, tzinfo=UTC)
    series.until = until
    for field, value in new.items():
        setattr(series, field, value)
    if until and series.generated_until and series.generated_until > until:
        # Days after the new end were cancelled above; a later extension may create them again.
        series.generated_until = until
    return len(extend_series(db, series, now.date())), cancelled
