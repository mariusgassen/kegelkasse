"""Locking a past year against changes."""
import logging
from collections import defaultdict
from datetime import datetime, UTC
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from core.clubtime import club_today
from core.schemas import TrimmedModel
from sqlalchemy import or_
from sqlalchemy.orm import Session

from api.deps import require_admin_or_treasurer, require_club_member, require_treasurer
from core.database import get_db
from models.evening import Evening
from models.payment import ClubExpense, MemberPayment
from models.penalty import PenaltyMode
from models.season import SeasonSnapshot
from models.user import User
from services.audit_log import record_audit
from services.season import booking_day
from services.treasury import ZERO, compute_member_balances, counted_logs, round_money, to_decimal

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/season", tags=["season"])


# ── Helpers ──────────────────────────────────────────────────────────────────

def _season_close_transfer_group_id(club_id: int, year: int) -> str:
    """Deterministic transfer_group_id for a club's season-close carry-over payments."""
    return f"season-close-{club_id}-{year}"


def _compute_year_ranking(db: Session, club_id: int, year: int) -> list[dict]:
    """Replicates get_year_stats players list — frozen ranking snapshot."""
    start_date = datetime(year, 1, 1)
    end_date = datetime(year + 1, 1, 1)

    evenings = db.query(Evening).filter(
        Evening.club_id == club_id,
        Evening.date >= start_date,
        Evening.date < end_date,
    ).all()

    player_stats: dict = defaultdict(lambda: {
        "name": "", "regular_member_id": None, "evenings": 0,
        "penalty_total": 0.0, "penalty_count": 0,
        "game_wins": 0, "beer_rounds": 0, "shot_rounds": 0,
        "total_pins": 0, "throw_count": 0,
    })
    for e in evenings:
        for p in e.players:
            key = p.regular_member_id or f"guest_{p.name}"
            player_stats[key]["name"] = p.name
            player_stats[key]["regular_member_id"] = p.regular_member_id
            player_stats[key]["evenings"] += 1
            for log in counted_logs(e):
                if log.player_id == p.id:
                    if log.mode == PenaltyMode.euro:
                        player_stats[key]["penalty_total"] += log.amount
                    player_stats[key]["penalty_count"] += 1
            for g in e.games:
                if not g.is_deleted:
                    if g.winner_ref == f"p:{p.id}":
                        player_stats[key]["game_wins"] += 1
                    for th in g.throws:
                        if th.player_id == p.id:
                            player_stats[key]["total_pins"] += th.pins
                            player_stats[key]["throw_count"] += 1
            for r in e.drink_rounds:
                if not r.is_deleted and p.id in r.participant_ids:
                    if r.drink_type == "beer":
                        player_stats[key]["beer_rounds"] += 1
                    else:
                        player_stats[key]["shot_rounds"] += 1

    players_list = sorted(player_stats.values(), key=lambda x: x["penalty_total"], reverse=True)
    for p_stat in players_list:
        tc = p_stat["throw_count"]
        p_stat["avg_pins"] = round(p_stat["total_pins"] / tc, 1) if tc > 0 else None
    return players_list


def _snapshot_to_dict(snap: SeasonSnapshot, db: Session) -> dict:
    closed_by_name = None
    if snap.closed_by_id:
        from models.user import User as UserModel
        u = db.get(UserModel, snap.closed_by_id)
        if u:
            closed_by_name = u.name
    return {
        "id": snap.id,
        "year": snap.year,
        "closed_at": snap.closed_at.isoformat() if snap.closed_at else None,
        "closed_by_name": closed_by_name,
        "member_count": snap.member_count,
        "evening_count": snap.evening_count,
        "carry_over_count": snap.carry_over_count,
        "total_penalties": snap.total_penalties,
        "total_payments": snap.total_payments,
        "ranking_data": snap.ranking_data,
        "notes": snap.notes,
    }


# ── Schemas ───────────────────────────────────────────────────────────────────

class SeasonCloseRequest(TrimmedModel):
    year: int
    notes: Optional[str] = None


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/snapshots")
def list_snapshots(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """List all season snapshots for the current club, newest first."""
    snaps = (
        db.query(SeasonSnapshot)
        .filter(SeasonSnapshot.club_id == user.club_id)
        .order_by(SeasonSnapshot.year.desc())
        .all()
    )
    return [_snapshot_to_dict(s, db) for s in snaps]


@router.get("/snapshots/{year}")
def get_snapshot(year: int, db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Get the season snapshot for a specific year."""
    snap = (
        db.query(SeasonSnapshot)
        .filter(SeasonSnapshot.club_id == user.club_id, SeasonSnapshot.year == year)
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail=f"No snapshot found for year {year}")
    return _snapshot_to_dict(snap, db)


@router.delete("/snapshots/{year}", status_code=204)
def reopen_season(
    year: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_treasurer),
):
    """Unlock a year. Years closed before locking stopped booking anything also lose their carry-over payments."""
    snap = (
        db.query(SeasonSnapshot)
        .filter(SeasonSnapshot.club_id == user.club_id, SeasonSnapshot.year == year)
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail=f"No snapshot found for year {year}")

    # Closing used to settle balances with carry-over payments, matched by transfer_group_id or,
    # for the oldest ones, by their note.
    if snap.carry_over_count:
        db.query(MemberPayment).filter(
            MemberPayment.club_id == user.club_id,
            or_(
                MemberPayment.transfer_group_id == _season_close_transfer_group_id(user.club_id, year),
                MemberPayment.note == f"Jahresabschluss {year}",
            ),
        ).delete(synchronize_session=False)

    before_snap = {"id": snap.id, "year": snap.year, "carry_over_count": snap.carry_over_count}
    db.delete(snap)
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="season.reopen",
        entity_type="season_snapshot",
        entity_id=snap.id,
        summary=f"Jahr {year} entsperrt",
        before=before_snap,
    )
    db.commit()
    logger.info("Season %d reopened by user %d (club %d)", year, user.id, user.club_id)


@router.get("/available-years")
def list_available_years(db: Session = Depends(get_db), user: User = Depends(require_admin_or_treasurer)):
    """Past years with an evening or a booking, newest first: the ones that can be locked."""
    days = [d for (d,) in db.query(Evening.date).filter(Evening.club_id == user.club_id) if d]
    for model in (MemberPayment, ClubExpense):
        rows = db.query(model).filter(model.club_id == user.club_id, model.is_deleted == False).all()  # noqa: E712
        days += [d for d in map(booking_day, rows) if d]
    return sorted({d.year for d in days if d.year < club_today().year}, reverse=True)


@router.post("/close", status_code=201)
def close_season(
    data: SeasonCloseRequest,
    db: Session = Depends(get_db),
    user: User = Depends(require_treasurer),
):
    """Lock a past year: its evenings, penalties and bookings can no longer be changed.

    Books nothing: open amounts and credit simply carry on into the next year.
    """
    if not 2000 <= data.year <= 2100:
        raise HTTPException(status_code=400, detail="Invalid year")
    if data.year >= club_today().year:
        raise HTTPException(status_code=400, detail="Das laufende Jahr lässt sich noch nicht sperren")

    existing = (
        db.query(SeasonSnapshot)
        .filter(SeasonSnapshot.club_id == user.club_id, SeasonSnapshot.year == data.year)
        .first()
    )
    if existing:
        raise HTTPException(status_code=400, detail=f"Season {data.year} has already been closed")

    balances = compute_member_balances(db, user.club_id, year=data.year)
    total_penalties = round_money(sum((to_decimal(b["penalty_total"]) for b in balances), ZERO))
    total_payments = round_money(sum((to_decimal(b["payments_total"]) for b in balances), ZERO))

    # Evenings still running in the year end here
    start = datetime(data.year, 1, 1, tzinfo=UTC)
    end = datetime(data.year + 1, 1, 1, tzinfo=UTC)
    open_evenings = (
        db.query(Evening)
        .filter(
            Evening.club_id == user.club_id,
            Evening.is_closed == False,
            Evening.date >= start,
            Evening.date < end,
        )
        .all()
    )
    for e in open_evenings:
        e.is_closed = True
        e.ended_at = e.ended_at or datetime.now(UTC)

    evening_count = (
        db.query(Evening)
        .filter(
            Evening.club_id == user.club_id,
            Evening.date >= start,
            Evening.date < end,
        )
        .count()
    )

    ranking_data = _compute_year_ranking(db, user.club_id, data.year)

    snap = SeasonSnapshot(
        club_id=user.club_id,
        year=data.year,
        closed_by_id=user.id,
        ranking_data=ranking_data,
        member_count=len(balances),
        evening_count=evening_count,
        total_penalties=round(total_penalties, 2),
        total_payments=round(total_payments, 2),
        notes=data.notes,
    )
    db.add(snap)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="season.close",
        entity_type="season_snapshot",
        entity_id=snap.id,
        summary=f"Jahr {data.year} gesperrt",
        after={
            "year": snap.year,
            "member_count": snap.member_count,
            "evening_count": snap.evening_count,
            "total_penalties": snap.total_penalties,
            "total_payments": snap.total_payments,
        },
    )
    db.commit()
    db.refresh(snap)

    logger.info("Season %d closed by user %d (club %d)", data.year, user.id, user.club_id)
    return _snapshot_to_dict(snap, db)
