"""From when to when somebody belonged to the club, more than once if they came back.

The latest spell is ``joined_at`` to ``deactivated_at`` on the member, earlier ones are in
``past_memberships``. ``from`` is the first day as a member (None: always been there), ``to`` the first
day no longer as one. Evenings outside of all spells follow the guest rules.
"""
from datetime import date, datetime, timezone
from typing import Optional

from core.clubtime import wall_now
from models.evening import RegularMember


def _naive_utc(value: datetime) -> datetime:
    """Normalize an aware datetime to naive UTC; naive values are assumed to be UTC already."""
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def before_leave(evening_date: Optional[datetime], left_at: Optional[datetime]) -> bool:
    """True if the evening happened while the member still belonged to the club.

    The guest cap (and the exclusion of absence penalties) only applies once someone is a guest —
    i.e. from their exit on. Earlier evenings were played as a regular member and stay uncapped.
    """
    if left_at is None or evening_date is None:
        return False
    return _naive_utc(evening_date) < _naive_utc(left_at)


def before_join(evening_date: Optional[datetime], joined_at: Optional[datetime]) -> bool:
    """True if the evening happened before a promoted guest became a regular member.

    Earlier evenings were played as a guest and keep the per-evening guest cap and absence exclusion.
    """
    if joined_at is None or evening_date is None:
        return False
    return _naive_utc(evening_date) < _naive_utc(joined_at)


def is_guest_at_evening(
    evening_date: Optional[datetime],
    is_guest: bool,
    deactivated_at: Optional[datetime],
    joined_at: Optional[datetime],
) -> bool:
    """True when a member's penalties for ``evening_date`` are governed by guest rules."""
    if is_guest:
        if deactivated_at is not None and before_leave(evening_date, deactivated_at):
            return before_join(evening_date, joined_at)
        return True
    return before_join(evening_date, joined_at)


def _day(value: Optional[datetime]) -> Optional[str]:
    return value.date().isoformat() if value else None


def memberships(m: RegularMember) -> list[dict]:
    """All spells in order, as ISO days. Empty for somebody who was only ever a guest."""
    if m.is_guest and m.deactivated_at is None:
        return []
    return [*(m.past_memberships or []), {"from": _day(m.joined_at), "to": _day(m.deactivated_at)}]


def was_guest(m: RegularMember, evening_date: Optional[datetime]) -> bool:
    """True when the member's penalties for that evening are governed by the guest rules."""
    if evening_date is not None and m.past_memberships:
        day = evening_date.date().isoformat()
        if any((not s["from"] or s["from"] <= day) and day < s["to"] for s in m.past_memberships):
            return False
    return is_guest_at_evening(evening_date, bool(m.is_guest), m.deactivated_at, m.joined_at)


def _at(day: Optional[date], before: Optional[datetime]) -> Optional[datetime]:
    """Midnight of the day, or the time already stored if the day stays the same."""
    if day is None or (before is not None and before.date() == day):
        return before if day else None
    return datetime(day.year, day.month, day.day, tzinfo=timezone.utc)


def set_memberships(m: RegularMember, spells: list[tuple[Optional[date], Optional[date]]]) -> None:
    """Replace all spells. Raises ValueError if they do not fit together or to the person's status.

    Only corrects or removes known spells. A new one, and whether somebody belongs to the club now, takes
    joining, leaving or rejoining, with everything that comes with it.
    """
    today = wall_now().date()
    for i, (start, end) in enumerate(spells):
        if i > 0 and (start is None or spells[i - 1][1] is None or start < spells[i - 1][1]):
            raise ValueError("Die Mitgliedszeiten überschneiden sich")
        if end is not None and ((start is not None and end <= start) or end > today):
            raise ValueError("Der Austritt muss nach dem Eintritt und darf nicht in der Zukunft liegen")
    current = not m.is_guest and m.deactivated_at is None
    if current and (not spells or spells[-1][1] is not None):
        raise ValueError("Bei Mitgliedern bleibt der letzte Austritt leer")
    if not current and any(end is None for _, end in spells):
        raise ValueError("Wer kein Mitglied mehr ist, braucht ein Austrittsdatum")
    if not m.is_guest and not spells:
        raise ValueError("Ohne Mitgliedszeit geht es nur bei Gästen")
    if len(spells) > len(memberships(m)):
        raise ValueError("Neue Mitgliedszeiten entstehen nur durch Eintritt, Austritt oder Wiedereintritt")
    start, end = spells[-1] if spells else (None, None)
    m.joined_at, m.deactivated_at = _at(start, m.joined_at), _at(end, m.deactivated_at)
    m.past_memberships = [{"from": s.isoformat() if s else None, "to": e.isoformat()} for s, e in spells[:-1]]
