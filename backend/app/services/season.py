"""A locked year: its evenings, penalties and bookings stay as they are until the year is unlocked."""
from datetime import date
from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from core.clubtime import club_today
from models.payment import ClubExpense, MemberPayment
from models.season import SeasonSnapshot


def season_closed(db: Session, club_id: int, year: int) -> bool:
    return db.query(SeasonSnapshot).filter(
        SeasonSnapshot.club_id == club_id, SeasonSnapshot.year == year).first() is not None


def booking_day(row: MemberPayment | ClubExpense) -> Optional[date]:
    """The day a booking counts for: the one entered, else the day it was booked."""
    if row.date:
        return row.date
    return row.created_at.date() if row.created_at else None


def ensure_year_open(db: Session, club_id: int, *days: Optional[date]) -> None:
    """Refuse to touch bookings of a locked year. A missing day means today."""
    for year in sorted({(day or club_today()).year for day in days}):
        if season_closed(db, club_id, year):
            raise HTTPException(400, f"Das Jahr {year} ist gesperrt. Entsperre es zuerst unter Kasse → Kassenwart.")
