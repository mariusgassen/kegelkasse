"""Sums booked by hand when a club moved from paper to the app, and since when its data is complete."""
from sqlalchemy import func
from sqlalchemy.orm import Session

from models.club import ClubSettings
from models.evening import Evening
from models.penalty import CorrectionKind
from services.treasury import ZERO, penalty_euro_decimal, round_money

UNSORTED = "unsorted"


def correction_sums(evenings: list[Evening]) -> dict[str, dict]:
    """Count and booked amount per kind of correction, with those nobody has sorted yet."""
    sums = {kind: [0, ZERO] for kind in (*(k.value for k in CorrectionKind), UNSORTED)}
    for e in evenings:
        for log in e.penalty_log:
            if not log.is_deleted and log.is_correction:
                entry = sums[log.correction_kind or UNSORTED]
                entry[0] += 1
                entry[1] += penalty_euro_decimal(log)
    return {kind: {"count": count, "amount": round_money(amount)} for kind, (count, amount) in sums.items()}


def app_start(db: Session, club_id: int) -> str | None:
    """Month (YYYY-MM) the club began to use the app: as set by the treasurer, else its first entry."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == club_id).first()
    if s and (s.extra or {}).get("app_start"):
        return s.extra["app_start"]
    first = db.query(func.min(Evening.created_at)).filter(Evening.club_id == club_id).scalar()
    return first.strftime("%Y-%m") if first else None


def months_before(start: str | None, year: int) -> list[str]:
    """The months of a year from before the app."""
    return [month for m in range(1, 13) if start and (month := f"{year}-{m:02d}") < start]
