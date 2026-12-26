"""Scheduled evenings and RSVP management — plan future bowling sessions in advance."""
import logging
import secrets
from datetime import UTC, date as date_type, datetime, time as time_type, timedelta
from typing import Optional

from babel.dates import format_datetime
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Request
from fastapi.responses import Response
from pydantic import Field
from sqlalchemy import func, or_
from core.schemas import TrimmedModel
from sqlalchemy.orm import Session

from api.deps import require_club_member
from core.clubtime import club_tz, club_vtimezone, wall_to_utc, wall_now
from api.v1.evenings import _parse_date, _do_calculate_absence_penalties
from services.audit_log import eur, record_audit
from core.database import get_db
from core.email import email_theme
from core.events import event_bus
from core.i18n import t as tr
from core.push import push_to_regular_member, push_to_club
from models.bowling import BowlingScore
from models.club import Club, ClubSettings, ClubPin
from models.committee import ClubTrip, TripRsvp
from models.evening import RegularMember, Evening, EveningPlayer, KingPrediction
from models.penalty import PenaltyLog
from models.payment import MemberPayment, PaymentRequest
from models.schedule import EveningSeries, ScheduledEvening, MemberRsvp, RsvpStatus, ScheduledEveningGuest
from models.season import SeasonSnapshot
from models.user import InviteToken, User
from services.celebrations import (
    celebrations_for_schedule_list,
    celebrations_for_scheduled_evening,
)
from services.evening_series import (
    SeriesRepeat,
    adopt_evenings,
    adoptable_evenings,
    end_series,
    extend_series,
    ical_rrule,
    next_after_window,
    on_rule,
    rule_fits,
    update_series,
)
from services.king_predictions import (
    batch_prediction_summaries_for_schedules,
    build_prediction_context,
    remove_king_prediction,
    upsert_king_prediction,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/schedule", tags=["schedule"])



def _serialize_guest(g: ScheduledEveningGuest) -> dict:
    return {"id": g.id, "name": g.name, "regular_member_id": g.regular_member_id}


def _active_member_ids_for_club(db: Session, club_id: int) -> set[int]:
    return {
        m_id for (m_id,) in db.query(RegularMember.id).filter(
            RegularMember.club_id == club_id,
            RegularMember.is_active == True,
            RegularMember.is_guest == False,
            RegularMember.deactivated_at.is_(None),
        )
    }


def _serialize_scheduled_evening(
    se: ScheduledEvening,
    my_regular_member_id: Optional[int],
    db=None,
    *,
    active_member_ids: Optional[set[int]] = None,
    prediction_summary: Optional[dict] = None,
    celebrations: Optional[list[dict]] = None,
) -> dict:
    rsvps = se.rsvps
    absent_ids = {r.regular_member_id for r in rsvps if r.status == RsvpStatus.absent}
    current_ids = active_member_ids
    if current_ids is None and db is not None:
        # Current members only (left, guest or deactivated members don't count — same roster as the
        # RSVP sheet, list_rsvps). No RSVP counts as participation: everyone except those who declined.
        current_ids = _active_member_ids_for_club(db, se.club_id)
    if current_ids is not None:
        attending_count = len(current_ids - absent_ids)
        absent_count = len(current_ids & absent_ids)
    else:
        attending_count = len([r for r in rsvps if r.status == RsvpStatus.attending])
        absent_count = len(absent_ids)
    my_rsvp = None
    if my_regular_member_id:
        for r in se.rsvps:
            if r.regular_member_id == my_regular_member_id:
                my_rsvp = r.status
                break
    sa_utc = se.scheduled_at.astimezone(UTC) if se.scheduled_at.tzinfo else se.scheduled_at.replace(tzinfo=UTC)
    if prediction_summary is not None:
        linked_evening_id = prediction_summary["evening_id"]
        king_tip_count = prediction_summary["king_tip_count"]
        my_king_prediction = prediction_summary["my_king_prediction"]
        king_prediction_locked = prediction_summary["king_prediction_locked"]
    else:
        linked_evening_id = None
        king_tip_count = 0
        my_king_prediction = None
        king_prediction_locked = False
        if db is not None:
            linked = db.query(Evening).filter(
                Evening.scheduled_evening_id == se.id,
            ).order_by(Evening.is_closed, Evening.id.desc()).first()
            if linked:
                linked_evening_id = linked.id
            pred_ctx = build_prediction_context(
                db,
                club_id=se.club_id,
                my_member_id=my_regular_member_id,
                evening=linked,
                scheduled_evening=None if linked else se,
            )
            king_tip_count = pred_ctx["total_tips"]
            my_king_prediction = pred_ctx["my_prediction"]
            king_prediction_locked = pred_ctx["locked"]
    return {
        "id": se.id,
        "scheduled_at": sa_utc.strftime('%Y-%m-%dT%H:%M'),
        "venue": se.venue,
        "note": se.note,
        "created_at": se.created_at.isoformat() if se.created_at else None,
        "attending_count": attending_count,
        "absent_count": absent_count,
        "my_rsvp": my_rsvp,
        "guests": [_serialize_guest(g) for g in se.guests],
        "evening_id": linked_evening_id,
        "guest_requests_enabled": bool(se.guest_requests_enabled),
        "series": _serialize_series(se.series),
        "king_tip_count": king_tip_count,
        "my_king_prediction": my_king_prediction,
        "king_prediction_locked": king_prediction_locked,
        "celebrations": (
            celebrations
            if celebrations is not None
            else (celebrations_for_scheduled_evening(db, se) if db is not None else [])
        ),
    }


def _serialize_series(series: Optional[EveningSeries]) -> Optional[dict]:
    """The running series an evening belongs to; None once the series has ended."""
    if series is None or series.is_ended:
        return None
    return {
        "id": series.id,
        "repeat": series.repeat,
        "start_date": _utc_day(series.start_at).isoformat(),
        "until": series.until.isoformat() if series.until else None,
        "time": series.start_at.strftime('%H:%M'),
        "venue": series.venue,
        "note": series.note,
        "guest_requests_enabled": bool(series.guest_requests_enabled),
    }


def _get_running_series(series_id: int, club_id: int, db: Session) -> EveningSeries:
    """The series, locked against the nightly job; 404 once it has ended."""
    series = db.query(EveningSeries).filter(
        EveningSeries.id == series_id,
        EveningSeries.club_id == club_id,
        EveningSeries.is_ended == False,  # noqa: E712 — SQLAlchemy filter
    ).with_for_update().first()
    if not series:
        raise HTTPException(404, "Series not found")
    return series


def _require_not_played(se: ScheduledEvening, db: Session) -> None:
    """A date whose evening is closed is history and must never change."""
    if db.query(Evening.id).filter(
        Evening.scheduled_evening_id == se.id, Evening.is_closed == True,  # noqa: E712 — SQLAlchemy filter
    ).first():
        raise HTTPException(409, "Der Abend zu diesem Termin ist schon abgeschlossen")


def _get_se(sid: int, club_id: int, db: Session) -> ScheduledEvening:
    se = db.query(ScheduledEvening).filter(
        ScheduledEvening.id == sid, ScheduledEvening.club_id == club_id,
        ScheduledEvening.is_deleted == False,
    ).first()
    if not se:
        raise HTTPException(404, "Scheduled evening not found")
    return se


# ── Scheduled Evening CRUD ────────────────────────────────────────────────────

@router.get("/")
def list_scheduled_evenings(
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    items = db.query(ScheduledEvening).filter(
        ScheduledEvening.club_id == user.club_id,
        ScheduledEvening.is_deleted == False,
    ).order_by(ScheduledEvening.scheduled_at).all()
    active_ids = _active_member_ids_for_club(db, user.club_id)
    pred_summaries = batch_prediction_summaries_for_schedules(
        db,
        club_id=user.club_id,
        schedule_ids=[se.id for se in items],
        my_member_id=user.regular_member_id,
    )
    celeb_map = celebrations_for_schedule_list(db, user.club_id, items)
    return [
        _serialize_scheduled_evening(
            se,
            user.regular_member_id,
            db,
            active_member_ids=active_ids,
            prediction_summary=pred_summaries.get(se.id),
            celebrations=celeb_map.get(se.id, []),
        )
        for se in items
    ]


class ScheduledEveningCreate(TrimmedModel):
    date: str = None
    venue: Optional[str] = None
    note: Optional[str] = None
    guest_requests_enabled: bool = True  # public "Gastkegeln anfragen" link for this evening


@router.post("/")
def create_scheduled_evening(
    data: ScheduledEveningCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    scheduled_at = _parse_date(data.date)
    se = ScheduledEvening(
        club_id=user.club_id,
        created_by=user.id,
        scheduled_at=scheduled_at,
        venue=data.venue,
        note=data.note,
        guest_requests_enabled=data.guest_requests_enabled,
    )
    db.add(se)
    db.commit()
    db.refresh(se)
    logger.info("Scheduled evening created: id=%d club=%d user=%d date=%s", se.id, user.club_id, user.id, scheduled_at.isoformat())
    announce_scheduled_evening(se, background_tasks, db, user)
    return _serialize_scheduled_evening(se, user.regular_member_id, db)


def announce_scheduled_evening(se: ScheduledEvening, background_tasks: BackgroundTasks, db: Session, user: User) -> None:
    """Tell the club about one newly planned evening."""
    date_str = format_datetime(se.scheduled_at, locale=user.preferred_locale)
    venue_str = f" · {se.venue}" if se.venue else ""
    background_tasks.add_task(
        push_to_club,
        db,
        user.club_id,
        "📅 Neuer Kegeltermin",
        f"Kegelabend am {date_str}{venue_str} eingetragen.",
        f"/#schedule?event={se.id}",
        category="schedule",
    )


def _serialize_adoptable(series: EveningSeries, db: Session) -> list[dict]:
    return [
        {
            "id": se.id,
            "scheduled_at": se.scheduled_at.strftime('%Y-%m-%dT%H:%M'),
            "on_rule": on_rule(series, _utc_day(se.scheduled_at)),
        }
        for se in adoptable_evenings(db, series)
    ]


@router.get("/series")
def list_evening_series(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """The running series, each with the single evenings that could join it."""
    running = db.query(EveningSeries).filter(
        EveningSeries.club_id == user.club_id,
        EveningSeries.is_ended == False,  # noqa: E712 — SQLAlchemy filter
        or_(EveningSeries.until.is_(None), EveningSeries.until >= wall_now().date()),
    ).order_by(EveningSeries.id).all()
    return [{**_serialize_series(s), "adoptable": _serialize_adoptable(s, db)} for s in running]


class AdoptEvenings(TrimmedModel):
    evening_ids: list[int]


@router.post("/series/{series_id}/adopt")
def adopt_into_series(
    series_id: int,
    data: AdoptEvenings,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    """Take the chosen single evenings into the series. Nothing about the evenings themselves changes."""
    series = _get_running_series(series_id, user.club_id, db)
    adopted = adopt_evenings(db, series, data.evening_ids)
    db.commit()
    logger.info("Evenings adopted into series: id=%d club=%d user=%d count=%d", series_id, user.club_id, user.id, adopted)
    return {"adopted_count": adopted}


class EveningSeriesCreate(TrimmedModel):
    start: str  # first evening, YYYY-MM-DDTHH:MM
    repeat: SeriesRepeat
    until: Optional[date_type] = None  # open-ended when missing
    venue: Optional[str] = None
    note: Optional[str] = None
    guest_requests_enabled: bool = True


@router.post("/series")
def create_evening_series(
    data: EveningSeriesCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    """Start a recurring evening. Its evenings appear a few months ahead and are topped up daily."""
    try:
        start_at = _parse_date(data.start)
    except ValueError as e:
        raise HTTPException(400, "Invalid date format — use YYYY-MM-DDTHH:MM or YYYY-MM-DD") from e
    start = _utc_day(start_at)
    if not rule_fits(start, data.repeat):
        raise HTTPException(400, "The first date does not match the repeat rule")
    if data.until and data.until < max(start, wall_now().date()):
        raise HTTPException(400, "until must not be before the first date or in the past")
    series = EveningSeries(
        club_id=user.club_id,
        created_by=user.id,
        start_at=start_at,
        repeat=data.repeat,
        until=data.until,
        venue=data.venue,
        note=data.note,
        guest_requests_enabled=data.guest_requests_enabled,
    )
    db.add(series)
    db.flush()
    created = extend_series(db, series)
    db.commit()
    logger.info("Evening series created: id=%d club=%d user=%d evenings=%d", series.id, user.club_id, user.id, len(created))
    if len(created) == 1:
        announce_scheduled_evening(created[0], background_tasks, db, user)
    elif created:
        first, last = created[0].scheduled_at, created[-1].scheduled_at
        background_tasks.add_task(
            push_to_club,
            db,
            user.club_id,
            "📅 Neue Kegeltermine",
            f"{len(created)} Kegelabende vom {first.strftime('%d.%m.%Y')} bis {last.strftime('%d.%m.%Y')} eingetragen.",
            "/#schedule",
            category="schedule",
        )
    return {"id": series.id, "created_count": len(created), "adoptable": _serialize_adoptable(series, db)}


class EveningSeriesUpdate(TrimmedModel):
    time: time_type
    until: Optional[date_type] = None
    venue: Optional[str] = None
    note: Optional[str] = None
    guest_requests_enabled: bool


@router.put("/series/{series_id}")
def update_evening_series(
    series_id: int,
    data: EveningSeriesUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    """Change a series and its upcoming evenings. Past and started evenings stay."""
    series = _get_running_series(series_id, user.club_id, db)
    if data.until and data.until < max(_utc_day(series.start_at), wall_now().date()):
        raise HTTPException(400, "until must not be before the first date or in the past")
    time_changed = series.start_at.strftime('%H:%M') != data.time.strftime('%H:%M')
    created, cancelled = update_series(
        db, series, start_time=data.time, until=data.until, venue=data.venue or None, note=data.note or None,
        guest_requests_enabled=data.guest_requests_enabled)
    db.commit()
    logger.info("Evening series updated: id=%d club=%d user=%d created=%d cancelled=%d",
                series_id, user.club_id, user.id, created, cancelled)
    changes = []
    if time_changed:
        changes.append(f"Die Kegelabende beginnen jetzt um {data.time.strftime('%H:%M')} Uhr.")
    if cancelled:
        changes.append(f"Die Serie endet am {data.until.strftime('%d.%m.%Y')}, spätere Kegelabende entfallen.")
    if changes:
        background_tasks.add_task(
            push_to_club, db, user.club_id, "📅 Terminserie geändert", " ".join(changes),
            "/#schedule", category="schedule",
        )
    return {"created_count": created, "cancelled_count": cancelled}


@router.delete("/series/{series_id}")
def end_evening_series(
    series_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    """End a series and cancel its upcoming evenings. Past and started evenings stay."""
    series = _get_running_series(series_id, user.club_id, db)
    cancelled = end_series(db, series)
    db.commit()
    logger.info("Evening series ended: id=%d club=%d user=%d cancelled=%d", series_id, user.club_id, user.id, cancelled)
    if cancelled:
        background_tasks.add_task(
            push_to_club,
            db,
            user.club_id,
            "📅 Terminserie beendet",
            "1 kommender Kegelabend entfällt." if cancelled == 1 else f"{cancelled} kommende Kegelabende entfallen.",
            "/#schedule",
            category="schedule",
        )
    return {"cancelled_count": cancelled}


class ScheduledEveningUpdate(TrimmedModel):
    date: Optional[str] = None
    venue: Optional[str] = None
    note: Optional[str] = None
    guest_requests_enabled: Optional[bool] = None


@router.patch("/{sid}")
def update_scheduled_evening(
    sid: int,
    data: ScheduledEveningUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    _require_not_played(se, db)
    old_date = se.scheduled_at
    updates = data.model_dump(exclude_none=True)
    if "date" in updates:
        updates["scheduled_at"] = _parse_date(updates.pop("date"))
    for k, v in updates.items():
        setattr(se, k, v)
    db.commit()
    db.refresh(se)
    new_date = se.scheduled_at
    if (abs(old_date - new_date) / 60.0).seconds > 60:
        background_tasks.add_task(
        push_to_club,
        db,
        user.club_id,
        "📅 Kegeltermin verschoben",
        f"Kegelabend verschoben von {format_datetime(old_date, locale=user.preferred_locale)} auf {format_datetime(new_date, locale=user.preferred_locale)}.",
        f"/#schedule?event={se.id}",
        category="schedule",
        )
    return _serialize_scheduled_evening(se, user.regular_member_id, db)


@router.delete("/{sid}", status_code=204)
def delete_scheduled_evening(
    sid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    _require_not_played(se, db)
    se.is_deleted = True
    db.commit()
    logger.info("Scheduled evening deleted: id=%d club=%d user=%d", sid, user.club_id, user.id)


# ── Guests ────────────────────────────────────────────────────────────────────

def _known_guest_by_name(db: Session, club_id: int, name: str) -> Optional[RegularMember]:
    """An active roster entry usable as a known guest whose full name matches exactly.

    Same population as the frontend's "Bekannte Gäste" chips: guests and deactivated (former)
    members. Matching is on the full name only — never the Kegelname — and case-insensitive, so
    "anna gast" links to "Anna Gast" instead of creating a duplicate.
    """
    return (
        db.query(RegularMember)
        .filter(
            RegularMember.club_id == club_id,
            RegularMember.is_active == True,  # noqa: E712 — SQLAlchemy filter
            or_(RegularMember.is_guest == True, RegularMember.deactivated_at.isnot(None)),  # noqa: E712
            func.lower(RegularMember.name) == name.strip().lower(),
        )
        .order_by(RegularMember.is_guest.desc(), RegularMember.id)
        .first()
    )


def ensure_guest_member(db: Session, club_id: int, name: str) -> RegularMember:
    """The roster entry behind a planned guest — linked when one exists, created otherwise.

    Every newly entered guest becomes a RegularMember (is_guest=True) right away, so it shows up
    under "Bekannte Gäste" immediately instead of only when the evening starts. An exact full-name
    match reuses the existing entry instead of minting a duplicate.
    """
    rm = _known_guest_by_name(db, club_id, name)
    if rm:
        return rm
    rm = RegularMember(club_id=club_id, name=name.strip(), is_guest=True, is_active=True)
    db.add(rm)
    db.flush()
    return rm


def _guest_member_in_use(db: Session, member_id: int) -> bool:
    """Whether anything references the roster entry — played evenings, treasury data, RSVPs,
    pins, a linked account or another planned evening."""
    return any((
        db.query(EveningPlayer.id).filter(EveningPlayer.regular_member_id == member_id).first(),
        db.query(ScheduledEveningGuest.id).filter(ScheduledEveningGuest.regular_member_id == member_id).first(),
        db.query(MemberPayment.id).filter(MemberPayment.regular_member_id == member_id).first(),
        db.query(PaymentRequest.id).filter(PaymentRequest.regular_member_id == member_id).first(),
        db.query(PenaltyLog.id).filter(PenaltyLog.regular_member_id == member_id).first(),
        db.query(MemberRsvp.id).filter(MemberRsvp.regular_member_id == member_id).first(),
        db.query(TripRsvp.id).filter(TripRsvp.regular_member_id == member_id).first(),
        db.query(ClubPin.id).filter(ClubPin.holder_regular_member_id == member_id).first(),
        db.query(User.id).filter(User.regular_member_id == member_id).first(),
        db.query(InviteToken.id).filter(InviteToken.regular_member_id == member_id).first(),
        db.query(BowlingScore.id).filter(BowlingScore.regular_member_id == member_id).first(),
    ))


class GuestCreate(TrimmedModel):
    name: str = Field(min_length=1)
    regular_member_id: Optional[int] = None


@router.post("/{sid}/guests")
def add_guest(
    sid: int,
    data: GuestCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    if data.regular_member_id is not None:
        member = db.query(RegularMember).filter(
            RegularMember.id == data.regular_member_id,
            RegularMember.club_id == user.club_id,
        ).first()
        if not member:
            raise HTTPException(404, "Roster-Eintrag nicht gefunden")
    else:
        # No explicit link: reuse a same-named known guest, or create the guest roster entry
        # right away (instead of at evening start) so it shows up under "Bekannte Gäste".
        member = ensure_guest_member(db, user.club_id, data.name)
    if db.query(ScheduledEveningGuest).filter(
        ScheduledEveningGuest.scheduled_evening_id == se.id,
        ScheduledEveningGuest.regular_member_id == member.id,
    ).first():
        raise HTTPException(400, "Dieser Gast ist bereits für den Termin eingetragen")
    # The guest list shows the linked member's display name (Kegelname first), exactly like
    # picking the guest from the "Bekannte Gäste" chips does.
    guest = ScheduledEveningGuest(
        scheduled_evening_id=se.id,
        name=member.nickname or member.name,
        regular_member_id=member.id,
    )
    db.add(guest)
    db.commit()
    db.refresh(guest)
    return _serialize_guest(guest)


@router.delete("/{sid}/guests/{gid}", status_code=204)
def remove_guest(
    sid: int,
    gid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    guest = db.query(ScheduledEveningGuest).filter(
        ScheduledEveningGuest.id == gid,
        ScheduledEveningGuest.scheduled_evening_id == se.id,
    ).first()
    if not guest:
        raise HTTPException(404, "Guest not found")
    member_id = guest.regular_member_id
    db.delete(guest)
    db.flush()
    # Eagerly created guest entries (see add_guest) that never played anywhere are removed with
    # the plan entry — otherwise "Bekannte Gäste" would collect names that were only ever typed.
    if member_id and not _guest_member_in_use(db, member_id):
        member = db.query(RegularMember).filter(
            RegularMember.id == member_id, RegularMember.club_id == user.club_id).first()
        if member and member.is_guest:
            db.delete(member)
    db.commit()


# ── Start evening from scheduled ──────────────────────────────────────────────

class StartEveningBody(TrimmedModel):
    member_ids: list[int] = []


@router.post("/{sid}/start")
def start_evening(
    sid: int,
    data: StartEveningBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    """Create an actual Evening from a ScheduledEvening, importing specified members and all planned guests."""
    se = _get_se(sid, user.club_id, db)

    # Ensure no other evening is currently open for this club
    other_open = db.query(Evening).filter(
        Evening.club_id == se.club_id,
        Evening.is_closed == False,
    ).first()
    if other_open:
        raise HTTPException(400, "Another evening is already active")

    # Block starting an evening in a closed season
    evening_year = se.scheduled_at.year
    season_snap = db.query(SeasonSnapshot).filter(
        SeasonSnapshot.club_id == se.club_id,
        SeasonSnapshot.year == evening_year,
    ).first()
    if season_snap:
        raise HTTPException(400, f"Season {evening_year} is closed")

    ev = Evening(
        club_id=se.club_id,
        date=se.scheduled_at,
        venue=se.venue,
        note=se.note,
        scheduled_evening_id=se.id,
        created_by=user.id,
    )
    db.add(ev)
    db.flush()

    added_member_ids: set[int] = set()

    for mid in data.member_ids:
        member = db.query(RegularMember).filter(
            RegularMember.id == mid,
            RegularMember.club_id == se.club_id,
        ).first()
        if member:
            db.add(EveningPlayer(
                evening_id=ev.id,
                regular_member_id=member.id,
                name=member.nickname or member.name,
            ))
            added_member_ids.add(member.id)

    for guest in se.guests:
        # Skip if the guest is a known member already added
        if guest.regular_member_id and guest.regular_member_id in added_member_ids:
            continue
        rm_id = guest.regular_member_id
        if not rm_id:
            # Legacy guest rows (created before guests were roster entries from the start —
            # see add_guest / approve_guest_request): create the RegularMember now so
            # evening_player has a proper link.
            rm = RegularMember(
                club_id=se.club_id,
                name=guest.name,
                is_guest=True,
                is_active=True,
            )
            db.add(rm)
            db.flush()
            rm_id = rm.id
            # Link back to the ScheduledEveningGuest so future references work
            guest.regular_member_id = rm_id
        db.add(EveningPlayer(
            evening_id=ev.id,
            regular_member_id=rm_id,
            name=guest.name,
        ))
        added_member_ids.add(rm_id)

    # Carry forward pre-evening Königs-Tippspiel predictions onto the started evening.
    db.query(KingPrediction).filter(
        KingPrediction.scheduled_evening_id == se.id,
        KingPrediction.evening_id.is_(None),
    ).update({"evening_id": ev.id}, synchronize_session=False)

    db.commit()
    db.refresh(ev)

    # Auto-create absence penalties for members who explicitly cancelled (RSVP absent)
    absent_rsvps = db.query(MemberRsvp).filter(
        MemberRsvp.scheduled_evening_id == se.id,
        MemberRsvp.status == RsvpStatus.absent,
    ).all()
    if absent_rsvps:
        abs_res = _do_calculate_absence_penalties(ev, background_tasks, db, user.id, commit=False)
        if abs_res["absent_count"] > 0:
            record_audit(
                db,
                club_id=ev.club_id,
                user=user,
                category="penalty",
                action="penalty.absence",
                entity_type="evening",
                entity_id=ev.id,
                summary=f"Abwesenheitsstrafen berechnet ({abs_res['absent_count']} Abwesende, Ø {eur(abs_res['avg'])})",
                after=abs_res,
            )
        db.commit()

    # Notify members who RSVP'd attending
    attending_rsvps = db.query(MemberRsvp).filter(
        MemberRsvp.scheduled_evening_id == se.id,
        MemberRsvp.status == RsvpStatus.attending,
    ).all()
    ev_date_str = ev.date.strftime('%d.%m.%Y')
    for rsvp in attending_rsvps:
        background_tasks.add_task(
            push_to_regular_member, db, rsvp.regular_member_id, "🎳 Kegelabend gestartet",
            f"Abend vom {ev_date_str} hat begonnen.", "/", "evenings")

    logger.info("Evening started from schedule: evening=%d schedule=%d club=%d user=%d players=%d",
                ev.id, sid, user.club_id, user.id, len(added_member_ids))
    return {"id": ev.id, "date": ev.date.isoformat(), "venue": ev.venue}


# ── RSVP ──────────────────────────────────────────────────────────────────────

class RsvpSet(TrimmedModel):
    status: str  # "attending" | "absent"


@router.post("/{sid}/rsvp")
def set_rsvp(
    sid: int,
    data: RsvpSet,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if data.status not in (RsvpStatus.attending, RsvpStatus.absent):
        raise HTTPException(400, "Invalid status — use 'attending' or 'absent'")

    _get_se(sid, user.club_id, db)  # verify exists + membership
    if not user.regular_member_id:
        raise HTTPException(400, "No roster entry linked to your account")

    rsvp = db.query(MemberRsvp).filter(
        MemberRsvp.scheduled_evening_id == sid,
        MemberRsvp.regular_member_id == user.regular_member_id,
    ).first()
    if rsvp:
        rsvp.status = data.status
    else:
        rsvp = MemberRsvp(
            scheduled_evening_id=sid,
            regular_member_id=user.regular_member_id,
            status=data.status,
        )
        db.add(rsvp)
    db.commit()
    logger.info("RSVP set: schedule=%d member=%d status=%s", sid, user.regular_member_id, data.status)
    return {"status": data.status}


@router.post("/{sid}/rsvp/member/{mid}")
def set_rsvp_for_member(
    sid: int,
    mid: int,
    data: RsvpSet,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if data.status not in (RsvpStatus.attending, RsvpStatus.absent):
        raise HTTPException(400, "Invalid status")

    _get_se(sid, user.club_id, db)  # verify exists + admin access
    member = db.query(RegularMember).filter(
        RegularMember.id == mid, RegularMember.club_id == user.club_id
    ).first()
    if not member:
        raise HTTPException(404, "Member not found")

    rsvp = db.query(MemberRsvp).filter(
        MemberRsvp.scheduled_evening_id == sid,
        MemberRsvp.regular_member_id == mid,
    ).first()
    if rsvp:
        rsvp.status = data.status
    else:
        rsvp = MemberRsvp(scheduled_evening_id=sid, regular_member_id=mid, status=data.status)
        db.add(rsvp)
    db.commit()
    return {"status": data.status}


@router.delete("/{sid}/rsvp", status_code=204)
def remove_rsvp(
    sid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if not user.regular_member_id:
        raise HTTPException(400, "No roster entry linked to your account")
    rsvp = db.query(MemberRsvp).filter(
        MemberRsvp.scheduled_evening_id == sid,
        MemberRsvp.regular_member_id == user.regular_member_id,
    ).first()
    if rsvp:
        db.delete(rsvp)
        db.commit()


@router.get("/{sid}/rsvps")
def list_rsvps(
    sid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    all_members = db.query(RegularMember).filter(
        RegularMember.club_id == user.club_id,
        RegularMember.is_active == True,
        RegularMember.is_guest == False,
        RegularMember.deactivated_at.is_(None),
    ).all()
    rsvp_map = {r.regular_member_id: r.status for r in se.rsvps}
    return [
        {
            "regular_member_id": m.id,
            "name": m.name,
            "nickname": m.nickname,
            "status": rsvp_map.get(m.id),
        }
        for m in all_members
    ]


@router.post("/{sid}/remind")
def send_reminder(
    sid: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    responded_ids = {r.regular_member_id for r in se.rsvps}
    non_responders = db.query(RegularMember).filter(
        RegularMember.club_id == user.club_id,
        RegularMember.is_active == True,
        RegularMember.is_guest == False,
        RegularMember.deactivated_at.is_(None),
        ~RegularMember.id.in_(responded_ids),
    ).all()
    se_date_str = se.scheduled_at.astimezone(UTC).strftime('%d.%m.%Y')
    venue_str = f" ({se.venue})" if se.venue else ""
    for member in non_responders:
        background_tasks.add_task(
            push_to_regular_member, db, member.id,
            "🎳 Bist du dabei?",
            f"Kegelabend am {se_date_str}{venue_str} — bitte melde dich an oder ab.",
            f"/#schedule?event={se.id}", "schedule",
        )
    return {"reminded_count": len(non_responders)}


# ── iCal export ───────────────────────────────────────────────────────────────

# UTC "form #2" date-time (RFC 5545 §3.3.5). The trailing Z matters: without it the value is a
# *floating* time that calendar apps read as their own local time, shifting every evening by the
# viewer's UTC offset (1–2 h in Germany).
_ICAL_UTC = '%Y%m%dT%H%M%SZ'


def _ical_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _ical_fold(line: str) -> str:
    """Fold long lines per RFC 5545 (max 75 octets, continuation with CRLF + space).

    Folds between characters, never inside a multi-byte one: slicing the encoded bytes at a fixed
    offset can cut an umlaut or emoji in half, which is invalid UTF-8 (and raised on decode).
    """
    if len(line.encode("utf-8")) <= 75:
        return line + "\r\n"
    chunks: list[str] = []
    current = ""
    limit = 75  # the first line has no leading space; continuation lines lose one octet to it
    for ch in line:
        if len((current + ch).encode("utf-8")) > limit:
            chunks.append(current)
            current, limit = ch, 74
        else:
            current += ch
    chunks.append(current)
    return "\r\n ".join(chunks) + "\r\n"


@router.get("/ical-token")
def get_ical_token(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """The caller's personal calendar-feed token, created on first use."""
    if not user.ical_token:
        user.ical_token = secrets.token_urlsafe(24)
        db.commit()
    return {"ical_token": user.ical_token}


@router.post("/ical-token/regenerate")
def regenerate_my_ical_token(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Rotate only the caller's feed token (invalidates just their old link)."""
    user.ical_token = secrets.token_urlsafe(24)
    db.commit()
    return {"ical_token": user.ical_token}


def _rsvp_by_evening(db: Session, member_id: int | None) -> dict[int, str]:
    if not member_id:
        return {}
    rows = db.query(MemberRsvp).filter(MemberRsvp.regular_member_id == member_id).all()
    return {r.scheduled_evening_id: r.status for r in rows}


def _app_base_url(club: Club, request: Request) -> str:
    """Where the app lives, for deep links inside calendar entries.

    Prefers the club's own domain / APP_BASE_URL (the same source the emails use); otherwise the
    host the calendar client reached us on, forced to https unless it is a local dev host.
    """
    configured = email_theme(club).get("base_url")
    if configured:
        return configured.rstrip("/")
    host = request.url.netloc
    local = host.startswith(("localhost", "127.", "0.0.0.0"))
    return f"{'http' if local else 'https'}://{host}"


def _display_names(members) -> list[str]:
    return sorted((m.nickname or m.name for m in members), key=str.casefold)


def _attendee_lines(se: ScheduledEvening, roster: list[RegularMember], locale: str | None) -> list[str]:
    """Who is coming, same opt-out model as the in-app RSVP sheet: every active roster member
    attends unless they declined; planned guests come on top (a guest entry that points at a
    roster member is not listed twice)."""
    absent_ids = {r.regular_member_id for r in se.rsvps if r.status == RsvpStatus.absent}
    roster_ids = {m.id for m in roster}
    attending = _display_names(m for m in roster if m.id not in absent_ids)
    absent = _display_names(m for m in roster if m.id in absent_ids)
    guests = sorted((g.name for g in se.guests if g.regular_member_id not in roster_ids), key=str.casefold)
    out = []
    for key, names in (("ical.attendees", attending), ("ical.absentees", absent), ("ical.guests", guests)):
        if names:
            out.append(tr(locale, key, n=len(names), names=", ".join(names)))
    return out


def _utc_day(dt: datetime):
    return (dt.astimezone(UTC) if dt.tzinfo else dt).date()


def _rsvp_mark(rsvp: str | None) -> tuple[str, str]:
    """Translation key and iCal STATUS for a member's own answer."""
    if rsvp == RsvpStatus.attending:
        return "ical.rsvp.attending", "CONFIRMED"
    if rsvp == RsvpStatus.absent:
        # Declined: cancel the event in this member's calendar so it disappears from it.
        return "ical.rsvp.absent", "CANCELLED"
    return "ical.rsvp.none", "TENTATIVE"


def _trip_events(db: Session, club: Club, member_id: int | None, locale: str | None, app_url: str | None,
                 dtstamp: str) -> list[str]:
    """Kegelfahrten as all-day events (multi-day when the trip has an end date).

    iCal all-day ``DTEND`` is exclusive, so it is the day *after* the last day of the trip.
    Deleted trips stay in the feed as CANCELLED so entries already synced to a calendar vanish.
    With ``member_id`` each trip carries that member's answer, like the evenings do.
    """
    out: list[str] = []
    answers = {r.trip_id: r.status for r in db.query(TripRsvp).filter(
        TripRsvp.regular_member_id == member_id)} if member_id else {}
    today = wall_now().date()
    trips = db.query(ClubTrip).filter(ClubTrip.club_id == club.id).order_by(ClubTrip.date).all()
    for trip in trips:
        first = _utc_day(trip.date)
        last = trip.last_day
        url = f"{app_url}/committee?tab=trips&item={trip.id}" if app_url else None
        summary = f"🚌 {tr(locale, 'ical.trip')} · {trip.destination}"
        details: list[str] = []
        answer = answers.get(trip.id)
        mark = None
        # A past trip nobody can answer any more is not "tentative"
        if member_id and not trip.is_deleted and (answer or last >= today):
            status_key, mark = _rsvp_mark(answer)
            details.append(tr(locale, "ical.rsvp.label", status=tr(locale, status_key)))
        if trip.note:
            details.append(trip.note)
        if url and not trip.is_deleted:
            details.append(tr(locale, "ical.open", url=url))
        out.append("BEGIN:VEVENT\r\n")
        out.append(f"UID:kegelkasse-trip-{trip.id}@kegelkasse\r\n")
        out.append(f"DTSTAMP:{dtstamp}\r\n")
        out.append(f"DTSTART;VALUE=DATE:{first.strftime('%Y%m%d')}\r\n")
        out.append(f"DTEND;VALUE=DATE:{(last + timedelta(days=1)).strftime('%Y%m%d')}\r\n")
        out.append(_ical_fold(f"SUMMARY:{_ical_escape(summary)}"))
        if trip.is_deleted:
            out.append("STATUS:CANCELLED\r\n")
        else:
            if mark:
                out.append(f"STATUS:{mark}\r\n")
            if url:
                out.append(_ical_fold(f"URL:{url}"))
        if details:
            description = "\n\n".join(details)
            out.append(_ical_fold(f"DESCRIPTION:{_ical_escape(description)}"))
        out.append("END:VEVENT\r\n")
    return out


def _series_events(db: Session, club: Club, locale: str | None, dtstamp: str) -> list[str]:
    """What comes after the evenings already created: one endless (or limited) recurring event per series.

    It starts where the created evenings stop and moves along with them, so no day shows up twice.
    """
    out: list[str] = []
    for series in db.query(EveningSeries).filter(
        EveningSeries.club_id == club.id, EveningSeries.is_ended == False,  # noqa: E712 — SQLAlchemy filter
    ).order_by(EveningSeries.id):
        first = next_after_window(series)
        if first is None:
            continue
        tz = f"TZID={club_tz().key}"
        time = series.start_at.strftime('%H%M%S')
        rule = ical_rrule(series)
        if series.until:
            rule += f";UNTIL={wall_to_utc(datetime.combine(series.until, time_type(23, 59))).strftime(_ICAL_UTC)}"
        # A date planned by hand further ahead already has its own entry.
        planned = sorted({_utc_day(at) for (at,) in db.query(ScheduledEvening.scheduled_at).filter(
            ScheduledEvening.club_id == club.id,
            ScheduledEvening.is_deleted == False,  # noqa: E712 — SQLAlchemy filter
            ScheduledEvening.scheduled_at >= datetime.combine(first, time_type(0, 0), tzinfo=UTC),
        )})
        summary = " · ".join(filter(None, [tr(locale, "ical.event"), series.venue]))
        out += [
            "BEGIN:VEVENT\r\n",
            f"UID:kegelkasse-series-{series.id}@kegelkasse\r\n",
            f"DTSTAMP:{dtstamp}\r\n",
            f"DTSTART;{tz}:{first.strftime('%Y%m%d')}T{time}\r\n",
            "DURATION:PT3H\r\n",
            f"RRULE:{rule}\r\n",
            *(f"EXDATE;{tz}:{day.strftime('%Y%m%d')}T{time}\r\n" for day in planned),
            "STATUS:TENTATIVE\r\n",
            _ical_fold(f"SUMMARY:{_ical_escape(summary)}"),
        ]
        if series.venue:
            out.append(_ical_fold(f"LOCATION:{_ical_escape(series.venue)}"))
        out.append(_ical_fold(f"DESCRIPTION:{_ical_escape(tr(locale, 'ical.series.preview'))}"))
        out.append("END:VEVENT\r\n")
    if out:
        out = [f"{line}\r\n" for line in club_vtimezone()] + out
    return out


@router.get("/ical/{token}.ics", include_in_schema=False)
def export_ical(token: str, request: Request, db: Session = Depends(get_db)):
    """Public iCal feed, authenticated by a secret token in the URL.

    A personal token (``user.ical_token``) additionally marks each event with that member's RSVP.
    The legacy club-wide token (``club_settings.extra``) still works but cannot know who is
    subscribing, so it serves the plain, unpersonalized feed.
    """
    import json

    subscriber = db.query(User).filter(User.ical_token == token, User.is_active.is_(True)).first()
    club_id = None
    if subscriber and subscriber.club_id:
        club_id = subscriber.club_id
    else:
        subscriber = None
        for s in db.query(ClubSettings).all():
            extra = s.extra or {}
            if isinstance(extra, str):
                extra = json.loads(extra)
            if extra.get("ical_token") == token:
                club_id = s.club_id
                break

    if club_id is None:
        raise HTTPException(404, "Invalid token")

    club = db.query(Club).filter(Club.id == club_id).first()
    if not club:
        raise HTTPException(404, "Club not found")

    locale = subscriber.preferred_locale if subscriber else None
    personal = subscriber is not None and subscriber.regular_member_id is not None
    rsvps = _rsvp_by_evening(db, subscriber.regular_member_id) if personal else {}

    evenings = db.query(ScheduledEvening).filter(
        ScheduledEvening.club_id == club.id,
    ).order_by(ScheduledEvening.scheduled_at).all()

    # Names and the app link go only into personal feeds: the legacy club-wide token is a shared
    # secret that has been passed around, so it stays at event basics.
    roster = db.query(RegularMember).filter(
        RegularMember.club_id == club.id,
        RegularMember.is_active.is_(True),
        RegularMember.is_guest.is_(False),
        RegularMember.deactivated_at.is_(None),
    ).all() if subscriber else []
    celeb_map = celebrations_for_schedule_list(db, club.id, evenings) if subscriber else {}
    app_url = _app_base_url(club, request) if subscriber else None

    now_wall = wall_now()
    lines: list[str] = [
        "BEGIN:VCALENDAR\r\n",
        "VERSION:2.0\r\n",
        "PRODID:-//Kegelkasse//Kegeltermine//DE\r\n",
        "CALSCALE:GREGORIAN\r\n",
        "METHOD:PUBLISH\r\n",
        _ical_fold(f"X-WR-CALNAME:{_ical_escape(tr(locale, 'ical.calname', club=club.name))}"),
        # Hint for clients that honour it; RSVP changes should show up within the hour.
        "REFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n",
        "X-PUBLISHED-TTL:PT1H\r\n",
    ]

    # RFC 5545: DTSTAMP is required on every VEVENT; it's the time the feed was generated.
    dtstamp = datetime.now(UTC).strftime(_ICAL_UTC)

    for se in evenings:
        # The stored value is the club's wall-clock time, not a UTC instant (see core/clubtime.py).
        sa_utc = wall_to_utc(se.scheduled_at)
        start_str = sa_utc.strftime(_ICAL_UTC)
        # timedelta rather than (hour + 3) % 24, which put the end *before* the start (same date,
        # earlier hour) for any evening starting late enough to cross midnight.
        end_str = (sa_utc + timedelta(hours=3)).strftime(_ICAL_UTC)

        summary_parts = [tr(locale, "ical.event")]
        if se.venue:
            summary_parts.append(se.venue)
        summary = " · ".join(summary_parts)

        rsvp = rsvps.get(se.id) if personal else None
        if personal:
            status_key, mark = _rsvp_mark(rsvp)

        lines.append("BEGIN:VEVENT\r\n")
        lines.append(f"UID:kegelkasse-{se.id}@kegelkasse\r\n")
        lines.append(f"DTSTAMP:{dtstamp}\r\n")
        lines.append(f"DTSTART:{start_str}\r\n")
        lines.append(f"DTEND:{end_str}\r\n")
        lines.append(_ical_fold(f"SUMMARY:{_ical_escape(summary)}"))
        details: list[str] = []
        event_url = f"{app_url}/schedule?evening={se.id}" if app_url else None
        if se.is_deleted:
            lines.append("STATUS:CANCELLED\r\n")
        elif personal:
            lines.append(f"STATUS:{mark}\r\n")
            details.append(tr(locale, "ical.rsvp.label", status=tr(locale, status_key)))
        if se.note:
            details.append(se.note)
        if subscriber and not se.is_deleted:
            people = _attendee_lines(se, roster, locale)
            if people:
                details.append("\n".join(people))
            celebs = celeb_map.get(se.id, [])
            if celebs:
                celeb_items = []
                for c in celebs:
                    day_str = f"{c['day']:02d}.{c['month']:02d}."
                    if c["kind"] == "anniversary" and c.get("years"):
                        celeb_items.append(tr(locale, "ical.celebration.anniversary",
                                              name=c["member_name"], years=c["years"], date=day_str))
                    else:
                        celeb_items.append(tr(locale, "ical.celebration.birthday",
                                              name=c["member_name"], date=day_str))
                details.append(tr(locale, "ical.celebrations", items=", ".join(celeb_items)))
        if event_url and not se.is_deleted:
            details.append(tr(locale, "ical.open", url=event_url))
            lines.append(_ical_fold(f"URL:{event_url}"))
            # Opens the app's own Zu-/Absage sheet (needs the member's normal login; the sheet
            # asks for an explicit tap, so a link previewer can never change an answer).
            if personal and se.scheduled_at.replace(tzinfo=UTC) >= now_wall:
                details.append(tr(locale, "ical.rsvp.link", url=f"{app_url}/schedule?rsvp={se.id}"))
        description = "\n\n".join(details)
        if se.venue:
            lines.append(_ical_fold(f"LOCATION:{_ical_escape(se.venue)}"))
        if description:
            lines.append(_ical_fold(f"DESCRIPTION:{_ical_escape(description)}"))
        lines.append("END:VEVENT\r\n")

    lines.extend(_series_events(db, club, locale, dtstamp))
    if subscriber:
        lines.extend(_trip_events(db, club, subscriber.regular_member_id, locale, app_url, dtstamp))

    lines.append("END:VCALENDAR\r\n")

    content = "".join(lines)
    return Response(
        content=content,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kegeltermine.ics"'},
    )


# ── King Predictions (pre-evening Königs-Tippspiel) ─────────────────────────

class ScheduleKingPredictionSet(TrimmedModel):
    predicted_member_id: int


def _linked_evening_for_schedule(db: Session, scheduled_evening_id: int) -> Optional[Evening]:
    return (
        db.query(Evening)
        .filter(Evening.scheduled_evening_id == scheduled_evening_id)
        .order_by(Evening.is_closed.asc(), Evening.id.desc())
        .first()
    )


@router.get("/{sid}/king-prediction")
def get_schedule_king_predictions(
    sid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    linked = _linked_evening_for_schedule(db, se.id)
    return build_prediction_context(
        db,
        club_id=user.club_id,
        my_member_id=user.regular_member_id,
        evening=linked,
        scheduled_evening=None if linked else se,
    )


@router.put("/{sid}/king-prediction")
def set_schedule_king_prediction(
    sid: int,
    data: ScheduleKingPredictionSet,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    linked = _linked_evening_for_schedule(db, se.id)
    res = upsert_king_prediction(
        db,
        club_id=user.club_id,
        predictor_member_id=user.regular_member_id,
        predicted_member_id=data.predicted_member_id,
        user_id=user.id,
        evening=linked,
        scheduled_evening=None if linked else se,
    )
    if linked:
        background_tasks.add_task(event_bus.publish, linked.id)
    return res


@router.delete("/{sid}/king-prediction")
def delete_schedule_king_prediction(
    sid: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    se = _get_se(sid, user.club_id, db)
    linked = _linked_evening_for_schedule(db, se.id)
    res = remove_king_prediction(
        db,
        club_id=user.club_id,
        predictor_member_id=user.regular_member_id,
        evening=linked,
        scheduled_evening=None if linked else se,
    )
    if linked:
        background_tasks.add_task(event_bus.publish, linked.id)
    return res
