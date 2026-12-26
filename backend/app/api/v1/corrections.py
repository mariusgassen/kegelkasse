"""Sorting the sums a club booked by hand when it moved from paper to the app.

The treasurer says what each entry stands for. That never changes what anybody owes by itself: absence
fees that rest on such an entry only move once the treasurer agrees, evening by evening.
"""
from collections import defaultdict
from datetime import UTC, date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from api.deps import require_treasurer
from api.v1.audit import compute_audit_snapshot
from api.v1.evenings import (
    _average_penalty, _one_booking_at_a_time, _season_closed, get_club_evening, movable_absence_fees,
    move_absence_fees, require_penalty_access,
)
from api.v1.stats import evenings_of_year
from core.database import get_db
from core.schemas import TrimmedModel
from models.club import ClubSettings
from models.evening import Evening, EveningPlayer, RegularMember
from models.penalty import CORRECTION_LABELS_DE, CorrectionKind, PenaltyLog
from models.user import User
from services.audit_log import eur, record_audit, snapshot_penalty
from services.corrections import app_start, correction_sums, months_before
from services.treasury import ZERO, penalty_euro, round_money, to_decimal

router = APIRouter(prefix="/corrections", tags=["corrections"])


def _hold_fees(e: Evening, db: Session) -> None:
    """Keep the absence fees where they are while the entries they rest on are sorted."""
    if e.is_closed and e.absence_base is None:
        e.absence_base = float(_average_penalty(e, db))


def _release_fees(e: Evening, db: Session) -> None:
    """Nothing to decide if the average came out as before."""
    if e.absence_base is not None and to_decimal(e.absence_base) == _average_penalty(e, db):
        e.absence_base = None


def _fee_change(e: Evening, names: dict[int, str], db: Session) -> dict | None:
    """What the absence fees of an evening would become, or None if there is nothing to decide."""
    if e.absence_base is None:
        return None
    before, after = to_decimal(e.absence_base), _average_penalty(e, db)
    fees = movable_absence_fees(e, db) if before != after else []
    if not fees:
        return None
    return {
        "evening_id": e.id,
        "date": e.date.isoformat(),
        "average_before": round_money(before),
        "average_after": round_money(after),
        "people": [{
            "name": names.get(fee.regular_member_id, fee.player_name),
            "before": penalty_euro(fee),
            "after": round_money(max(ZERO, to_decimal(fee.amount) + after - before)),
        } for fee in fees],
    }


@router.get("/{year}")
def list_corrections(year: int, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """All sums booked by hand in a year, what they stand for and what is left to decide."""
    if not 2000 <= year <= 2100:
        raise HTTPException(400, "Invalid year")
    evenings = sorted(evenings_of_year(db, user.club_id, year), key=lambda e: e.date)
    names = {m.id: m.nickname or m.name for m in db.query(RegularMember).filter(
        RegularMember.club_id == user.club_id)}
    start = app_start(db, user.club_id)
    attended: dict[int, list[int]] = defaultdict(list)
    for e in evenings:
        for p in e.players:
            if p.regular_member_id is not None:
                attended[p.regular_member_id].append(e.id)
    entries = []
    for e in evenings:
        for log in e.penalty_log:
            if log.is_deleted or not log.is_correction:
                continue
            member_id = log.player.regular_member_id if log.player else log.regular_member_id
            entries.append({
                "id": log.id,
                "evening_id": e.id,
                "name": names.get(member_id, log.player_name),
                "type_name": log.penalty_type_name,
                "amount": penalty_euro(log),
                "kind": log.correction_kind,
                "booked_at": datetime.fromtimestamp(log.client_timestamp / 1000, UTC).isoformat(),
                # Only evenings the person was at: elsewhere the entry would have nobody to belong to
                "evening_ids": attended[member_id] if log.player and member_id else [e.id],
            })
    # Money from before the app that was booked as if it had come in during the year
    cash = [
        {k: b[k] for k in ("date", "label", "note", "amount")} | {"kind": b["kind"]}
        for b in compute_audit_snapshot(db, user.club_id, date(year, 1, 1), date(year, 12, 31))["bookings"]
        if b["amount"] > 0 and (b["kind"] == "expense" or (start and b["date"][:7] < start))
    ]
    return {
        "year": year,
        "season_closed": _season_closed(db, user.club_id, year),
        "app_start": start,
        "incomplete_months": months_before(start, year),
        "sums": correction_sums(evenings),
        "entries": entries,
        "evenings": [{"id": e.id, "date": e.date.isoformat(), "venue": e.venue} for e in evenings],
        "fees": [change for e in evenings if (change := _fee_change(e, names, db))],
        "cash": cash,
    }


class SortRequest(TrimmedModel):
    kind: Optional[CorrectionKind] = None  # None: not sorted (again)
    evening_id: Optional[int] = None  # evening it belongs to, if not the one it was entered on


@router.patch("/entries/{lid}")
def sort_entry(lid: int, data: SortRequest, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """Say what an entry stands for, and move it to the evening it belongs to. The amount stays."""
    log = db.query(PenaltyLog).join(Evening, Evening.id == PenaltyLog.evening_id).filter(
        PenaltyLog.id == lid, PenaltyLog.is_deleted.is_(False), Evening.club_id == user.club_id).first()
    if not log or not log.is_correction:
        raise HTTPException(404, "Entry not found")
    source = log.evening
    target = source if data.evening_id is None else get_club_evening(data.evening_id, user, db)
    touched = sorted({e.id: e for e in (source, target)}.values(), key=lambda e: e.id)
    for e in touched:
        require_penalty_access(e, user, db)
    player = None
    if target is not source:
        if target.date.year != source.date.year:
            raise HTTPException(400, "The evening is in another year")
        member_id = log.player.regular_member_id if log.player else None
        player = member_id and db.query(EveningPlayer).filter(
            EveningPlayer.evening_id == target.id, EveningPlayer.regular_member_id == member_id).first()
        if not player:
            raise HTTPException(400, "The person was not at that evening")
    for e in touched:
        _one_booking_at_a_time(e, db)
        _hold_fees(e, db)
    before = snapshot_penalty(log)
    log.correction_kind = data.kind.value if data.kind else None
    if player:
        log.evening, log.player, log.player_name, log.team_id = target, player, player.name, None
    db.flush()
    for e in touched:
        _release_fees(e, db)
    label = CORRECTION_LABELS_DE.get(log.correction_kind, "nicht zugeordnet")
    moved = f", Abend {source.date.strftime('%d.%m.%Y')} → {target.date.strftime('%d.%m.%Y')}" if player else ""
    record_audit(
        db, club_id=user.club_id, user=user, category="penalty", action="penalty.sort",
        entity_type="penalty_log", entity_id=log.id,
        summary=f"{log.penalty_type_name} ({log.player_name}, {eur(penalty_euro(log))}) zugeordnet: {label}{moved}",
        before=before, after=snapshot_penalty(log),
    )
    db.commit()
    return {"ok": True}


@router.post("/fees/{eid}")
def apply_fees(eid: int, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """Let the absence fees of an evening follow the entries as they are sorted now."""
    e = get_club_evening(eid, user, db)
    require_penalty_access(e, user, db)
    _one_booking_at_a_time(e, db)
    db.refresh(e)
    if _fee_change(e, {}, db) is None:
        raise HTTPException(409, "Nothing to recalculate")
    before = to_decimal(e.absence_base)
    e.absence_base = None
    move_absence_fees(e, before, _average_penalty(e, db), user, db)
    db.commit()
    return {"ok": True}


class AppStartRequest(TrimmedModel):
    month: str = Field(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")


@router.put("/app-start")
def set_app_start(data: AppStartRequest, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """Month the club began to use the app: whatever is older counts as incomplete."""
    before = app_start(db, user.club_id)
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    s.extra = {**(s.extra or {}), "app_start": data.month}
    flag_modified(s, "extra")
    record_audit(
        db, club_id=user.club_id, user=user, category="settings", action="club.app_start",
        entity_type="club", entity_id=user.club_id, summary=f"App-Start: {data.month}",
        before={"app_start": before}, after={"app_start": data.month},
    )
    db.commit()
    return {"app_start": data.month}
