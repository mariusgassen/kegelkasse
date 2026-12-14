"""Birthday and club-anniversary calculation helpers (R5).

Privacy-by-design:
- Only active, non-guest, non-deactivated members of the caller's club are included.
- Members with ``birthday_opt_out=True`` never appear in birthday celebrations.
- Birth year / age is never returned in celebration entries (``years`` is only populated for
  club membership anniversaries derived from ``RegularMember.joined_at``).
"""
from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta
from typing import Iterable, Optional

from sqlalchemy.orm import Session

from core.clubtime import wall_now
from models.evening import Evening, RegularMember
from models.schedule import ScheduledEvening

DEFAULT_NO_PRIOR_WINDOW_DAYS = 14
MAX_LOOKBACK_DAYS = 30
UPCOMING_HORIZON_DAYS = 14


def celebration_date_for_year(src_date: date, year: int) -> date:
    """Map a birthday or join date onto ``year``, shifting Feb 29 to Feb 28 in non-leap years."""
    if src_date.month == 2 and src_date.day == 29 and not calendar.isleap(year):
        return date(year, 2, 28)
    return date(year, src_date.month, src_date.day)


def _member_display_name(member: RegularMember) -> str:
    return member.nickname or member.name


def _active_club_members(db: Session, club_id: int) -> list[RegularMember]:
    return (
        db.query(RegularMember)
        .filter(
            RegularMember.club_id == club_id,
            RegularMember.is_active == True,
            RegularMember.is_guest == False,
            RegularMember.deactivated_at.is_(None),
        )
        .all()
    )


def _to_date(dt: datetime | date | None) -> Optional[date]:
    if dt is None:
        return None
    return dt.date() if isinstance(dt, datetime) else dt


def collect_celebrations_in_window(
    members: Iterable[RegularMember],
    start_date: date,
    end_date: date,
    reference_date: date,
) -> list[dict]:
    """Return all birthday and anniversary celebrations falling within ``[start_date, end_date]``."""
    if end_date < start_date:
        return []
    years_to_check = sorted({start_date.year, end_date.year})
    items: list[dict] = []

    for m in members:
        if not m.is_active or m.is_guest or m.deactivated_at is not None:
            continue
        display_name = _member_display_name(m)

        if m.birth_date is not None and not bool(m.birthday_opt_out):
            bday = _to_date(m.birth_date)
            if bday is not None:
                for year in years_to_check:
                    celeb_day = celebration_date_for_year(bday, year)
                    if celeb_day < bday:
                        continue
                    if start_date <= celeb_day <= end_date:
                        items.append({
                            "kind": "birthday",
                            "member_id": m.id,
                            "member_name": display_name,
                            "date": celeb_day.isoformat(),
                            "month": bday.month,
                            "day": bday.day,
                            "is_today": celeb_day == reference_date,
                            "years": None,
                            "is_milestone": False,
                        })

        if m.joined_at is not None:
            join_day = _to_date(m.joined_at)
            if join_day is not None:
                for year in years_to_check:
                    anniv_years = year - join_day.year
                    if anniv_years < 1:
                        continue
                    celeb_day = celebration_date_for_year(join_day, year)
                    if start_date <= celeb_day <= end_date:
                        items.append({
                            "kind": "anniversary",
                            "member_id": m.id,
                            "member_name": display_name,
                            "date": celeb_day.isoformat(),
                            "month": join_day.month,
                            "day": join_day.day,
                            "is_today": celeb_day == reference_date,
                            "years": anniv_years,
                            "is_milestone": anniv_years % 5 == 0,
                        })

    items.sort(key=lambda c: (c["date"], 0 if c["kind"] == "birthday" else 1, c["member_name"].casefold()))
    return items


def celebration_window(target_date: date, prev_date: Optional[date]) -> tuple[date, date]:
    """Compute the lookback window ending on ``target_date`` without overlapping a prior evening."""
    if prev_date is None:
        return (target_date - timedelta(days=DEFAULT_NO_PRIOR_WINDOW_DAYS), target_date)
    start = max(target_date - timedelta(days=MAX_LOOKBACK_DAYS), prev_date + timedelta(days=1))
    if start > target_date:
        start = target_date
    return (start, target_date)


def _prior_date_before(prior_dates: Iterable[date], target_date: date) -> Optional[date]:
    candidates = [d for d in prior_dates if d < target_date]
    return max(candidates) if candidates else None


def celebrations_for_schedule_list(
    db: Session,
    club_id: int,
    schedules: list[ScheduledEvening],
    *,
    reference_date: Optional[date] = None,
) -> dict[int, list[dict]]:
    """Batch-compute celebrations for a list of scheduled evenings with zero N+1 queries."""
    if not schedules:
        return {}
    ref = reference_date or wall_now().date()
    members = _active_club_members(db, club_id)
    if not members:
        return {se.id: [] for se in schedules}

    evening_dates = [
        d for (dt,) in db.query(Evening.date).filter(Evening.club_id == club_id).all()
        if (d := _to_date(dt)) is not None
    ]
    schedule_dates = [
        d for se in schedules if not se.is_deleted and (d := _to_date(se.scheduled_at)) is not None
    ]
    all_prior = evening_dates + schedule_dates

    result: dict[int, list[dict]] = {}
    for se in schedules:
        se_date = _to_date(se.scheduled_at)
        if se_date is None or se.is_deleted:
            result[se.id] = []
            continue
        prev = _prior_date_before(all_prior, se_date)
        start, end = celebration_window(se_date, prev)
        result[se.id] = collect_celebrations_in_window(members, start, end, ref)
    return result


def celebrations_for_scheduled_evening(
    db: Session,
    se: ScheduledEvening,
    *,
    reference_date: Optional[date] = None,
) -> list[dict]:
    """Compute celebrations relevant for a single scheduled evening."""
    other_schedules = (
        db.query(ScheduledEvening)
        .filter(
            ScheduledEvening.club_id == se.club_id,
            ScheduledEvening.is_deleted == False,
        )
        .all()
    )
    if all(item.id != se.id for item in other_schedules):
        other_schedules.append(se)
    return celebrations_for_schedule_list(db, se.club_id, other_schedules, reference_date=reference_date).get(se.id, [])


def celebrations_for_evening(
    db: Session,
    evening: Evening,
    *,
    reference_date: Optional[date] = None,
) -> list[dict]:
    """Compute celebrations relevant for an active or historical bowling evening."""
    ev_date = _to_date(evening.date)
    if ev_date is None:
        return []
    ref = reference_date or wall_now().date()
    members = _active_club_members(db, evening.club_id)
    if not members:
        return []

    prior_evenings = [
        d for (eid, dt) in db.query(Evening.id, Evening.date).filter(Evening.club_id == evening.club_id).all()
        if eid != evening.id and (d := _to_date(dt)) is not None
    ]
    prev = _prior_date_before(prior_evenings, ev_date)
    start, end = celebration_window(ev_date, prev)
    return collect_celebrations_in_window(members, start, end, ref)


def club_celebrations_summary(
    db: Session,
    club_id: int,
    *,
    today: Optional[date] = None,
) -> dict:
    """Return today's and upcoming (next 14 days) celebrations for the dashboard."""
    ref = today or wall_now().date()
    members = _active_club_members(db, club_id)
    if not members:
        return {"today": [], "upcoming": []}
    today_items = collect_celebrations_in_window(members, ref, ref, ref)
    upcoming_items = collect_celebrations_in_window(
        members,
        ref + timedelta(days=1),
        ref + timedelta(days=UPCOMING_HORIZON_DAYS),
        ref,
    )
    return {"today": today_items, "upcoming": upcoming_items}
