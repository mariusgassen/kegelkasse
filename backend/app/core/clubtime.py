"""Club wall-clock time ↔ real instants.

Evening times are entered as local wall-clock times (an admin types 20:00) and stored as-is in the
UTC slot of the timestamp column (20:00+00:00). Inside the app that round-trips consistently, but
anything that hands a time to other software — the iCal feed, the public schedule API — must turn it
into the real instant first, or calendars and websites show the evening 1–2 hours late.
"""
from datetime import date, datetime, timedelta, UTC
from zoneinfo import ZoneInfo

from core.config import settings


def club_tz() -> ZoneInfo:
    return ZoneInfo(settings.CLUB_TIMEZONE)


def wall_to_utc(dt: datetime) -> datetime:
    """Stored wall-clock time → the real UTC instant it denotes in the club's time zone."""
    return dt.replace(tzinfo=club_tz()).astimezone(UTC)


def wall_now() -> datetime:
    """The current club wall-clock time in the stored representation — for comparing against stored times."""
    return datetime.now(club_tz()).replace(tzinfo=UTC)


def club_today() -> date:
    """Today's date where the club is."""
    return datetime.now(club_tz()).date()


def club_day(dt: datetime) -> date:
    """The club's calendar day of a real instant, e.g. a ``created_at`` (naive counts as UTC)."""
    return (dt if dt.tzinfo else dt.replace(tzinfo=UTC)).astimezone(club_tz()).date()


def club_vtimezone() -> list[str]:
    """The club's time zone as iCal VTIMEZONE lines, needed for recurring events.

    A recurring event must repeat at the same wall-clock time all year, so it cannot use UTC like
    single events do. The daylight-saving rule is read off last year's changes.
    """
    tz = club_tz()
    year = datetime.now(tz).year - 1

    def offset(utc: datetime) -> timedelta:
        return utc.astimezone(tz).utcoffset() or timedelta()

    def fmt(delta: timedelta) -> str:
        minutes = int(delta.total_seconds() // 60)
        return f"{'-' if minutes < 0 else '+'}{abs(minutes) // 60:02d}{abs(minutes) % 60:02d}"

    lines = ["BEGIN:VTIMEZONE", f"TZID:{tz.key}"]
    start = datetime(year, 1, 1, tzinfo=UTC)
    previous = offset(start)
    changes = 0
    for hour in range(1, 366 * 24):
        utc = start + timedelta(hours=hour)
        current = offset(utc)
        if current != previous:
            changes += 1
            kind = "DAYLIGHT" if utc.astimezone(tz).dst() else "STANDARD"
            local = utc + previous  # wall clock at the moment of the change
            last_week = (local + timedelta(days=7)).month != local.month
            position = -1 if last_week else (local.day - 1) // 7 + 1
            day = ("MO", "TU", "WE", "TH", "FR", "SA", "SU")[local.weekday()]
            lines += [
                f"BEGIN:{kind}", f"DTSTART:{local.strftime('%Y%m%dT%H%M%S')}",
                f"RRULE:FREQ=YEARLY;BYMONTH={local.month};BYDAY={position}{day}",
                f"TZOFFSETFROM:{fmt(previous)}", f"TZOFFSETTO:{fmt(current)}", f"END:{kind}",
            ]
            previous = current
    if not changes:
        lines += ["BEGIN:STANDARD", f"DTSTART:{year}0101T000000",
                  f"TZOFFSETFROM:{fmt(previous)}", f"TZOFFSETTO:{fmt(previous)}", "END:STANDARD"]
    return [*lines, "END:VTIMEZONE"]
