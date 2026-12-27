"""What the auditors have approved stays as it is: its evenings, penalties and bookings are locked."""
from datetime import date, timedelta
from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from core.clubtime import club_day, club_today
from models.audit import TreasuryAudit, TreasuryAuditSignature
from models.payment import ClubExpense, MemberPayment


def booking_day(row: MemberPayment | ClubExpense) -> Optional[date]:
    """The day a booking counts for: the one entered, else the day it was booked."""
    if row.date:
        return row.date
    return row.created_at.date() if row.created_at else None


def lock_end(audit: TreasuryAudit) -> date:
    """The last day an approval locks. The day the audit was made on stays open: the club may still book on it."""
    return min(audit.period_end, club_day(audit.created_at) - timedelta(days=1))


def locked_periods(db: Session, club_id: int) -> list[tuple[date, date]]:
    """First and last day of every audit that was approved without an objection."""
    verdicts: dict[int, list[bool]] = {}
    audits = {}
    for audit, approved in db.query(TreasuryAudit, TreasuryAuditSignature.approved).join(
            TreasuryAuditSignature, TreasuryAuditSignature.audit_id == TreasuryAudit.id
    ).filter(TreasuryAudit.club_id == club_id):
        audits[audit.id] = audit
        verdicts.setdefault(audit.id, []).append(approved)
    return [(a.period_start, lock_end(a)) for a in audits.values() if all(verdicts[a.id])]


def covers(periods: list[tuple[date, date]], day: date) -> bool:
    return any(start <= day <= end for start, end in periods)


def is_locked(db: Session, club_id: int, day: date) -> bool:
    return covers(locked_periods(db, club_id), day)


def ensure_unlocked(db: Session, club_id: int, *days: Optional[date]) -> None:
    """Refuse to touch what was approved. A missing day means today."""
    periods = locked_periods(db, club_id)
    if any(covers(periods, day or club_today()) for day in days):
        raise HTTPException(400, "Dieser Zeitraum ist geprüft und damit gesperrt. Zum Ändern muss ein Kassenprüfer "
                                 "seine Unterschrift unter Kasse → Mehr → Prüfung zurückziehen.")
