"""Guest requests — interested non-members ask to join a scheduled evening as a guest.

Requests come in through the public API (``api/v1/public.py``, used by the club website).
Every club member sees the overview and may approve or reject; approval adds the requester as a
planned guest of the evening. The requester is informed by email about the decision.
"""
import logging
from datetime import date, datetime, timedelta, UTC
from typing import Optional

from babel.dates import format_datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from api.deps import require_club_member
from api.v1.schedule import _known_guest_by_name, ensure_guest_member
from core.database import get_db
from core.email import (build_email_bodies, contact_email, email_theme, get_club_email_config, real_email,
                        send_club_email)
from core.i18n import t
from core.push import push_to_club
from models.club import Club
from models.evening import RegularMember
from models.schedule import GuestRequest, GuestRequestStatus, ScheduledEvening, ScheduledEveningGuest
from models.user import User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/guest-requests", tags=["guest-requests"])

# Requesters have no account and no locale — their mails are German, like the club website.
GUEST_LOCALE = "de"
# Deep link for members (legacy hash form, translated by the frontend router like every push URL).
OVERVIEW_URL = "/#schedule?requests=1"


def _wall(dt: datetime) -> datetime:
    """Scheduled times are stored as club wall-clock time (core/clubtime.py) — format them as-is."""
    return dt.replace(tzinfo=None)


def _date_short(se: ScheduledEvening) -> str:
    return _wall(se.scheduled_at).strftime("%d.%m.%Y")


def _when_long(se: ScheduledEvening) -> str:
    return format_datetime(_wall(se.scheduled_at), "EEEE, d. MMMM y 'um' HH:mm 'Uhr'", locale=GUEST_LOCALE)


def serialize_request(r: GuestRequest) -> dict:
    se = r.scheduled_evening
    return {
        "id": r.id,
        "name": r.name,
        "email": r.email,
        "message": r.message,
        "status": r.status,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "decided_at": r.decided_at.isoformat() if r.decided_at else None,
        "scheduled_evening_id": r.scheduled_evening_id,
        # Same wall-clock format as the schedule endpoints (YYYY-MM-DDTHH:MM).
        "scheduled_at": _wall(se.scheduled_at).strftime("%Y-%m-%dT%H:%M") if se else None,
        "venue": se.venue if se else None,
        "evening_cancelled": bool(se and se.is_deleted),
    }


def notify_members_of_request(db: Session, request_id: int) -> None:
    """Tell every member about a new request (category ``guest_requests``, email by default).

    Takes an id, not the object: it runs as a background task after the request's session closed.
    """
    req = db.query(GuestRequest).filter(GuestRequest.id == request_id).first()
    if not req:
        return
    se = req.scheduled_evening
    push_to_club(
        db, req.club_id,
        t(GUEST_LOCALE, "guest_request.notify.title"),
        t(GUEST_LOCALE, "guest_request.notify.body", name=req.name, date=_date_short(se)),
        OVERVIEW_URL,
        category="guest_requests",
    )


def _venue_line(se: ScheduledEvening) -> str:
    return t(GUEST_LOCALE, "guest_request.venue", venue=se.venue) if se.venue else ""


def _send_mail(club: Club | None, to: str, subject: str, body: str) -> bool:
    """Mail a person without an account in the club's look. Returns False when nothing was sent."""
    cfg = get_club_email_config(club)
    if not cfg or not real_email(to):
        return False
    try:
        # Link to the homepage (not a deep link): the recipient has no account in the app.
        theme = email_theme(club)
        text, html = build_email_bodies(subject, body, theme.get("home_url") or "/", theme=theme,
                                        locale=GUEST_LOCALE)
        send_club_email(cfg, to, subject, text, html)
        return True
    except Exception as exc:  # noqa: BLE001 — a failed mail never undoes the decision / aborts the job
        logger.warning("Guest mail to %s failed: %s", to, exc, exc_info=True)
        return False


def _mail_requester(db: Session, req: GuestRequest) -> bool:
    """Inform the requester about the decision. Returns False when no mail could be sent."""
    club = db.query(Club).filter(Club.id == req.club_id).first()
    se = req.scheduled_evening
    kind = "approved" if req.status == GuestRequestStatus.approved else "rejected"
    subject = t(GUEST_LOCALE, f"guest_request.{kind}.subject", date=_date_short(se))
    body = t(GUEST_LOCALE, f"guest_request.{kind}.body", name=req.name, when=_when_long(se),
             venue=_venue_line(se), club=club.name if club else "")
    return _send_mail(club, req.email, subject, body)


def send_guest_reminders(db: Session, club: Club, settings: dict, today: date) -> int:
    """Remind planned guests by mail ``days_before`` days ahead of their evening.

    Every guest on the evening's list with a real contact address gets one — accepted requests
    (the form address is kept on their roster entry) and guests an admin added by hand alike.
    ``reminded_at`` makes it idempotent, so the manual "send reminders now" button and a
    restarted job never mail anyone twice.
    """
    cfg = settings.get("guest_reminder", {})
    if not cfg.get("enabled") or not get_club_email_config(club):
        return 0
    target = today + timedelta(days=int(cfg.get("days_before", 1)))
    start = datetime.combine(target, datetime.min.time()).replace(tzinfo=UTC)
    # scheduled_at is club wall-clock time labelled as UTC (see _wall), so compare it as such.
    rows = (
        db.query(ScheduledEveningGuest, RegularMember, User)
        .join(ScheduledEvening, ScheduledEveningGuest.scheduled_evening_id == ScheduledEvening.id)
        .join(RegularMember, ScheduledEveningGuest.regular_member_id == RegularMember.id)
        .outerjoin(User, User.regular_member_id == RegularMember.id)
        .filter(
            ScheduledEvening.club_id == club.id,
            ScheduledEvening.is_deleted == False,  # noqa: E712
            ScheduledEvening.scheduled_at >= start,
            ScheduledEvening.scheduled_at < start + timedelta(days=1),
            ScheduledEveningGuest.reminded_at.is_(None),
            RegularMember.is_active == True,  # noqa: E712
        )
        .all()
    )
    sent = 0
    for guest, member, account in rows:
        to = contact_email(member, account)
        if not to:
            continue
        se = guest.scheduled_evening
        subject = t(GUEST_LOCALE, "guest_request.reminder.subject", date=_date_short(se))
        body = t(GUEST_LOCALE, "guest_request.reminder.body", name=guest.name, when=_when_long(se),
                 venue=_venue_line(se), club=club.name)
        if _send_mail(club, to, subject, body):
            guest.reminded_at = datetime.now(UTC)
            db.commit()
            sent += 1
    return sent


def _get_request(rid: int, user: User, db: Session) -> GuestRequest:
    req = db.query(GuestRequest).filter(GuestRequest.id == rid, GuestRequest.club_id == user.club_id).first()
    if not req:
        raise HTTPException(404, "Guest request not found")
    if req.status != GuestRequestStatus.pending:
        raise HTTPException(400, "Guest request already decided")
    return req


def _decide(req: GuestRequest, status: GuestRequestStatus, user: User, db: Session) -> dict:
    req.status = status.value
    req.decided_at = datetime.now(UTC)
    req.decided_by = user.id
    db.commit()
    db.refresh(req)
    logger.info("Guest request %s %s by user_id=%s", req.id, status.value, user.id)
    return {**serialize_request(req), "guest_notified": _mail_requester(db, req)}


@router.get("/")
def list_guest_requests(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """All requests of the club: pending first (oldest first), then decided (newest first)."""
    items = db.query(GuestRequest).filter(GuestRequest.club_id == user.club_id).all()
    pending = sorted((r for r in items if r.status == GuestRequestStatus.pending),
                     key=lambda r: r.created_at or datetime.min.replace(tzinfo=UTC))
    decided = sorted((r for r in items if r.status != GuestRequestStatus.pending),
                     key=lambda r: r.decided_at or r.created_at, reverse=True)
    return [serialize_request(r) for r in pending + decided]


@router.post("/{rid}/approve")
def approve_guest_request(rid: int, db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Approve: add the requester as a planned guest of the evening and mail them."""
    req = _get_request(rid, user, db)
    if req.scheduled_evening.is_deleted:
        raise HTTPException(400, "Scheduled evening was cancelled")
    # The guest becomes a roster entry right away — linked to a same-named known guest when one
    # exists, a new "Bekannter Gast" otherwise — instead of only at evening start.
    is_new = _known_guest_by_name(db, req.club_id, req.name) is None
    member = ensure_guest_member(db, req.club_id, req.name)
    if is_new and " " in member.name:
        # Default Kegelname of a new guest: the first name (the form sends "Vorname Nachname").
        member.nickname = member.name.split()[0]
    # The address entered in the form becomes the guest's contact address (never overwriting one
    # an admin already set), so the reminder reaches them like any other planned guest.
    if not member.email and not db.query(User.id).filter(User.regular_member_id == member.id).first():
        member.email = req.email
    guest = ScheduledEveningGuest(
        scheduled_evening_id=req.scheduled_evening_id,
        # Guest list display name, same as picking the guest from the "Bekannte Gäste" chips.
        name=member.nickname or member.name,
        regular_member_id=member.id,
    )
    db.add(guest)
    db.flush()
    req.guest_id = guest.id
    return _decide(req, GuestRequestStatus.approved, user, db)


@router.post("/{rid}/reject")
def reject_guest_request(rid: int, db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Reject the request and mail the requester."""
    return _decide(_get_request(rid, user, db), GuestRequestStatus.rejected, user, db)


def find_open_duplicate(db: Session, se_id: int, email: str) -> Optional[GuestRequest]:
    """A pending or approved request with the same email for the same evening, if any."""
    return db.query(GuestRequest).filter(
        GuestRequest.scheduled_evening_id == se_id,
        GuestRequest.email == email,
        GuestRequest.status.in_([GuestRequestStatus.pending.value, GuestRequestStatus.approved.value]),
    ).first()
