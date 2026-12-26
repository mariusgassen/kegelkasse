"""Evening management — CRUD for evenings, players, teams, penalties, games, drinks."""
import asyncio
import logging
from contextlib import contextmanager
from datetime import datetime, UTC
from typing import Optional, List

from babel.dates import format_datetime
from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks
from fastapi.responses import StreamingResponse
from core.schemas import TrimmedModel
from sqlalchemy.orm import Session
from starlette import status

from api.deps import require_club_member, require_club_admin
from core.events import event_bus
from core.push import push_to_regular_member, push_to_club
from core.security import decode_token
from core.database import get_db, AsyncSessionLocal
from sqlalchemy import select, cast, Date as SQLDate
from models.drink import DrinkRound, DrinkType
from models.audit import AuditLog
from models.club import ClubPin, ClubSettings
from models.evening import Evening, EveningPlayer, Team, ClubTeam, RegularMember, EveningHighlight
from models.game import Game, WinnerType, GameThrowLog
from models.penalty import PenaltyLog, PenaltyMode
from models.schedule import ScheduledEvening, MemberRsvp, RsvpStatus
from models.season import SeasonSnapshot
from models.user import RefreshToken, User, UserRole
from decimal import ROUND_HALF_UP
from services.celebrations import celebrations_for_evening
from services.audit_log import actor_display_name, eur, record_audit, snapshot_penalty
from services.king_predictions import (
    build_prediction_context,
    remove_king_prediction,
    upsert_king_prediction,
)
from services.membership import was_guest
from services.treasury import CENT, ZERO, penalty_euro, penalty_euro_decimal, round_money, to_decimal

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/evening", tags=["evening"])


# ── Helpers ──

def get_club_evening(evening_id: int, user: User, db: Session) -> Evening:
    e = db.query(Evening).filter(Evening.id == evening_id, Evening.club_id == user.club_id).first()
    if not e: raise HTTPException(404, "Evening not found")
    return e


def _season_closed(db: Session, club_id: int, year: int) -> bool:
    return db.query(SeasonSnapshot).filter(
        SeasonSnapshot.club_id == club_id, SeasonSnapshot.year == year).first() is not None


def require_penalty_access(e: Evening, user: User, db: Session) -> None:
    """While an evening runs, every member books penalties. Once it has ended, only an admin or
    treasurer corrects them, and nobody does after its season has been closed."""
    if not e.is_closed:
        return
    if not user.has_role(UserRole.admin, UserRole.treasurer):
        raise HTTPException(403, "Admin or treasurer required to change penalties of a closed evening")
    if _season_closed(db, e.club_id, e.date.year):
        raise HTTPException(400, f"Season {e.date.year} is closed. Reopen the season first.")


def _average_penalty(e: Evening, db: Session):
    """What a present player paid on average: the base of the fee for being absent, in whole cents.

    Sums carried over from before were not paid for this evening, so they stay out of it.
    """
    player_ids = [pid for (pid,) in db.query(EveningPlayer.id).filter(EveningPlayer.evening_id == e.id)]
    if not player_ids:
        return ZERO
    penalties = db.query(PenaltyLog).filter(
        PenaltyLog.evening_id == e.id,
        PenaltyLog.is_deleted == False,
        PenaltyLog.player_id.in_(player_ids),
    ).all()
    total = sum((penalty_euro_decimal(pl) for pl in penalties if not pl.is_opening), ZERO)
    # Round once to whole cents so the stored fee, the push text and the returned avg match.
    return (total / len(player_ids)).quantize(CENT, rounding=ROUND_HALF_UP)


@contextmanager
def absence_fees_follow(e: Evening, user: User, db: Session):
    """Correcting a penalty of a closed evening changes the average, and with it the absence fees.

    The existing fees move by the difference instead of being calculated anew: who was a member, who had
    cancelled and what the surcharge was are settled as of the evening. An amount set by hand stays.
    """
    if not e.is_closed:
        yield
        return
    # Corrections wait for each other, or two at once would both start from the same average
    _one_booking_at_a_time(e, db)
    before = _average_penalty(e, db)
    yield
    db.flush()
    after = _average_penalty(e, db)
    if e.absence_base is not None:
        e.absence_base = float(to_decimal(e.absence_base) + after - before)
    move_absence_fees(e, before, after, user, db)


def movable_absence_fees(e: Evening, db: Session) -> list[PenaltyLog]:
    """The absence fees of an evening that follow its average: all but those with an amount set by hand."""
    fees = db.query(PenaltyLog).filter(
        PenaltyLog.evening_id == e.id,
        PenaltyLog.penalty_type_name == "Abwesenheit",
        PenaltyLog.player_id.is_(None),
        PenaltyLog.is_deleted == False,
    ).all()
    edits = db.query(AuditLog).filter(
        AuditLog.club_id == e.club_id, AuditLog.action == "penalty.update",
        AuditLog.entity_id.in_([fee.id for fee in fees])).all()
    set_by_hand = {a.entity_id for a in edits
                   if (a.before_data or {}).get("amount") != (a.after_data or {}).get("amount")}
    return [fee for fee in fees if fee.id not in set_by_hand]


def move_absence_fees(e: Evening, before, after, user: User, db: Session) -> None:
    """Move the absence fees along with the average they rest on."""
    moved = movable_absence_fees(e, db) if after != before else []
    if not moved:
        return
    for fee in moved:
        fee.amount = float(max(ZERO, to_decimal(fee.amount) + after - before))
    record_audit(
        db,
        club_id=e.club_id,
        user=user,
        category="penalty",
        action="penalty.absence",
        entity_type="evening",
        entity_id=e.id,
        summary=f"Abwesenheitsstrafen angepasst ({len(moved)} Abwesende, Ø {eur(before)} → {eur(after)})",
        before={"avg": before},
        after={"avg": after, "absent_count": len(moved)},
    )


def _penalty_link(e: Evening, open_link: str) -> str:
    """Where a penalty push leads: a past evening is found in the history, not on the evening page."""
    return f"/#schedule?evening={e.id}" if e.is_closed else open_link


def _as_utc(stored: datetime) -> datetime:
    """Treat naive datetimes as UTC — SQLite drops the timezone of aware values on write."""
    return stored if stored.tzinfo else stored.replace(tzinfo=UTC)


def _same_moment(stored: Optional[datetime], client_ms: Optional[int]) -> bool:
    """Whether a stored time is the one a device sent: the sign that a request arrives a second time."""
    if stored is None or client_ms is None:
        return False
    aware = _as_utc(stored)
    return abs(aware.timestamp() * 1000 - client_ms) < 1


def _one_booking_at_a_time(evening: Evening, db: Session) -> None:
    """Serialises the bookings of an evening until commit (SQLite ignores the lock). A device resends a
    booking it got no answer for; the resend must find it even while the first one is being written."""
    # FOR NO KEY UPDATE: bookings wait for each other, rows that merely refer to the evening do not
    db.query(Evening.id).filter(Evening.id == evening.id).with_for_update(key_share=True).first()


def _parse_date(s: str) -> datetime:
    """Accept YYYY-MM-DD or full ISO datetime and return timezone-aware datetime (20:00 UTC if date-only)."""
    if len(s) == 10:
        return datetime(int(s[:4]), int(s[5:7]), int(s[8:10]), 20, 0, 0, tzinfo=UTC)
    dt = datetime.fromisoformat(s)
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def ensure_can_open_evening(club_id: int, year: int, db: Session) -> None:
    """Only one evening of a club is open at a time, and none in a closed season."""
    if db.query(Evening).filter(Evening.club_id == club_id, Evening.is_closed == False).first():  # noqa: E712
        raise HTTPException(400, "Another evening is already active")
    if _season_closed(db, club_id, year):
        raise HTTPException(400, f"Season {year} is closed")


def serialize_evening(e: Evening, db: Optional[Session] = None) -> dict:
    return {
        "id": e.id, "date": e.date.isoformat() if e.date else None, "venue": e.venue, "note": e.note,
        "is_closed": e.is_closed, "trip_id": e.trip_id,
        "ended_at": e.ended_at.isoformat() if e.ended_at else None,
        "players": [{"id": p.id, "name": p.name, "regular_member_id": p.regular_member_id,
                     "nickname": p.regular_member.nickname if p.regular_member else None,
                     "team_id": p.team_id, "is_king": p.is_king} for p in e.players],
        "teams": [{"id": t.id, "name": t.name} for t in e.teams],
        "penalty_log": [{"id": l.id, "player_id": l.player_id, "team_id": l.team_id,
                         "regular_member_id": l.regular_member_id,
                         "game_id": l.game_id,
                         "player_name": l.player_name, "penalty_type_name": l.penalty_type_name,
                         "icon": l.icon, "amount": l.amount, "mode": l.mode,
                         "unit_amount": l.unit_amount, "is_correction": l.is_correction, "correction_kind": l.correction_kind,
                         "client_timestamp": l.client_timestamp}
                        for l in e.penalty_log if not l.is_deleted],
        "games": [{"id": g.id, "name": g.name, "is_opener": g.is_opener,
                   "is_president_game": g.is_president_game,
                   "winner_type": g.winner_type, "winner_ref": g.winner_ref,
                   "winner_name": g.winner_name, "scores": g.scores,
                   "loser_penalty": g.loser_penalty, "per_point_penalty": g.per_point_penalty, "manual_penalties": g.manual_penalties,
                   "winner_from_score": g.winner_from_score, "lower_score_wins": g.lower_score_wins, "note": g.note,
                   "sort_order": g.sort_order, "template_id": g.template_id,
                   "status": g.status,
                   "started_at": g.started_at.isoformat() if g.started_at else None,
                   "finished_at": g.finished_at.isoformat() if g.finished_at else None,
                   "client_timestamp": g.client_timestamp,
                   "turn_mode": g.turn_mode,
                   "active_player_id": g.active_player_id,
                   "throws": [{"id": t.id, "throw_num": t.throw_num, "pins": t.pins,
                                "cumulative": t.cumulative, "pin_states": t.pin_states,
                                "player_id": t.player_id,
                                # Lets the live ticker place a throw chronologically among
                                # penalties, drink rounds and highlights (#65).
                                "created_at": t.created_at.isoformat() if t.created_at else None}
                               for t in g.throws]}
                  for g in e.games if not g.is_deleted],
        "drink_rounds": [{"id": r.id, "drink_type": r.drink_type, "variety": r.variety,
                          "participant_ids": r.participant_ids,
                          "client_timestamp": r.client_timestamp}
                         for r in e.drink_rounds if not r.is_deleted],
        "highlights": [{"id": h.id, "text": h.text, "media_url": h.media_url,
                        "created_at": h.created_at.isoformat() if h.created_at else None}
                       for h in e.highlights],
        "celebrations": celebrations_for_evening(db, e) if db is not None else [],
    }


# ── Evening CRUD ──

@router.get("/")
def list_evenings(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    items = db.query(Evening).filter(Evening.club_id == user.club_id).order_by(Evening.date.desc()).all()
    closed_years = {
        s.year for s in db.query(SeasonSnapshot).filter(SeasonSnapshot.club_id == user.club_id).all()
    }
    return [{"id": e.id, "date": e.date.isoformat() if e.date else None, "venue": e.venue,
             "is_closed": e.is_closed, "trip_id": e.trip_id, "player_count": len(e.players),
             "season_closed": e.date is not None and e.date.year in closed_years} for e in items]


class EveningCreate(TrimmedModel):
    date: str
    venue: Optional[str] = None
    note: Optional[str] = None


@router.post("/")
def create_evening(data: EveningCreate, db: Session = Depends(get_db),
                   user: User = Depends(require_club_member)):
    payload = data.model_dump()
    payload["date"] = _parse_date(payload["date"])
    ensure_can_open_evening(user.club_id, payload["date"].year, db)
    e = Evening(club_id=user.club_id, created_by=user.id, **payload)
    db.add(e)
    db.commit()
    db.refresh(e)
    logger.info("Evening created: id=%s date=%s club_id=%s by user_id=%s", e.id, e.date, user.club_id, user.id)
    return serialize_evening(e, db)


@router.get("/{eid}")
def get_evening(eid: int, db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    return serialize_evening(get_club_evening(eid, user, db), db)


class EveningUpdate(TrimmedModel):
    date: Optional[str] = None
    venue: Optional[str] = None
    note: Optional[str] = None
    is_closed: Optional[bool] = None
    ended_at: Optional[str] = None  # end timestamp; kept across reopen unless explicitly overridden


@router.patch("/{eid}")
def update_evening(eid: int,
                   data: EveningUpdate,
                   background_tasks: BackgroundTasks,
                   db: Session = Depends(get_db),
                   user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    was_open = not e.is_closed
    before_ev = {
        "date": e.date.isoformat() if e.date else None,
        "venue": e.venue,
        "note": e.note,
        "is_closed": bool(e.is_closed),
    }
    updates = data.model_dump(exclude_none=True)
    # Reopening: ensure no other evening is currently open for this club
    if updates.get("is_closed") is False and e.is_closed:
        year = e.date.year
        if _season_closed(db, e.club_id, year):
            raise HTTPException(400, f"Season {year} is closed. Reopen the season first.")
        other_open = db.query(Evening).filter(
            Evening.club_id == e.club_id,
            Evening.id != e.id,
            Evening.is_closed == False,
        ).first()
        if other_open:
            raise HTTPException(400, "Another evening is already active")
    if was_open and updates.get("is_closed") is True:
        running = db.query(Game).filter(
            Game.evening_id == e.id, Game.status == "running", Game.is_deleted == False).first()
        if running:
            raise HTTPException(400, "Finish running games before closing the evening")
    if "date" in updates:
        updates["date"] = _parse_date(updates["date"])
    if "ended_at" in updates:
        updates["ended_at"] = _parse_date(updates["ended_at"])
    for k, v in updates.items(): setattr(e, k, v)
    # Closing without an explicit ended_at: keep a previously-set one (e.g. after
    # reopen → re-close), otherwise default to now.
    if was_open and e.is_closed and "ended_at" not in updates and e.ended_at is None:
        e.ended_at = datetime.now(UTC)
    after_ev = {
        "date": e.date.isoformat() if e.date else None,
        "venue": e.venue,
        "note": e.note,
        "is_closed": bool(e.is_closed),
    }
    ev_action = "evening.close" if (was_open and e.is_closed) else ("evening.reopen" if (not was_open and not e.is_closed) else "evening.update")
    record_audit(
        db,
        club_id=e.club_id,
        user=user,
        category="penalty",
        action=ev_action,
        entity_type="evening",
        entity_id=e.id,
        summary=f"Abend {e.date.strftime('%d.%m.%Y')}: {'abgeschlossen' if ev_action == 'evening.close' else 'wiedereröffnet' if ev_action == 'evening.reopen' else 'aktualisiert'}",
        before=before_ev,
        after=after_ev,
    )
    if was_open and e.is_closed and e.players:
        # Auto-calculate absence penalties atomically in the same transaction as closing.
        abs_res = _do_calculate_absence_penalties(e, background_tasks, db, user.id, commit=False)
        if abs_res["absent_count"] > 0:
            record_audit(
                db,
                club_id=e.club_id,
                user=user,
                category="penalty",
                action="penalty.absence",
                entity_type="evening",
                entity_id=e.id,
                summary=f"Abwesenheitsstrafen berechnet ({abs_res['absent_count']} Abwesende, Ø {eur(abs_res['avg'])})",
                after=abs_res,
            )
    db.commit()
    db.refresh(e)
    if was_open and e.is_closed:
        logger.info("Evening closed: id=%s date=%s club_id=%s by user_id=%s", e.id, e.date, e.club_id, user.id)
        background_tasks.add_task(
            push_to_club,
            db, e.club_id, "Abend beendet 🎳",
            f"Abend vom {e.date.strftime('%d.%m.%Y')} wurde abgeschlossen.",
            f"/#schedule?evening={e.id}", category="evenings"
        )
    return serialize_evening(e, db)


@router.delete("/{eid}", status_code=204)
def delete_evening(eid: int, db: Session = Depends(get_db),
                   user: User = Depends(require_club_admin)):
    e = get_club_evening(eid, user, db)
    before_ev = {
        "id": e.id,
        "date": e.date.isoformat() if e.date else None,
        "venue": e.venue,
        "is_closed": bool(e.is_closed),
        "penalty_count": len([p for p in e.penalty_log if not p.is_deleted]),
    }
    record_audit(
        db,
        club_id=e.club_id,
        user=user,
        category="penalty",
        action="evening.delete",
        entity_type="evening",
        entity_id=e.id,
        summary=f"Abend {e.date.strftime('%d.%m.%Y')} gelöscht",
        before=before_ev,
    )
    db.delete(e)
    db.commit()


# ── Players ──

class PlayerCreate(TrimmedModel):
    name: str
    regular_member_id: Optional[int] = None
    team_id: Optional[int] = None


@router.post("/{eid}/players")
def add_player(eid: int, data: PlayerCreate, db: Session = Depends(get_db),
               user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    teams_exist = db.query(Team).filter(Team.evening_id == e.id).first() is not None
    if teams_exist and data.team_id is None:
        raise HTTPException(400, "team_id is required when the evening has teams")
    p = EveningPlayer(evening_id=e.id, **data.model_dump())
    db.add(p)
    db.commit()
    return {"id": p.id, "name": p.name, "team_id": p.team_id}


class PlayerUpdate(TrimmedModel):
    name: Optional[str] = None
    team_id: Optional[int] = None


@router.patch("/{eid}/players/{pid}")
def update_player(eid: int, pid: int, data: PlayerUpdate, db: Session = Depends(get_db),
                  user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    p = db.query(EveningPlayer).filter(EveningPlayer.id == pid, EveningPlayer.evening_id == e.id).first()
    if not p: raise HTTPException(404)
    for k, v in data.model_dump(exclude_none=True).items(): setattr(p, k, v)
    db.commit()
    return {"ok": True}


@router.delete("/{eid}/players/{pid}")
def remove_player(eid: int, pid: int, db: Session = Depends(get_db),
                  user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    p = db.query(EveningPlayer).filter(EveningPlayer.id == pid, EveningPlayer.evening_id == e.id).first()
    if not p: raise HTTPException(404)
    # Delete penalty log entries that reference this player
    db.query(PenaltyLog).filter(PenaltyLog.player_id == pid).delete(synchronize_session=False)
    # Remove player from drink round participant lists
    for dr in db.query(DrinkRound).filter(DrinkRound.evening_id == e.id).all():
        if pid in (dr.participant_ids or []):
            dr.participant_ids = [x for x in dr.participant_ids if x != pid]
    # Clean up game scores and winner refs
    player_key = f"p:{pid}"
    for g in db.query(Game).filter(Game.evening_id == e.id, Game.is_deleted == False).all():
        if g.scores and player_key in g.scores:
            g.scores = {k: v for k, v in g.scores.items() if k != player_key}
        if g.winner_ref == player_key:
            g.winner_ref = None
            g.winner_name = None
    db.delete(p)
    db.commit()
    return {"ok": True}


# ── Teams ──

class TeamCreate(TrimmedModel):
    name: str
    player_ids: List[int] = []


@router.post("/{eid}/teams")
def create_team(eid: int, data: TeamCreate, db: Session = Depends(get_db),
                user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    t = Team(evening_id=e.id, name=data.name)
    db.add(t)
    db.flush()
    for pid in data.player_ids:
        p = db.query(EveningPlayer).filter(EveningPlayer.id == pid, EveningPlayer.evening_id == e.id).first()
        if p: p.team_id = t.id
    db.commit()
    return {"id": t.id, "name": t.name}


class TeamUpdate(TrimmedModel):
    name: Optional[str] = None
    player_ids: Optional[List[int]] = None


@router.patch("/{eid}/teams/{tid}")
def update_team(eid: int, tid: int, data: TeamUpdate, db: Session = Depends(get_db),
                user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    t = db.query(Team).filter(Team.id == tid, Team.evening_id == e.id).first()
    if not t: raise HTTPException(404)
    if data.name: t.name = data.name
    if data.player_ids is not None:
        db.query(EveningPlayer).filter(EveningPlayer.team_id == tid).update({"team_id": None})
        for pid in data.player_ids:
            p = db.query(EveningPlayer).filter(EveningPlayer.id == pid, EveningPlayer.evening_id == e.id).first()
            if p: p.team_id = t.id
    db.commit()
    return {"ok": True}


@router.delete("/{eid}/teams/{tid}")
def delete_team(eid: int, tid: int, db: Session = Depends(get_db),
                user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    t = db.query(Team).filter(Team.id == tid, Team.evening_id == e.id).first()
    if not t: raise HTTPException(404)
    db.query(EveningPlayer).filter(EveningPlayer.team_id == tid).update({"team_id": None})
    db.delete(t)
    db.commit()
    return {"ok": True}


# ── Club team templates → evening ──

@router.post("/{eid}/teams/from-templates")
def apply_club_team_templates(eid: int, shuffle: bool = False, db: Session = Depends(get_db),
                              user: User = Depends(require_club_member)):
    """Create all club team slots as evening teams. shuffle=true randomly distributes players."""
    import random
    e = get_club_evening(eid, user, db)
    templates = db.query(ClubTeam).filter(
        ClubTeam.club_id == user.club_id, ClubTeam.is_active == True
    ).order_by(ClubTeam.sort_order, ClubTeam.name).all()
    if not templates: raise HTTPException(400, "Keine Team-Vorlagen konfiguriert")

    # Remove all existing team assignments first
    db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).update({"team_id": None})
    # Delete existing teams
    for t in e.teams:
        db.delete(t)
    db.flush()

    # Create fresh teams from templates
    teams = []
    for tmpl in templates:
        t = Team(evening_id=e.id, name=tmpl.name)
        db.add(t)
        teams.append(t)
    db.flush()

    # Optionally randomly distribute all evening players across teams
    if shuffle:
        evening_players = list(e.players)
        random.shuffle(evening_players)
        for i, player in enumerate(evening_players):
            player.team_id = teams[i % len(teams)].id

    db.commit()
    db.refresh(e)
    return serialize_evening(e, db)


@router.post("/{eid}/teams/shuffle-players")
def shuffle_team_players(eid: int, db: Session = Depends(get_db),
                         user: User = Depends(require_club_member)):
    """Randomly redistribute existing evening players across existing teams. Does not delete/recreate teams."""
    import random
    e = get_club_evening(eid, user, db)
    if not e.teams:
        raise HTTPException(400, "Keine Teams vorhanden")
    # Clear all team assignments
    db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).update({"team_id": None})
    db.flush()
    # Randomly assign players to existing teams
    players = list(e.players)
    random.shuffle(players)
    teams = list(e.teams)
    for i, player in enumerate(players):
        player.team_id = teams[i % len(teams)].id
    db.commit()
    db.refresh(e)
    return serialize_evening(e, db)


# ── Penalties ──

class PenaltyCreate(TrimmedModel):
    player_ids: Optional[List[int]] = None  # individual players
    team_id: Optional[int] = None  # OR entire team
    penalty_type_name: str
    icon: str = "⚠️"
    amount: float
    mode: str = "euro"
    unit_amount: Optional[float] = None  # default_amount at log time (count mode only)
    client_timestamp: float


@router.post("/{eid}/penalties")
def add_penalty(eid: int, data: PenaltyCreate, background_tasks: BackgroundTasks, db: Session = Depends(get_db),
                user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    require_penalty_access(e, user, db)
    target_players: List[int] = []
    if data.team_id:
        # Team penalty — applies to all team members
        team_players = db.query(EveningPlayer).filter(
            EveningPlayer.team_id == data.team_id, EveningPlayer.evening_id == e.id
        ).all()
        target_players = [p.id for p in team_players]
    else:
        target_players = data.player_ids or []
    players = {p.id: p for p in db.query(EveningPlayer).filter(
        EveningPlayer.evening_id == e.id, EveningPlayer.id.in_(target_players))}
    if any(pid not in players for pid in target_players):
        raise HTTPException(404, "Player not found")
    _one_booking_at_a_time(e, db)
    # A booking is identified by player, type and the device's timestamp. Sent again (the answer got
    # lost), it must not charge twice — and one that has been deleted since must not come back
    known = {l.player_id: l for l in db.query(PenaltyLog).filter(
        PenaltyLog.evening_id == e.id, PenaltyLog.player_id.in_(target_players),
        PenaltyLog.client_timestamp == data.client_timestamp,
        PenaltyLog.penalty_type_name == data.penalty_type_name)}
    booked = []
    created = []
    for pid in target_players:
        if pid in known:
            booked.append(known[pid])
            continue
        log = PenaltyLog(
            evening_id=e.id, player_id=pid, team_id=data.team_id,
            player_name=players[pid].name,
            penalty_type_name=data.penalty_type_name, icon=data.icon,
            amount=data.amount, mode=PenaltyMode(data.mode),
            unit_amount=data.unit_amount,
            client_timestamp=data.client_timestamp, created_by=user.id
        )
        booked.append(log)
        created.append(log)
    with absence_fees_follow(e, user, db):
        db.add_all(created)
    db.flush()
    actor_name = actor_display_name(db, user)
    for log in created:
        unit_suffix = f" ({eur(log.amount)})" if log.mode == PenaltyMode.euro else f" ({int(log.amount)}×)"
        record_audit(
            db,
            club_id=e.club_id,
            user=user,
            category="penalty",
            action="penalty.create",
            entity_type="penalty_log",
            entity_id=log.id,
            summary=f"Strafe {log.penalty_type_name} für {log.player_name}{unit_suffix}",
            after=snapshot_penalty(log),
            actor_name=actor_name,
        )
    db.commit()
    for log in created:
        if log.player_id:
            player = db.query(EveningPlayer).filter(EveningPlayer.id == log.player_id).first()
            if player and player.regular_member_id and data.mode == "euro":
                fee = f"{data.amount:.2f}".replace('.', ',')
                background_tasks.add_task(
                    push_to_regular_member,
                    db,
                    player.regular_member_id,
                    f"{data.icon} {data.penalty_type_name}",
                    f"{fee}€ — {e.date.strftime('%d.%m.%Y')}",
                    _penalty_link(
                        e, f"/#evening:penalties?penalty={log.id}&player={log.player_id}&playerName={log.player_name}"),
                    category="penalties",
                )
    return [{"id": l.id, "player_name": l.player_name, "amount": l.amount} for l in booked]


class PenaltyUpdate(TrimmedModel):
    player_id: Optional[int] = None
    penalty_type_name: Optional[str] = None
    icon: Optional[str] = None
    amount: Optional[float] = None
    mode: Optional[str] = None
    unit_amount: Optional[float] = None  # price per piece (count mode only)
    date: Optional[str] = None  # ISO date string for admin date override


@router.patch("/{eid}/penalties/{lid}")
def update_penalty(eid: int, lid: int, data: PenaltyUpdate, db: Session = Depends(get_db),
                   user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    require_penalty_access(e, user, db)
    l = db.query(PenaltyLog).filter(PenaltyLog.id == lid, PenaltyLog.evening_id == e.id).first()
    if not l: raise HTTPException(404)
    before_pen = snapshot_penalty(l)
    updates = data.model_dump(exclude_none=True)
    if "player_id" in updates and updates["player_id"] != l.player_id:
        player = db.query(EveningPlayer).filter(
            EveningPlayer.id == updates["player_id"], EveningPlayer.evening_id == e.id).first()
        if not player:
            raise HTTPException(404, "Player not found")
        # The entry carries the name; only absence fees point at a member directly
        l.player_name = player.name
        l.regular_member_id = None
    if "date" in updates:
        date_str = updates.pop("date")
        try:
            dt = _parse_date(date_str)
            l.client_timestamp = dt.timestamp() * 1000
        except Exception:
            raise HTTPException(400, "Invalid date format")
    with absence_fees_follow(e, user, db):
        for k, v in updates.items(): setattr(l, k, v)
    db.flush()
    before_val = eur(before_pen["amount"]) if before_pen["mode"] == PenaltyMode.euro.value else f"{int(before_pen['amount'])}×"
    after_pen = snapshot_penalty(l)
    after_val = eur(l.amount) if l.mode == PenaltyMode.euro else f"{int(l.amount)}×"
    details = [f"{old} → {new}" for old, new in (
        (before_pen["player_name"], after_pen["player_name"]),
        (before_pen["penalty_type_name"], after_pen["penalty_type_name"]),
        (before_val, after_val),
    ) if old != new]
    if before_pen["booked_at"] != after_pen["booked_at"]:
        details.append("Zeitpunkt")
    record_audit(
        db,
        club_id=e.club_id,
        user=user,
        category="penalty",
        action="penalty.update",
        entity_type="penalty_log",
        entity_id=l.id,
        summary=f"Strafe {before_pen['penalty_type_name']} ({before_pen['player_name']}) geändert"
                + (f": {', '.join(details)}" if details else ""),
        before=before_pen,
        after=after_pen,
    )
    db.commit()
    return {"ok": True}


# A booking taken back right away is a slip of the finger. Count bookings (quick entry) are not
# announced when they are made, so announcing only their cancellation would tell the member about
# something they never heard of.
QUICK_CORRECTION_SECONDS = 60


def _is_quick_correction(entry: PenaltyLog) -> bool:
    if entry.mode != PenaltyMode.count or entry.created_at is None:
        return False
    # SQLite hands back naive timestamps; the column default is UTC either way
    created = entry.created_at if entry.created_at.tzinfo else entry.created_at.replace(tzinfo=UTC)
    return (datetime.now(UTC) - created).total_seconds() < QUICK_CORRECTION_SECONDS


@router.delete("/{eid}/penalties/{lid}")
def delete_penalty(eid: int,
                   lid: int,
                background_tasks: BackgroundTasks,
                   db: Session = Depends(get_db),
                   user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    require_penalty_access(e, user, db)
    l = db.query(PenaltyLog).filter(PenaltyLog.id == lid, PenaltyLog.evening_id == e.id).first()
    if not l: raise HTTPException(404)
    before_pen = snapshot_penalty(l)
    notify_member_id = None
    if not l.is_deleted and not _is_quick_correction(l):
        notify_member_id = l.regular_member_id
        if not notify_member_id and l.player_id:
            player = db.query(EveningPlayer).filter(EveningPlayer.id == l.player_id).first()
            if player:
                notify_member_id = player.regular_member_id
    with absence_fees_follow(e, user, db):
        l.is_deleted = True
    if not before_pen["is_deleted"]:
        record_audit(
            db,
            club_id=e.club_id,
            user=user,
            category="penalty",
            action="penalty.delete",
            entity_type="penalty_log",
            entity_id=l.id,
            summary=f"Strafe {l.penalty_type_name} ({l.player_name}) storniert",
            before=before_pen,
            after=snapshot_penalty(l),
        )
    db.commit()
    if notify_member_id:
        icon = l.icon or "↩️"
        fee = f"{penalty_euro(l):.2f}".replace('.', ',')
        background_tasks.add_task(
            push_to_regular_member, db,
            notify_member_id, "↩️ Strafe storniert",
           f"{icon} {l.penalty_type_name}: {fee}€ wurde rückgängig gemacht.",
            _penalty_link(e, "/#evening:penalties"), category="penalties")
    return {"ok": True}


def _do_calculate_absence_penalties(
        e: Evening, background_tasks: BackgroundTasks, db: Session, created_by: int,
        notify: bool = True, commit: bool = True) -> dict:
    """Calculate absence penalties for an evening, RSVP-aware.

    Base fee = average penalty of present players (based on finished games).
    Extra fee (no_cancel_fee) applies to absent members who did NOT cancel
    (status is null or 'attending' — only explicit 'absent' RSVP waives the surcharge).
    notify: if False, skip sending push notifications (used for mid-evening recalculation).
    """
    # Delete existing absence entries to allow recalculation
    db.query(PenaltyLog).filter(
        PenaltyLog.evening_id == e.id,
        PenaltyLog.penalty_type_name == "Abwesenheit",
        PenaltyLog.player_id == None,
    ).delete()

    e.absence_base = None
    # Staying home from a Kegelfahrt costs nothing
    if e.trip_id is not None:
        if commit:
            db.commit()
        return {"avg": 0.0, "absent_count": 0}

    present_players = db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).all()
    present_regular_ids = {p.regular_member_id for p in present_players if p.regular_member_id}

    # Look up no_cancel_fee from club settings
    settings = db.query(ClubSettings).filter(ClubSettings.club_id == e.club_id).first()
    no_cancel_fee = to_decimal(((settings.extra or {}).get("no_cancel_fee") or 0) if settings else 0).quantize(
        CENT, rounding=ROUND_HALF_UP)

    base_fee = _average_penalty(e, db)

    # Find ScheduledEvening for RSVP lookup — prefer direct FK, fall back to date match
    scheduled = None
    if e.scheduled_evening_id:
        scheduled = db.query(ScheduledEvening).filter(
            ScheduledEvening.id == e.scheduled_evening_id,
        ).first()
    else:
        scheduled = db.query(ScheduledEvening).filter(
            ScheduledEvening.club_id == e.club_id,
            cast(ScheduledEvening.scheduled_at, SQLDate) == cast(e.date, SQLDate),
        ).first()
    rsvp_map: dict[int, str] = {}
    if scheduled:
        for r in db.query(MemberRsvp).filter(MemberRsvp.scheduled_evening_id == scheduled.id).all():
            rsvp_map[r.regular_member_id] = r.status

    # Absent non-guest RegularMembers. Whoever joined after this evening was no member yet and owes nothing
    absent_members = [m for m in db.query(RegularMember).filter(
        RegularMember.club_id == e.club_id,
        RegularMember.is_active == True,
        RegularMember.is_guest == False,
        RegularMember.deactivated_at.is_(None),
        ~RegularMember.id.in_(present_regular_ids),
    ).all() if not was_guest(m, e.date)]

    now_ts = _as_utc(e.ended_at or datetime.now(UTC)).timestamp() * 1000
    for member in absent_members:
        # Either: properly cancelled (RSVP absent) → base_fee (average of present players)
        # Or: no cancellation → no_cancel_fee only (not additive); fall back to base_fee if unset
        # For ad-hoc evenings (no ScheduledEvening), always use base_fee — no_cancel_fee only
        # applies when RSVP was expected (i.e. there was a scheduled evening with RSVPs).
        rsvp_status = rsvp_map.get(member.id)
        if rsvp_status == RsvpStatus.absent:
            total_fee = base_fee
        elif scheduled and no_cancel_fee > 0:
            total_fee = base_fee + no_cancel_fee
        else:
            total_fee = base_fee
        db.add(PenaltyLog(
            evening_id=e.id,
            player_id=None,
            team_id=None,
            regular_member_id=member.id,
            player_name=member.nickname or member.name,
            penalty_type_name="Abwesenheit",
            icon="🏠",
            amount=float(total_fee),
            mode=PenaltyMode.euro,
            unit_amount=None,
            client_timestamp=now_ts,
            created_by=created_by,
        ))

    if commit:
        db.commit()
    else:
        db.flush()
    if notify:
        for member in absent_members:
            rsvp_status = rsvp_map.get(member.id)
            if rsvp_status == RsvpStatus.absent:
                total_fee = base_fee
            elif scheduled and no_cancel_fee > 0:
                total_fee = base_fee + no_cancel_fee
            else:
                total_fee = base_fee
            fee_str = f"{total_fee:.2f}".replace('.', ',')
            background_tasks.add_task(
                push_to_regular_member,
                db, member.id, "🏠 Abwesenheitsstrafe",
               f"{fee_str}€ für {e.date.strftime('%d.%m.%Y')} — du warst nicht dabei.",
               "/#evening:penalties", category="penalties"
            )
    return {"avg": round_money(base_fee), "absent_count": len(absent_members)}


@router.post("/{eid}/absence-penalties")
def calculate_absence_penalties(eid: int,
background_tasks: BackgroundTasks,
                                db: Session = Depends(get_db),
                                user: User = Depends(require_club_member)):
    """Calculate absence penalties for all absent members. RSVP-aware."""
    e = get_club_evening(eid, user, db)
    require_penalty_access(e, user, db)
    res = _do_calculate_absence_penalties(e, background_tasks, db, user.id, commit=False)
    record_audit(
        db,
        club_id=e.club_id,
        user=user,
        category="penalty",
        action="penalty.absence",
        entity_type="evening",
        entity_id=e.id,
        summary=f"Abwesenheitsstrafen berechnet ({res['absent_count']} Abwesende, Ø {eur(res['avg'])})",
        after=res,
    )
    db.commit()
    return res


class MarkCancelledBody(TrimmedModel):
    member_ids: List[int] = []


@router.post("/{eid}/mark-cancelled")
def mark_cancelled(eid: int, data: MarkCancelledBody, db: Session = Depends(get_db),
                   user: User = Depends(require_club_member)):
    """Admin: mark members as having properly cancelled for an ad-hoc evening.

    Finds or creates a ScheduledEvening for the evening's date and club,
    then creates MemberRsvp entries with status='absent' for the given member IDs.
    This allows the absence-penalty calculation to distinguish cancellations from no-shows.
    """
    e = get_club_evening(eid, user, db)

    # Find or create a ScheduledEvening for this date/club
    scheduled = db.query(ScheduledEvening).filter(
        ScheduledEvening.club_id == e.club_id,
        cast(ScheduledEvening.scheduled_at, SQLDate) == cast(e.date, SQLDate),
    ).first()
    if not scheduled:
        scheduled = ScheduledEvening(
            club_id=e.club_id,
            scheduled_at=e.date,
            venue=e.venue,
            created_by=user.id,
        )
        db.add(scheduled)
        db.flush()

    for mid in data.member_ids:
        member = db.query(RegularMember).filter(
            RegularMember.id == mid, RegularMember.club_id == e.club_id,
        ).first()
        if not member:
            continue
        rsvp = db.query(MemberRsvp).filter(
            MemberRsvp.scheduled_evening_id == scheduled.id,
            MemberRsvp.regular_member_id == mid,
        ).first()
        if rsvp:
            rsvp.status = RsvpStatus.absent
        else:
            db.add(MemberRsvp(
                scheduled_evening_id=scheduled.id,
                regular_member_id=mid,
                status=RsvpStatus.absent,
            ))

    db.commit()
    return {"ok": True, "count": len(data.member_ids)}


# ── Games ──

class GameCreate(TrimmedModel):
    name: str
    template_id: Optional[int] = None
    is_opener: bool = False
    is_president_game: bool = False
    winner_type: str = "individual"
    turn_mode: Optional[str] = None  # 'alternating' | 'block'; only for team games
    loser_penalty: float = 0
    per_point_penalty: float = 0
    manual_penalties: bool = False
    winner_from_score: bool = False
    lower_score_wins: bool = False
    note: Optional[str] = None
    sort_order: int = 0
    client_timestamp: float


@router.post("/{eid}/games")
def add_game(eid: int, data: GameCreate, db: Session = Depends(get_db),
             user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    wt = data.winner_type if data.winner_type in ("team", "individual") else "individual"
    # Opener (König-Spiel) and president game are always individual — crown and pin belong to a single member.
    if data.is_opener and wt == "team":
        raise HTTPException(status_code=400, detail="Opener game must have winner_type=individual")
    if data.is_president_game and wt == "team":
        raise HTTPException(status_code=400, detail="President game must have winner_type=individual")
    _one_booking_at_a_time(e, db)
    resent = db.query(Game).filter(
        Game.evening_id == e.id, Game.name == data.name,
        Game.client_timestamp == data.client_timestamp).first()
    if resent:
        return {"id": resent.id, "name": resent.name}
    g = Game(
        evening_id=e.id,
        name=data.name,
        template_id=data.template_id,
        is_opener=data.is_opener,
        is_president_game=data.is_president_game,
        winner_type=WinnerType(wt),
        turn_mode=data.turn_mode if wt == "team" else None,
        loser_penalty=data.loser_penalty,
        per_point_penalty=data.per_point_penalty,
        manual_penalties=data.manual_penalties,
        winner_from_score=data.winner_from_score,
        lower_score_wins=data.lower_score_wins,
        note=data.note,
        sort_order=data.sort_order,
        status="open",
        client_timestamp=data.client_timestamp,
    )
    db.add(g)
    db.commit()
    return {"id": g.id, "name": g.name}


class GameStart(TrimmedModel):
    client_timestamp: Optional[int] = None  # ms since epoch; used to preserve the true offline start time


@router.post("/{eid}/games/{gid}/start")
def start_game(eid: int, gid: int, data: Optional[GameStart] = None, db: Session = Depends(get_db),
               user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id, Game.is_deleted == False).first()
    if not g: raise HTTPException(404)
    client_ts = data.client_timestamp if data else None
    if g.status != "open":
        if _same_moment(g.started_at, client_ts):
            return {"ok": True}  # sent again: it has been started by this very request
        raise HTTPException(400, "Game is not in open state")
    g.status = "running"
    g.started_at = (
        datetime.fromtimestamp(client_ts / 1000, tz=UTC)
        if client_ts else datetime.now(UTC)
    )
    # Clear any stale camera throws from a previous run
    db.query(GameThrowLog).filter(GameThrowLog.game_id == gid).delete()
    db.commit()
    logger.info("Game started: id=%s name=%r evening_id=%s by user_id=%s", g.id, g.name, eid, user.id)
    return {"ok": True}


# ── Camera throw log ──

class CameraThrowCreate(TrimmedModel):
    throw_num: int
    pins: int
    cumulative: Optional[int] = None
    pin_states: list = []
    player_id: Optional[int] = None


@router.post("/{eid}/games/{gid}/throws")
def add_camera_throw(eid: int, gid: int, data: CameraThrowCreate,
                     background_tasks: BackgroundTasks,
                     db: Session = Depends(get_db),
                     user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id, Game.is_deleted == False).first()
    if not g:
        raise HTTPException(404, "Game not found")
    # Fall back to the game's active_player_id when no explicit player_id is sent (kiosk mode)
    effective_player_id = data.player_id if data.player_id is not None else g.active_player_id
    # Upsert — update if throw_num already exists, otherwise insert
    existing = db.query(GameThrowLog).filter(
        GameThrowLog.game_id == gid,
        GameThrowLog.throw_num == data.throw_num,
    ).first()
    if existing:
        existing.pins = data.pins
        existing.cumulative = data.cumulative
        existing.pin_states = data.pin_states
        if effective_player_id is not None:
            existing.player_id = effective_player_id
    else:
        db.add(GameThrowLog(
            game_id=gid,
            player_id=effective_player_id,
            throw_num=data.throw_num,
            pins=data.pins,
            cumulative=data.cumulative,
            pin_states=data.pin_states,
        ))
    db.commit()
    background_tasks.add_task(event_bus.publish, eid)
    return {"ok": True}


@router.delete("/{eid}/games/{gid}/throws")
def clear_camera_throws(eid: int, gid: int,
                        background_tasks: BackgroundTasks,
                        db: Session = Depends(get_db),
                        user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id).first()
    if not g:
        raise HTTPException(404, "Game not found")
    db.query(GameThrowLog).filter(GameThrowLog.game_id == gid).delete()
    db.commit()
    background_tasks.add_task(event_bus.publish, eid)
    return {"ok": True}


@router.delete("/{eid}/games/{gid}/throws/{tid}")
def delete_camera_throw(eid: int, gid: int, tid: int,
                        background_tasks: BackgroundTasks,
                        db: Session = Depends(get_db),
                        user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id).first()
    if not g:
        raise HTTPException(404, "Game not found")
    throw = db.query(GameThrowLog).filter(GameThrowLog.id == tid, GameThrowLog.game_id == gid).first()
    if not throw:
        raise HTTPException(404, "Throw not found")
    db.delete(throw)
    db.commit()
    background_tasks.add_task(event_bus.publish, eid)
    return {"ok": True}


class CameraThrowUpdate(TrimmedModel):
    pins: int
    cumulative: Optional[int] = None
    pin_states: Optional[list] = None


@router.patch("/{eid}/games/{gid}/throws/{tid}")
def update_camera_throw(eid: int, gid: int, tid: int, data: CameraThrowUpdate,
                        background_tasks: BackgroundTasks,
                        db: Session = Depends(get_db),
                        user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id).first()
    if not g:
        raise HTTPException(404, "Game not found")
    throw = db.query(GameThrowLog).filter(GameThrowLog.id == tid, GameThrowLog.game_id == gid).first()
    if not throw:
        raise HTTPException(404, "Throw not found")
    throw.pins = data.pins
    throw.cumulative = data.cumulative
    if data.pin_states is not None:
        throw.pin_states = data.pin_states
    db.commit()
    background_tasks.add_task(event_bus.publish, eid)
    return {"ok": True}


class ActivePlayerUpdate(TrimmedModel):
    player_id: Optional[int] = None  # None clears the active player


@router.patch("/{eid}/games/{gid}/active-player")
def set_active_player(eid: int, gid: int, data: ActivePlayerUpdate,
                      background_tasks: BackgroundTasks,
                      db: Session = Depends(get_db),
                      user: User = Depends(require_club_member)):
    """Set the currently-throwing player for a game so the kiosk can auto-assign throws."""
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id).first()
    if not g:
        raise HTTPException(404, "Game not found")
    g.active_player_id = data.player_id
    db.commit()
    background_tasks.add_task(event_bus.publish, eid)
    return {"ok": True}


class GameFinish(TrimmedModel):
    winner_ref: str = ""   # "p:{player_id}" or "t:{team_id}"
    winner_name: str = ""
    scores: dict = {}
    # Manual penalties: {"p:{player_id}": amount} or, in team games, {"t:{team_id}": amount} booked for
    # every member of the team. Replaces the calculated loser/per-point penalties.
    player_penalties: Optional[dict[str, float]] = None
    loser_penalty: Optional[float] = None  # override game default
    client_timestamp: Optional[int] = None  # ms since epoch; used to preserve the true offline finish time


def _apply_game_penalties(e: Evening, g: Game, winner_ref: str, db: Session, user: User,
                          background_tasks: BackgroundTasks = None):
    """Delete existing auto-penalties for this game, then recreate."""
    db.query(PenaltyLog).filter(
        PenaltyLog.game_id == g.id,
        PenaltyLog.is_deleted == False,
    ).update({"is_deleted": True})
    db.flush()
    base_penalty = g.loser_penalty
    per_point = g.per_point_penalty or 0
    if base_penalty <= 0 and per_point <= 0:
        return
    scores = g.scores or {}
    winner_score = scores.get(winner_ref, 0) or 0
    is_team_game = winner_ref.startswith("t:")
    losers = [p for p in e.players if
              ("p:" + str(p.id) != winner_ref) and
              (not p.team_id or "t:" + str(p.team_id) != winner_ref)]
    now_ts = _as_utc(g.finished_at or datetime.now(UTC)).timestamp() * 1000
    for p in losers:
        if is_team_game and p.team_id:
            loser_ref = f"t:{p.team_id}"
        else:
            loser_ref = f"p:{p.id}"
        loser_score = scores.get(loser_ref, 0) or 0
        diff = abs(winner_score - loser_score)
        total_penalty = base_penalty + diff * per_point
        if total_penalty <= 0:
            continue
        db.add(PenaltyLog(
            evening_id=e.id, player_id=p.id, player_name=p.name,
            penalty_type_name="Spielstrafe", icon="🏆",
            amount=total_penalty, mode=PenaltyMode.euro,
            game_id=g.id,
            client_timestamp=now_ts, created_by=user.id,
        ))
        if p.regular_member_id:
            fee = f"{total_penalty:.2f}".replace('.', ',')
            if background_tasks:
                background_tasks.add_task(
                    push_to_regular_member, db, p.regular_member_id, f"🏆 Spielstrafe: {g.name}",
                    f"{fee}€ — {e.date.strftime('%d.%m.%Y')}", "/#evening:penalties", "penalties")
            else:
                push_to_regular_member(db, p.regular_member_id, f"🏆 Spielstrafe: {g.name}",
                                       f"{fee}€ — {e.date.strftime('%d.%m.%Y')}", "/#evening:penalties",
                                       category="penalties")


def _apply_player_penalties(e: Evening, g: Game, amounts: dict, db: Session, user: User):
    """Manual-penalties game: replace the game's auto-penalties with the given per-player amounts."""
    db.query(PenaltyLog).filter(
        PenaltyLog.game_id == g.id,
        PenaltyLog.is_deleted == False,
    ).update({"is_deleted": True})
    db.flush()
    now_ts = _as_utc(g.finished_at or datetime.now(UTC)).timestamp() * 1000
    by_ref = {f"p:{p.id}": [p] for p in e.players}
    # A team's amount is what each of its members pays, as with any team penalty
    by_ref.update({f"t:{t.id}": [p for p in e.players if p.team_id == t.id] for t in e.teams})
    for ref, amount in amounts.items():
        members = by_ref.get(ref)
        if members is None:
            raise HTTPException(status_code=400, detail=f"Unknown player or team {ref}")
        if amount is None or amount < 0:
            raise HTTPException(status_code=400, detail="Penalty must not be negative")
        if amount == 0:
            continue
        team_id = int(ref[2:]) if ref.startswith("t:") else None
        for p in members:
            db.add(PenaltyLog(
                evening_id=e.id, player_id=p.id, team_id=team_id, player_name=p.name,
                penalty_type_name="Spielstrafe", icon="🏆",
                amount=amount, mode=PenaltyMode.euro,
                game_id=g.id, client_timestamp=now_ts, created_by=user.id,
            ))


def _hand_president_pin(e: Evening, g: Game, db: Session):
    """The winner of a president game takes over the club's president pin, dated to the game's end.

    Only the latest president game decides: correcting an older one must not take the pin back.
    A team, a guest or a player without a member record cannot hold a pin, so the pin stays where it is.
    """
    if not g.is_president_game or not (g.winner_ref or "").startswith("p:"):
        return
    pin = db.query(ClubPin).filter(ClubPin.club_id == e.club_id, ClubPin.is_president_pin == True).first()
    if not pin:
        return
    later = db.query(Game).join(Evening, Game.evening_id == Evening.id).filter(
        Evening.club_id == e.club_id, Game.id != g.id, Game.is_president_game == True,
        Game.status == "finished", Game.is_deleted == False, Game.finished_at > g.finished_at,
    ).first()
    if later:
        return
    try:
        player = next((p for p in e.players if p.id == int(g.winner_ref[2:])), None)
    except ValueError:
        return
    member = db.query(RegularMember).filter(RegularMember.id == player.regular_member_id).first() \
        if player and player.regular_member_id else None
    if not member or member.is_guest:  # guests cannot hold a pin, as in the pin admin
        return
    pin.holder_regular_member_id = member.id
    pin.holder_name = member.name
    pin.assigned_at = _as_utc(g.finished_at)


def _won_by(g: Game) -> Optional[int]:
    """The evening player who won a finished game, if a single player did."""
    if g.status != "finished" or not (g.winner_ref or "").startswith("p:"):
        return None
    try:
        return int(g.winner_ref[2:])
    except ValueError:
        return None


def _take_back_crown(e: Evening, g: Game, db: Session):
    """The opener game that crowned the king no longer counts (deleted or unmarked): the crown goes to the
    winner of the first remaining finished opener game, or to nobody. Call after `g` stopped counting."""
    winner_pid = _won_by(g)
    if winner_pid is None or not any(p.is_king and p.id == winner_pid for p in e.players):
        return
    db.flush()
    db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).update({"is_king": False})
    first = db.query(Game).filter(
        Game.evening_id == e.id, Game.is_opener == True, Game.status == "finished", Game.is_deleted == False,
    ).order_by(Game.finished_at.asc().nulls_first(), Game.id.asc()).first()
    next_pid = _won_by(first) if first else None
    if next_pid is not None:
        db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id, EveningPlayer.id == next_pid) \
            .update({"is_king": True})


def _take_back_president_pin(e: Evening, g: Game, db: Session):
    """A deleted president game gives back the pin it handed over: to the winner of the latest remaining
    president game, else nobody holds it. A pin moved by hand since then stays where it is."""
    winner_pid = _won_by(g) if g.is_president_game else None
    if winner_pid is None:
        return
    pin = db.query(ClubPin).filter(ClubPin.club_id == e.club_id, ClubPin.is_president_pin == True).first()
    player = next((p for p in e.players if p.id == winner_pid), None)
    if (not pin or not player or not pin.assigned_at or pin.holder_regular_member_id is None
            or pin.holder_regular_member_id != player.regular_member_id
            or _as_utc(pin.assigned_at) != _as_utc(g.finished_at)):
        return
    db.flush()
    previous = db.query(Game).join(Evening, Game.evening_id == Evening.id).filter(
        Evening.club_id == e.club_id, Game.is_president_game == True,
        Game.status == "finished", Game.is_deleted == False,
    ).order_by(Game.finished_at.desc()).first()
    pin.holder_regular_member_id = None
    pin.holder_name = None
    pin.assigned_at = None
    if previous:
        _hand_president_pin(previous.evening, previous, db)


@router.post("/{eid}/games/{gid}/finish")
def finish_game(eid: int, gid: int, data: GameFinish, background_tasks: BackgroundTasks,
                db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    e_date_str = format_datetime(e.date, locale=user.preferred_locale or "de")
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id, Game.is_deleted == False).first()
    if not g: raise HTTPException(404)
    if not data.winner_ref:
        raise HTTPException(status_code=400, detail="winner_ref required")
    # The same finish sent again: redoing it would drop later corrections and notify everyone twice
    if (g.status == "finished" and data.player_penalties is None and _same_moment(g.finished_at, data.client_timestamp)
            and (g.winner_ref, g.scores or {}) == (data.winner_ref, data.scores)
            and data.loser_penalty in (None, g.loser_penalty)):
        return {"ok": True}
    g.winner_ref = data.winner_ref
    g.winner_name = data.winner_name
    g.scores = data.scores
    if data.loser_penalty is not None:
        g.loser_penalty = data.loser_penalty
    was_finished = g.status == "finished"
    if not was_finished:
        g.status = "finished"
        g.finished_at = (
            datetime.fromtimestamp(data.client_timestamp / 1000, tz=UTC)
            if data.client_timestamp else datetime.now(UTC)
        )
    # The penalties sent decide the game's mode, so a result booked the wrong way can be corrected afterwards.
    g.manual_penalties = data.player_penalties is not None
    if data.player_penalties is not None:
        _apply_player_penalties(e, g, data.player_penalties, db, user)
    else:
        _apply_game_penalties(e, g, data.winner_ref, db, user, background_tasks)
    _hand_president_pin(e, g, db)
    # King: only the first finished opener game crowns the evening's king — playing
    # another opener game later must keep the first king intact (re-finishing that first
    # opener game still updates the king if the winner was corrected).
    if g.is_opener and data.winner_ref.startswith("p:"):
        earlier_king = any(p.is_king for p in e.players)
        first_finished_opener = db.query(Game).filter(
            Game.evening_id == e.id,
            Game.is_opener == True,
            Game.status == "finished",
            Game.is_deleted == False,
        ).order_by(Game.finished_at.asc().nulls_first(), Game.id.asc()).first()
        can_re_crown = (
            not earlier_king
            or (was_finished and first_finished_opener is not None and first_finished_opener.id == g.id)
        )
        if can_re_crown:
            db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).update({"is_king": False})
            db.flush()
            try:
                winner_pid = int(data.winner_ref[2:])
                winner_player = db.query(EveningPlayer).filter(EveningPlayer.id == winner_pid).first()
                if winner_player:
                    winner_player.is_king = True
                    if winner_player.regular_member_id:
                        background_tasks.add_task(
                            push_to_regular_member, db, winner_player.regular_member_id, "👑 Du bist König!",
                            f"Du hast das Eröffnungsspiel am {e_date_str} gewonnen.",
                            "/#evening:games", "games")
            except (ValueError, IndexError):
                pass
    db.flush()
    game_pens = db.query(PenaltyLog).filter(
        PenaltyLog.game_id == g.id,
        PenaltyLog.is_deleted == False,
    ).all()
    if game_pens or was_finished:
        total_pen = round(sum(p.amount for p in game_pens), 2)
        record_audit(
            db,
            club_id=e.club_id,
            user=user,
            category="penalty",
            action="penalty.game_finish",
            entity_type="game",
            entity_id=g.id,
            summary=f"Spielstrafen für {g.name}: {len(game_pens)} Einträge ({eur(total_pen)})",
            after={
                "game_id": g.id,
                "game_name": g.name,
                "winner_ref": data.winner_ref,
                "penalty_count": len(game_pens),
                "total_amount": total_pen,
            },
        )
    # Auto-recalculate absence penalties atomically in the same transaction (silent, no push)
    if e.players:
        abs_res = _do_calculate_absence_penalties(e, background_tasks, db, user.id, notify=False, commit=False)
        if abs_res["absent_count"] > 0:
            record_audit(
                db,
                club_id=e.club_id,
                user=user,
                category="penalty",
                action="penalty.absence",
                entity_type="evening",
                entity_id=e.id,
                summary=f"Abwesenheitsstrafen aktualisiert ({abs_res['absent_count']} Abwesende, Ø {eur(abs_res['avg'])})",
                after=abs_res,
            )
    db.commit()
    logger.info("Game finished: id=%s name=%r winner=%r evening_id=%s by user_id=%s", g.id, g.name, data.winner_ref, eid, user.id)
    return {"ok": True}


class GameUpdate(TrimmedModel):
    name: Optional[str] = None
    is_opener: Optional[bool] = None
    is_president_game: Optional[bool] = None
    winner_type: Optional[str] = None
    turn_mode: Optional[str] = None
    loser_penalty: Optional[float] = None
    per_point_penalty: Optional[float] = None
    note: Optional[str] = None
    started_at: Optional[str] = None  # ISO datetime; admin-only retroactive correction
    finished_at: Optional[str] = None  # ISO datetime; admin-only retroactive correction


@router.patch("/{eid}/games/{gid}")
def update_game(eid: int, gid: int, data: GameUpdate, db: Session = Depends(get_db),
                user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id).first()
    if not g: raise HTTPException(404)
    changed = data.model_dump(exclude_none=True, exclude={"started_at", "finished_at"})
    penalty_changed = "loser_penalty" in changed or "per_point_penalty" in changed
    # Opener (König-Spiel) is always individual.
    final_opener = changed.get("is_opener", g.is_opener)
    final_winner_type = changed.get("winner_type", g.winner_type)
    if isinstance(final_winner_type, WinnerType):
        final_winner_type = final_winner_type.value
    if final_opener and final_winner_type == "team":
        raise HTTPException(status_code=400, detail="Opener game must have winner_type=individual")
    if changed.get("is_president_game", g.is_president_game) and final_winner_type == "team":
        raise HTTPException(status_code=400, detail="President game must have winner_type=individual")
    # Retroactive start/finish timestamp correction — admin-only, since it rewrites the evening's record.
    # Parsed and validated *before* any assignment so a rejected request leaves the session clean.
    # Existing values are normalized to UTC-aware too (some DB backends round-trip naive datetimes
    # even for timezone-aware columns) so a partial update never mixes naive/aware comparisons below.
    new_started_at = g.started_at.replace(tzinfo=UTC) if g.started_at and not g.started_at.tzinfo else g.started_at
    new_finished_at = g.finished_at.replace(tzinfo=UTC) if g.finished_at and not g.finished_at.tzinfo else g.finished_at
    if data.started_at is not None or data.finished_at is not None:
        if e.is_closed and not user.has_role(UserRole.admin, UserRole.treasurer):
            raise HTTPException(status_code=403, detail="Club admin or treasurer role required to edit game timestamps on a closed evening")
        try:
            if data.started_at is not None:
                parsed = datetime.fromisoformat(data.started_at)
                new_started_at = parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
            if data.finished_at is not None:
                parsed = datetime.fromisoformat(data.finished_at)
                new_finished_at = parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid timestamp format")
        if new_started_at and new_finished_at and new_finished_at < new_started_at:
            raise HTTPException(status_code=400, detail="finished_at must not be before started_at")

    finished_at_changed = new_finished_at != g.finished_at

    lost_opener = g.is_opener and changed.get("is_opener") is False
    for k, v in changed.items():
        setattr(g, k, v)
    g.started_at = new_started_at
    g.finished_at = new_finished_at

    # Marked as president game after the fact (e.g. forgotten when it was added): hand over the pin now
    if g.status == "finished" and changed.get("is_president_game") is True:
        _hand_president_pin(e, g, db)
    # No longer the opener game: its winner is no longer king
    if lost_opener:
        _take_back_crown(e, g, db)

    # Re-apply loser penalties if game is finished and penalty amount changed
    # (this also retimes them to the — possibly just-updated — g.finished_at).
    if g.status == "finished" and penalty_changed and g.winner_ref and not g.manual_penalties:
        _apply_game_penalties(e, g, g.winner_ref, db, user)
        db.flush()
        game_pens = db.query(PenaltyLog).filter(
            PenaltyLog.game_id == g.id,
            PenaltyLog.is_deleted == False,
        ).all()
        total_pen = round(sum(p.amount for p in game_pens), 2)
        record_audit(
            db,
            club_id=e.club_id,
            user=user,
            category="penalty",
            action="penalty.game_update",
            entity_type="game",
            entity_id=g.id,
            summary=f"Spielstrafen für {g.name} neu berechnet: {len(game_pens)} Einträge ({eur(total_pen)})",
            after={"game_id": g.id, "game_name": g.name, "penalty_count": len(game_pens), "total_amount": total_pen},
        )
    elif g.status == "finished" and finished_at_changed and g.finished_at:
        # Only the timestamp moved — retime the existing auto-penalties in place
        # instead of deleting/recreating them.
        db.query(PenaltyLog).filter(
            PenaltyLog.game_id == g.id,
            PenaltyLog.is_deleted == False,
        ).update({"client_timestamp": _as_utc(g.finished_at).timestamp() * 1000})
    db.commit()
    return {"ok": True}


@router.delete("/{eid}/games/{gid}")
def delete_game(eid: int, gid: int, db: Session = Depends(get_db),
                user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    g = db.query(Game).filter(Game.id == gid, Game.evening_id == e.id).first()
    if not g: raise HTTPException(404)
    game_pens = db.query(PenaltyLog).filter(
        PenaltyLog.game_id == gid,
        PenaltyLog.is_deleted == False,
    ).all()
    # Soft-delete auto-penalties too
    db.query(PenaltyLog).filter(PenaltyLog.game_id == gid).update({"is_deleted": True})
    g.is_deleted = True
    # A deleted game takes back the crown and the president pin it gave
    _take_back_crown(e, g, db)
    _take_back_president_pin(e, g, db)
    if game_pens:
        total_pen = round(sum(p.amount for p in game_pens), 2)
        record_audit(
            db,
            club_id=e.club_id,
            user=user,
            category="penalty",
            action="penalty.game_delete",
            entity_type="game",
            entity_id=g.id,
            summary=f"Spiel {g.name} gelöscht ({len(game_pens)} Strafen storniert, {eur(total_pen)})",
            before={"game_id": g.id, "game_name": g.name, "penalty_count": len(game_pens), "total_amount": total_pen},
        )
    db.commit()
    return {"ok": True}


# ── Drinks ──

class DrinkCreate(TrimmedModel):
    drink_type: str  # "beer" | "shots"
    variety: Optional[str] = None
    participant_ids: List[int]
    client_timestamp: float


@router.post("/{eid}/drinks")
def add_drink_round(eid: int, data: DrinkCreate, db: Session = Depends(get_db),
                    user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    _one_booking_at_a_time(e, db)
    resent = db.query(DrinkRound).filter(
        DrinkRound.evening_id == e.id, DrinkRound.drink_type == DrinkType(data.drink_type),
        DrinkRound.client_timestamp == data.client_timestamp).first()
    if resent:
        return {"id": resent.id, "drink_type": resent.drink_type}
    r = DrinkRound(evening_id=e.id, drink_type=DrinkType(data.drink_type),
                   variety=data.variety, participant_ids=data.participant_ids,
                   client_timestamp=data.client_timestamp)
    db.add(r)
    db.commit()
    return {"id": r.id, "drink_type": r.drink_type}


class DrinkUpdate(TrimmedModel):
    variety: Optional[str] = None
    participant_ids: Optional[List[int]] = None


@router.patch("/{eid}/drinks/{rid}")
def update_drink_round(eid: int, rid: int, data: DrinkUpdate, db: Session = Depends(get_db),
                       user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    r = db.query(DrinkRound).filter(DrinkRound.id == rid, DrinkRound.evening_id == e.id).first()
    if not r: raise HTTPException(404)
    for k, v in data.model_dump(exclude_none=True).items(): setattr(r, k, v)
    db.commit()
    return {"ok": True}


@router.delete("/{eid}/drinks/{rid}")
def delete_drink_round(eid: int, rid: int, db: Session = Depends(get_db),
                       user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    r = db.query(DrinkRound).filter(DrinkRound.id == rid, DrinkRound.evening_id == e.id).first()
    if not r: raise HTTPException(404)
    r.is_deleted = True
    db.commit()
    return {"ok": True}


# ── Highlights ──

class HighlightCreate(TrimmedModel):
    text: Optional[str] = None
    media_url: Optional[str] = None


@router.post("/{eid}/highlights")
def add_highlight(eid: int, data: HighlightCreate, db: Session = Depends(get_db),
                  user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    if e.is_closed:
        raise HTTPException(400, "Evening is closed")
    text = data.text.strip() if data.text else None
    media_url = data.media_url or None
    if not text and not media_url:
        raise HTTPException(400, "Text or media is required")
    h = EveningHighlight(evening_id=eid, text=text, media_url=media_url, created_by=user.id)
    db.add(h)
    db.commit()
    db.refresh(h)
    return {"id": h.id, "text": h.text, "media_url": h.media_url,
            "created_at": h.created_at.isoformat() if h.created_at else None}


@router.delete("/{eid}/highlights/{hid}", status_code=204)
def delete_highlight(eid: int, hid: int, db: Session = Depends(get_db),
                     user: User = Depends(require_club_member)):
    e = get_club_evening(eid, user, db)
    h = db.query(EveningHighlight).filter(EveningHighlight.id == hid, EveningHighlight.evening_id == e.id).first()
    if not h:
        raise HTTPException(404, "Highlight not found")
    db.delete(h)
    db.commit()


# ── King Predictions (Königs-Tippspiel) ──

class KingPredictionSet(TrimmedModel):
    predicted_member_id: int


@router.get("/{eid}/king-prediction")
def get_evening_king_predictions(
    eid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    e = get_club_evening(eid, user, db)
    return build_prediction_context(
        db, club_id=user.club_id, my_member_id=user.regular_member_id, evening=e,
    )


@router.put("/{eid}/king-prediction")
def set_evening_king_prediction(
    eid: int,
    data: KingPredictionSet,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    e = get_club_evening(eid, user, db)
    res = upsert_king_prediction(
        db,
        club_id=user.club_id,
        predictor_member_id=user.regular_member_id,
        predicted_member_id=data.predicted_member_id,
        user_id=user.id,
        evening=e,
    )
    background_tasks.add_task(event_bus.publish, e.id)
    return res


@router.delete("/{eid}/king-prediction")
def delete_evening_king_prediction(
    eid: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    e = get_club_evening(eid, user, db)
    res = remove_king_prediction(
        db,
        club_id=user.club_id,
        predictor_member_id=user.regular_member_id,
        evening=e,
    )
    background_tasks.add_task(event_bus.publish, e.id)
    return res


@router.get("/{eid}/events")
async def stream_evening_events(
        eid: int,
        token: str = Query(...),
):
    """SSE stream — pushes 'updated' whenever the evening changes.

    The DB session is opened, used for auth, then explicitly closed before
    entering the infinite streaming loop.  This prevents holding a pool
    connection for the entire lifetime of the SSE connection (which would
    exhaust the QueuePool when many clients are connected simultaneously).
    """
    payload = decode_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid token")

    try:
        user_id = int(payload.get("sub"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    # Auth check: open a session, validate, then close it immediately so the
    # pool slot is returned before we start the potentially long-lived stream.
    async with AsyncSessionLocal() as db:
        user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
        if not user or not user.is_active or not user.club_id:
            raise HTTPException(status_code=401, detail="Unauthorized")
        sid = payload.get("sid")
        if sid:
            live = (await db.execute(select(RefreshToken.id).where(
                RefreshToken.user_id == user.id,
                RefreshToken.family_id == str(sid),
                RefreshToken.revoked_at.is_(None),
                RefreshToken.rotated_at.is_(None),
                RefreshToken.expires_at > datetime.now(UTC),
            ))).scalar_one_or_none()
            if not live:
                raise HTTPException(status_code=401, detail="Session revoked")
        e = (await db.execute(select(Evening).where(Evening.id == eid, Evening.club_id == user.club_id))).scalar_one_or_none()
        if not e:
            raise HTTPException(status_code=404, detail="Evening not found")
    # DB session is now closed; pool slot has been returned.

    async def event_stream():
        q = event_bus.subscribe(eid)
        try:
            yield "data: connected\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=25)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            event_bus.unsubscribe(eid, q)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
