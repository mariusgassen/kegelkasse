"""Vergnügungsausschuss (Entertainment Committee) — trips and announcements."""
import logging
import uuid
from datetime import UTC, date as date_type, datetime, time as time_type
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from pydantic import AwareDatetime, Field
from core.schemas import TrimmedModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from api.deps import require_club_member, require_committee_or_admin
from api.v1.comments import _as_utc, activity_rollup
from api.v1.evenings import _do_calculate_absence_penalties, ensure_can_open_evening
from api.v1.schedule import RsvpSet, StartEveningBody, announce_scheduled_evening
from core.clubtime import wall_now
from core.database import get_db
from core.push import push_to_club
from models.committee import ClubAnnouncement, ClubTrip, ClubPoll, PollOption, PollVote, TripRsvp
from models.evening import Evening, EveningPlayer, RegularMember
from models.payment import ClubExpense, MemberPayment
from models.penalty import PenaltyLog
from models.schedule import RsvpStatus, ScheduledEvening
from models.season import WrappedDraft
from models.user import User, UserRole
from services.announcements import push_announcement, release
from services.audit_log import actor_display_name, eur, record_audit, snapshot_expense, snapshot_payment
from services.receipts import check_category, current_receipts, serialize_receipt, update_category
from services.season import booking_day, ensure_year_open, season_closed

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/committee", tags=["committee"])


def _can_manage(user: User, created_by: Optional[int], db: Session) -> bool:
    """Creator, committee member or admin may edit/delete a news item."""
    if created_by is not None and created_by == user.id:
        return True
    return user.has_role(UserRole.committee, UserRole.admin)


def _require_manage(user: User, created_by: Optional[int], db: Session) -> None:
    if not _can_manage(user, created_by, db):
        raise HTTPException(403, "Only the author, the committee or an admin may change this")


def _serialize_announcement(
    a: ClubAnnouncement,
    creator_name: Optional[str],
    can_edit: bool = False,
    activity: tuple[int, int, Optional[str]] = (0, 0, None),
) -> dict:
    return {
        "id": a.id,
        "title": a.title,
        "text": a.text,
        "media_url": a.media_url,
        "created_by_name": creator_name,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "updated_at": a.updated_at.isoformat() if a.updated_at else None,
        "publish_at": _as_utc(a.publish_at).isoformat() if a.publish_at else None,
        "can_edit": can_edit,
        "comment_count": activity[0],
        "reaction_count": activity[1],
        "last_activity_at": activity[2],
    }


def _utc_str(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    dt_utc = dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)
    return dt_utc.strftime('%Y-%m-%dT%H:%M')


def _rsvp_open(t: ClubTrip) -> bool:
    """Answers can be given until the last day of the trip is over (club time)."""
    return t.last_day >= wall_now().date()


def _is_active_regular(m: RegularMember) -> bool:
    return bool(m.is_active) and not m.is_guest and m.deactivated_at is None


def _trip_rsvps(db: Session, trips: list[ClubTrip], club_id: int) -> dict[int, list[tuple[RegularMember, Optional[str]]]]:
    """Per trip: each member and their answer (None = not answered yet, which is not coming along).

    Once a trip is over, whoever answered stays listed, even after leaving the club.
    """
    answers: dict[int, dict[int, str]] = {t.id: {} for t in trips}
    for r in db.query(TripRsvp).filter(TripRsvp.trip_id.in_(list(answers))):
        answers[r.trip_id][r.regular_member_id] = r.status
    members = db.query(RegularMember).filter(RegularMember.club_id == club_id).all()
    return {
        t.id: [
            (m, answers[t.id].get(m.id)) for m in members
            if _is_active_regular(m) or (m.id in answers[t.id] and not _rsvp_open(t))
        ]
        for t in trips
    }


def _serialize_trip(
    t: ClubTrip,
    creator_name: Optional[str],
    rsvps: list[tuple[RegularMember, Optional[str]]],
    my_member_id: Optional[int],
    evening: Optional[Evening] = None,
    expenses: tuple[int, float] = (0, 0.0),
    activity: tuple[int, int, Optional[str]] = (0, 0, None),
) -> dict:
    dt_utc = t.date.astimezone(UTC) if t.date.tzinfo else t.date.replace(tzinfo=UTC)
    return {
        "id": t.id,
        "date": dt_utc.strftime('%Y-%m-%dT%H:%M'),
        "end_date": _utc_str(t.end_date),
        "destination": t.destination,
        "note": t.note,
        "created_by_name": creator_name,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "updated_at": t.updated_at.isoformat() if t.updated_at else None,
        "expense_count": expenses[0],
        "expense_total": round(expenses[1], 2),
        "comment_count": activity[0],
        "reaction_count": activity[1],
        "last_activity_at": activity[2],
        "attending_count": sum(status == RsvpStatus.attending for _, status in rsvps),
        "absent_count": sum(status == RsvpStatus.absent for _, status in rsvps),
        "open_count": sum(status is None for _, status in rsvps),
        "my_rsvp": next((status for m, status in rsvps if m.id == my_member_id), None),
        "rsvp_open": _rsvp_open(t),
        "evening": {"id": evening.id, "is_closed": bool(evening.is_closed)} if evening else None,
    }


def _trip_evenings(db: Session, trip_ids: list[int]) -> dict[int, Evening]:
    """The evening started for each trip, if there is one."""
    return {e.trip_id: e for e in db.query(Evening).filter(Evening.trip_id.in_(trip_ids))}


def _trip_expense_rollup(db: Session, club_id: int) -> dict[int, tuple[int, float]]:
    """Count and sum of the club expenses booked against each trip."""
    rows = db.query(ClubExpense.trip_id, func.count(ClubExpense.id), func.sum(ClubExpense.amount)).filter(
        ClubExpense.club_id == club_id, ClubExpense.trip_id.isnot(None),
        ClubExpense.is_deleted == False,  # noqa: E712
    ).group_by(ClubExpense.trip_id).all()
    return {tid: (count, total or 0.0) for tid, count, total in rows}


def _creator_name(user_id: Optional[int], db: Session) -> Optional[str]:
    if not user_id:
        return None
    from models.user import User as UserModel
    u = db.query(UserModel).filter(UserModel.id == user_id).first()
    if not u:
        return None
    # Prefer Kegelname (nickname) of linked regular member
    if u.regular_member_id:
        rm = db.query(RegularMember).filter(RegularMember.id == u.regular_member_id).first()
        if rm:
            return rm.nickname or rm.name
    return u.name


# ── Announcements ─────────────────────────────────────────────────────────────

@router.get("/announcements")
def list_announcements(
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    items = db.query(ClubAnnouncement).filter(
        ClubAnnouncement.club_id == user.club_id,
        ClubAnnouncement.is_deleted == False,
        ClubAnnouncement.publish_at.is_(None),
    ).order_by(func.coalesce(ClubAnnouncement.updated_at, ClubAnnouncement.created_at).desc()).all()
    activity = activity_rollup("announcement", [a.id for a in items], db)
    return [
        _serialize_announcement(
            a, _creator_name(a.created_by, db), _can_manage(user, a.created_by, db),
            activity.get(a.id, (0, 0, None)),
        )
        for a in items
    ]


@router.get("/announcements/scheduled")
def list_scheduled_announcements(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """What the user has prepared and nobody else can see yet, the next one first."""
    items = db.query(ClubAnnouncement).filter(
        ClubAnnouncement.club_id == user.club_id,
        ClubAnnouncement.created_by == user.id,
        ClubAnnouncement.is_deleted.is_(False),
        ClubAnnouncement.publish_at.isnot(None),
    ).order_by(ClubAnnouncement.publish_at).all()
    return [_serialize_announcement(a, _creator_name(user.id, db), True) for a in items]


class AnnouncementCreate(TrimmedModel):
    title: str
    text: Optional[str] = None
    media_url: Optional[str] = None
    publish_at: Optional[AwareDatetime] = None  # in the past or empty: at once


class ScheduledAnnouncementUpdate(TrimmedModel):
    title: Optional[str] = Field(None, min_length=1)
    text: Optional[str] = None
    media_url: Optional[str] = None
    publish_at: Optional[AwareDatetime] = None  # null: publish now


@router.post("/announcements")
def create_announcement(
    data: AnnouncementCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    ann = ClubAnnouncement(
        club_id=user.club_id,
        title=data.title.strip(),
        text=data.text.strip() if data.text else None,
        media_url=data.media_url or None,
        created_by=user.id,
        publish_at=data.publish_at.astimezone(UTC) if data.publish_at and data.publish_at > datetime.now(UTC) else None,
    )
    db.add(ann)
    db.commit()
    db.refresh(ann)
    logger.info("Announcement created: id=%d club=%d user=%d title=%r", ann.id, user.club_id, user.id, ann.title)
    if ann.publish_at is None:
        background_tasks.add_task(push_announcement, db, ann)
    return _serialize_announcement(ann, _creator_name(user.id, db), True)


@router.patch("/announcements/{aid}")
def update_scheduled_announcement(
    aid: int,
    data: ScheduledAnnouncementUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    """Change what is still waiting to go out, or publish it now."""
    ann = db.query(ClubAnnouncement).filter(
        ClubAnnouncement.id == aid,
        ClubAnnouncement.club_id == user.club_id,
        ClubAnnouncement.created_by == user.id,
        ClubAnnouncement.is_deleted.is_(False),
        ClubAnnouncement.publish_at.isnot(None),
    ).first()
    if not ann:
        raise HTTPException(404, "Announcement not found")
    changes = data.model_dump(exclude_unset=True)
    if changes.get("title"):
        ann.title = changes["title"]
    if "text" in changes:
        ann.text = changes["text"] or None
        # The draft it came from stays the same text
        db.query(WrappedDraft).filter(WrappedDraft.announcement_id == aid).update({"text": ann.text or ""})
    if "media_url" in changes:
        ann.media_url = changes["media_url"] or None
    if "publish_at" in changes:
        ann.publish_at = (data.publish_at or datetime.now(UTC)).astimezone(UTC)
    db.commit()
    if release(db, aid):
        db.refresh(ann)
        background_tasks.add_task(push_announcement, db, ann)
    return _serialize_announcement(ann, _creator_name(user.id, db), True)


@router.delete("/announcements/{aid}", status_code=204)
def delete_announcement(
    aid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    ann = db.query(ClubAnnouncement).filter(
        ClubAnnouncement.id == aid,
        ClubAnnouncement.club_id == user.club_id,
        ClubAnnouncement.is_deleted == False,
    ).first()
    if not ann or (ann.publish_at is not None and ann.created_by != user.id):
        raise HTTPException(404, "Announcement not found")
    _require_manage(user, ann.created_by, db)
    ann.is_deleted = True
    db.commit()
    logger.info("Announcement deleted: id=%d club=%d user=%d", aid, user.club_id, user.id)


# ── Trips (Kegelfahrt) ────────────────────────────────────────────────────────

@router.get("/trips")
def list_trips(
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    items = db.query(ClubTrip).filter(
        ClubTrip.club_id == user.club_id,
        ClubTrip.is_deleted == False,
    ).order_by(ClubTrip.date).all()
    rollup = _trip_expense_rollup(db, user.club_id)
    activity = activity_rollup("trip", [t.id for t in items], db)
    rsvps = _trip_rsvps(db, items, user.club_id)
    evenings = _trip_evenings(db, [t.id for t in items])
    return [
        _serialize_trip(
            t, _creator_name(t.created_by, db), rsvps[t.id], user.regular_member_id, evenings.get(t.id),
            rollup.get(t.id, (0, 0.0)),
            activity.get(t.id, (0, 0, None)),
        )
        for t in items
    ]


def _expense_day(e: ClubExpense) -> Optional[str]:
    if e.date:
        return e.date.isoformat()
    return e.created_at.date().isoformat() if e.created_at else None


@router.get("/trips/{tid}/expenses")
def list_trip_expenses(tid: int, db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Club expenses booked against this trip, newest first, with who laid the money out."""
    trip = db.query(ClubTrip).filter(
        ClubTrip.id == tid, ClubTrip.club_id == user.club_id, ClubTrip.is_deleted == False,  # noqa: E712
    ).first()
    if not trip:
        raise HTTPException(404, "Trip not found")
    expenses = db.query(ClubExpense).filter(
        ClubExpense.club_id == user.club_id, ClubExpense.trip_id == tid,
        ClubExpense.is_deleted == False,  # noqa: E712
    ).all()
    expenses.sort(key=lambda e: (_expense_day(e) or "", e.id), reverse=True)
    groups = [e.transfer_group_id for e in expenses if e.transfer_group_id]
    payers: dict[str, str] = {}
    if groups:
        rows = db.query(MemberPayment.transfer_group_id, RegularMember.id, RegularMember.nickname, RegularMember.name).join(
            RegularMember, RegularMember.id == MemberPayment.regular_member_id,
        ).filter(
            MemberPayment.club_id == user.club_id, MemberPayment.transfer_group_id.in_(groups),
            MemberPayment.is_deleted == False,  # noqa: E712
        ).all()
        payers = {g: (mid, nick or name) for g, mid, nick, name in rows}
    receipts = current_receipts(db, user.club_id, [e.id for e in expenses])
    by_payer: dict[int, dict] = {}
    for e in expenses:
        mid, name = payers.get(e.transfer_group_id, (None, None)) if e.transfer_group_id else (None, None)
        if mid is not None:
            row = by_payer.setdefault(mid, {"member_id": mid, "name": name, "total": 0.0})
            row["total"] = round(row["total"] + e.amount, 2)
    return {
        "trip_id": tid,
        "total": round(sum(e.amount for e in expenses), 2),
        # Out-of-pocket outlays per person; expenses the club paid directly have no payer
        "by_payer": sorted(by_payer.values(), key=lambda r: (-r["total"], r["name"])),
        "expenses": [{
            "id": e.id, "category": e.category, "receipt": serialize_receipt(receipts.get(e.id), user),
            "description": e.description, "amount": e.amount,
            "date": _expense_day(e),
            "paid_by_member_id": payers[e.transfer_group_id][0] if e.transfer_group_id in payers else None,
            "paid_by_name": payers[e.transfer_group_id][1] if e.transfer_group_id in payers else None,
        } for e in expenses],
    }


class TripExpenseCreate(TrimmedModel):
    paid_by_member_id: int
    amount: float
    description: str
    date: Optional[str] = None  # ISO date YYYY-MM-DD
    category: Optional[str] = None  # one of EXPENSE_CATEGORIES


@router.post("/trips/{tid}/expenses", status_code=201)
def add_trip_expense(tid: int, data: TripExpenseCreate, db: Session = Depends(get_db),
                     user: User = Depends(require_committee_or_admin)):
    """Book what a member laid out for the trip: a deposit for them plus the linked club expense.

    The same pair the Kasse creates for "Als Vereinsausgabe verbuchen" — the member is credited,
    the club paid the bill — tagged with this trip.
    """
    trip = db.query(ClubTrip).filter(
        ClubTrip.id == tid, ClubTrip.club_id == user.club_id, ClubTrip.is_deleted == False,  # noqa: E712
    ).first()
    if not trip:
        raise HTTPException(404, "Trip not found")
    if not (0 < data.amount <= 100_000) or not data.description:
        raise HTTPException(400, "Betrag und Beschreibung erforderlich")
    member = db.query(RegularMember).filter(
        RegularMember.id == data.paid_by_member_id, RegularMember.club_id == user.club_id,
    ).first()
    if not member:
        raise HTTPException(400, "Unbekanntes Mitglied")
    booked = None
    if data.date:
        try:
            booked = date_type.fromisoformat(data.date[:10])
        except ValueError:
            raise HTTPException(400, "Ungültiges Datum")
    ensure_year_open(db, user.club_id, booked)
    group_id = str(uuid.uuid4())
    amount = round(data.amount, 2)
    mp = MemberPayment(
        club_id=user.club_id, regular_member_id=member.id, amount=amount, note=data.description,
        created_by=user.id, date=booked, transfer_group_id=group_id,
    )
    exp = ClubExpense(
        club_id=user.club_id, amount=amount, description=data.description, created_by=user.id,
        date=booked, transfer_group_id=group_id, trip_id=trip.id,
        category=check_category(data.category, amount),
    )
    db.add(mp)
    db.add(exp)
    db.flush()
    actor_name = actor_display_name(db, user)
    payer_name = member.nickname or member.name
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="expense.create",
        entity_type="club_expense",
        entity_id=exp.id,
        summary=f"Fahrt-Ausgabe {data.description} ({eur(amount)}, bezahlt von {payer_name})",
        after=snapshot_expense(exp),
        actor_name=actor_name,
    )
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="payment.create",
        entity_type="member_payment",
        entity_id=mp.id,
        summary=f"Fahrt-Gutschrift für {payer_name}: {eur(amount)} ({data.description})",
        after=snapshot_payment(mp),
        actor_name=actor_name,
    )
    db.commit()
    logger.info("Trip %d: expense %.2f paid by member=%d booked by user=%d", trip.id, amount, member.id, user.id)
    # The client attaches the receipt to the new expense right after
    return {**list_trip_expenses(tid, db, user), "created_id": exp.id}


class TripExpenseUpdate(TrimmedModel):
    paid_by_member_id: Optional[int] = None
    amount: Optional[float] = None
    description: Optional[str] = None
    date: Optional[str] = None  # ISO date, "" clears
    category: Optional[str] = None  # sent as null clears it; omitted leaves it


def _trip_expense_pair(db: Session, user: User, tid: int, eid: int):
    """The trip's club expense plus its linked member credit (None for expenses the club paid directly)."""
    expense = db.query(ClubExpense).filter(
        ClubExpense.id == eid, ClubExpense.club_id == user.club_id, ClubExpense.trip_id == tid,
        ClubExpense.is_deleted == False,  # noqa: E712
    ).first()
    if not expense:
        raise HTTPException(404, "Expense not found")
    twin = None
    if expense.transfer_group_id:
        twin = db.query(MemberPayment).filter(
            MemberPayment.club_id == user.club_id, MemberPayment.transfer_group_id == expense.transfer_group_id,
            MemberPayment.is_deleted == False,  # noqa: E712
        ).first()
    return expense, twin


@router.patch("/trips/{tid}/expenses/{eid}")
def update_trip_expense(tid: int, eid: int, data: TripExpenseUpdate, db: Session = Depends(get_db),
                        user: User = Depends(require_committee_or_admin)):
    """Edit a trip expense; the payer's linked credit follows amount, description, date and payer."""
    expense, twin = _trip_expense_pair(db, user, tid, eid)
    ensure_year_open(db, user.club_id, booking_day(expense))
    before_exp = snapshot_expense(expense)
    before_pay = snapshot_payment(twin) if twin else None
    if data.amount is not None:
        if not (0 < data.amount <= 100_000):
            raise HTTPException(400, "Ungültiger Betrag")
        expense.amount = round(data.amount, 2)
    if data.description is not None:
        if not data.description:
            raise HTTPException(400, "Beschreibung darf nicht leer sein")
        expense.description = data.description
    if data.date is not None:
        if data.date == "":
            expense.date = None
        else:
            try:
                expense.date = date_type.fromisoformat(data.date[:10])
            except ValueError:
                raise HTTPException(400, "Ungültiges Datum")
    update_category(expense, "category" in data.model_fields_set, data.category)
    if data.paid_by_member_id is not None:
        if not twin:
            raise HTTPException(400, "Ausgabe wurde direkt aus der Kasse bezahlt")
        member = db.query(RegularMember).filter(
            RegularMember.id == data.paid_by_member_id, RegularMember.club_id == user.club_id,
        ).first()
        if not member:
            raise HTTPException(400, "Unbekanntes Mitglied")
        twin.regular_member_id = member.id
    ensure_year_open(db, user.club_id, booking_day(expense))
    now = datetime.now(UTC)
    expense.updated_at, expense.updated_by = now, user.id
    if twin:
        twin.amount, twin.note, twin.date = expense.amount, expense.description, expense.date
        twin.updated_at, twin.updated_by = now, user.id
    db.flush()
    actor_name = actor_display_name(db, user)
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="expense.update",
        entity_type="club_expense",
        entity_id=expense.id,
        summary=f"Fahrt-Ausgabe #{expense.id} geändert ({expense.description}, {eur(expense.amount)})",
        before=before_exp,
        after=snapshot_expense(expense),
        actor_name=actor_name,
    )
    if twin and before_pay is not None:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="payment.update",
            entity_type="member_payment",
            entity_id=twin.id,
            summary=f"Fahrt-Gutschrift #{twin.id} geändert ({eur(twin.amount)})",
            before=before_pay,
            after=snapshot_payment(twin),
            actor_name=actor_name,
        )
    db.commit()
    logger.info("Trip %d: expense %d edited by user=%d", tid, eid, user.id)
    return list_trip_expenses(tid, db, user)


@router.delete("/trips/{tid}/expenses/{eid}")
def delete_trip_expense(tid: int, eid: int, db: Session = Depends(get_db),
                        user: User = Depends(require_committee_or_admin)):
    """Cancel a trip expense (soft delete) together with the payer's linked credit."""
    expense, twin = _trip_expense_pair(db, user, tid, eid)
    ensure_year_open(db, user.club_id, booking_day(expense))
    before_exp = snapshot_expense(expense)
    before_pay = snapshot_payment(twin) if twin else None
    now = datetime.now(UTC)
    for row in (expense, twin):
        if row:
            row.is_deleted, row.deleted_at, row.deleted_by = True, now, user.id
            row.delete_reason = "Kegelfahrt-Ausgabe gelöscht"
    actor_name = actor_display_name(db, user)
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="expense.delete",
        entity_type="club_expense",
        entity_id=expense.id,
        summary=f"Fahrt-Ausgabe storniert: {expense.description} ({eur(expense.amount)})",
        before=before_exp,
        actor_name=actor_name,
    )
    if twin and before_pay is not None:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="payment.delete",
            entity_type="member_payment",
            entity_id=twin.id,
            summary=f"Fahrt-Gutschrift storniert ({eur(twin.amount)})",
            before=before_pay,
            actor_name=actor_name,
        )
    db.commit()
    logger.info("Trip %d: expense %d deleted by user=%d", tid, eid, user.id)
    return list_trip_expenses(tid, db, user)


class TripCreate(TrimmedModel):
    date: str
    end_date: Optional[str] = None
    destination: str
    note: Optional[str] = None


def _parse_trip_date(date_str: str) -> datetime:
    for fmt in ('%Y-%m-%dT%H:%M', '%Y-%m-%d'):
        try:
            dt = datetime.strptime(date_str, fmt)
            return dt.replace(tzinfo=UTC)
        except ValueError:
            pass
    raise HTTPException(400, "Invalid date format — use YYYY-MM-DDTHH:MM or YYYY-MM-DD")


def _check_trip_range(start: datetime, end: Optional[datetime]) -> None:
    if end is not None and end.date() < start.date():
        raise HTTPException(400, "end_date must not be before date")


@router.post("/trips")
def create_trip(
    data: TripCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_committee_or_admin),
):
    dt = _parse_trip_date(data.date)
    end_dt = _parse_trip_date(data.end_date) if data.end_date else None
    _check_trip_range(dt, end_dt)
    trip = ClubTrip(
        club_id=user.club_id,
        date=dt,
        end_date=end_dt,
        destination=data.destination.strip(),
        note=data.note.strip() if data.note else None,
        created_by=user.id,
    )
    db.add(trip)
    db.commit()
    db.refresh(trip)
    logger.info("Trip created: id=%d club=%d user=%d destination=%r", trip.id, user.club_id, user.id, trip.destination)
    _announce_trip(trip, background_tasks, db)
    return _serialize_trip(
        trip, _creator_name(user.id, db), _trip_rsvps(db, [trip], user.club_id)[trip.id], user.regular_member_id)


def _announce_trip(trip: ClubTrip, background_tasks: BackgroundTasks, db: Session) -> None:
    dt, end_dt = trip.date, trip.end_date
    if end_dt and end_dt.date() != dt.date():
        when = f"vom {dt.strftime('%d.%m.')} bis {end_dt.strftime('%d.%m.%Y')}"
    else:
        when = f"am {dt.strftime('%d.%m.%Y')}"
    background_tasks.add_task(
        push_to_club,
        db,
        trip.club_id,
        "🚌 Neue Kegelfahrt",
        f"Kegelfahrt {when} nach {trip.destination}",
        f"/#committee:trips?item={trip.id}",
        category="committee",
    )


class TripUpdate(TrimmedModel):
    date: Optional[str] = None
    end_date: Optional[str] = None  # '' clears it
    destination: Optional[str] = None
    note: Optional[str] = None


@router.patch("/trips/{tid}")
def update_trip(
    tid: int,
    data: TripUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_committee_or_admin),
):
    trip = db.query(ClubTrip).filter(
        ClubTrip.id == tid,
        ClubTrip.club_id == user.club_id,
        ClubTrip.is_deleted == False,
    ).first()
    if not trip:
        raise HTTPException(404, "Trip not found")
    # Validate the resulting range before touching the object (a rejected PATCH must not dirty the session)
    new_start = _parse_trip_date(data.date) if data.date is not None else trip.date
    if data.end_date is None:
        new_end = trip.end_date
    else:
        new_end = _parse_trip_date(data.end_date) if data.end_date else None
    _check_trip_range(new_start, new_end)
    if data.date is not None:
        trip.date = new_start
    if data.end_date is not None:
        trip.end_date = new_end
    if data.destination is not None:
        trip.destination = data.destination.strip()
    if data.note is not None:
        trip.note = data.note.strip() or None
    db.commit()
    db.refresh(trip)
    return _serialize_trip(
        trip, _creator_name(trip.created_by, db),
        _trip_rsvps(db, [trip], user.club_id)[trip.id], user.regular_member_id,
        _trip_evenings(db, [trip.id]).get(trip.id),
        _trip_expense_rollup(db, user.club_id).get(trip.id, (0, 0.0)),
        activity_rollup("trip", [trip.id], db).get(trip.id, (0, 0, None)),
    )


@router.delete("/trips/{tid}", status_code=204)
def delete_trip(
    tid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_committee_or_admin),
):
    trip = db.query(ClubTrip).filter(
        ClubTrip.id == tid,
        ClubTrip.club_id == user.club_id,
        ClubTrip.is_deleted == False,
    ).first()
    if not trip:
        raise HTTPException(404, "Trip not found")
    trip.is_deleted = True
    db.query(TripRsvp).filter(TripRsvp.trip_id == trip.id).delete(synchronize_session=False)
    db.commit()
    logger.info("Trip deleted: id=%d club=%d user=%d", tid, user.club_id, user.id)


# ── Trip answers (Zu-/Absagen) ────────────────────────────────────────────────

def _get_trip(tid: int, club_id: Optional[int], db: Session) -> ClubTrip:
    trip = db.query(ClubTrip).filter(
        ClubTrip.id == tid, ClubTrip.club_id == club_id, ClubTrip.is_deleted == False,  # noqa: E712
    ).first()
    if not trip:
        raise HTTPException(404, "Trip not found")
    return trip


def _answer_trip(trip: ClubTrip, member_id: int, status: str, db: Session) -> dict:
    if status not in (RsvpStatus.attending, RsvpStatus.absent):
        raise HTTPException(400, "Invalid status — use 'attending' or 'absent'")
    if not _rsvp_open(trip):
        raise HTTPException(400, "Die Kegelfahrt ist vorbei, Antworten lassen sich nicht mehr ändern")
    rsvp = db.query(TripRsvp).filter(
        TripRsvp.trip_id == trip.id, TripRsvp.regular_member_id == member_id,
    ).first()
    if rsvp:
        rsvp.status = status
    else:
        db.add(TripRsvp(trip_id=trip.id, regular_member_id=member_id, status=status))
    db.commit()
    logger.info("Trip RSVP set: trip=%d member=%d status=%s", trip.id, member_id, status)
    return {"status": status}


@router.get("/trips/{tid}/rsvps")
def list_trip_rsvps(tid: int, db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Who comes along, who declined and who has not answered yet (status null)."""
    trip = _get_trip(tid, user.club_id, db)
    return [
        {"regular_member_id": m.id, "name": m.name, "nickname": m.nickname, "status": status}
        for m, status in _trip_rsvps(db, [trip], user.club_id)[trip.id]
    ]


@router.post("/trips/{tid}/rsvp")
def set_trip_rsvp(tid: int, data: RsvpSet, db: Session = Depends(get_db),
                  user: User = Depends(require_club_member)):
    trip = _get_trip(tid, user.club_id, db)
    # An operator who switched clubs keeps the roster entry of their own club
    me = db.query(RegularMember).filter(
        RegularMember.id == user.regular_member_id, RegularMember.club_id == user.club_id).first()
    if not me or not _is_active_regular(me):
        raise HTTPException(400, "No roster entry linked to your account")
    return _answer_trip(trip, me.id, data.status, db)


@router.post("/trips/{tid}/rsvp/member/{mid}")
def set_trip_rsvp_for_member(tid: int, mid: int, data: RsvpSet, db: Session = Depends(get_db),
                             user: User = Depends(require_committee_or_admin)):
    trip = _get_trip(tid, user.club_id, db)
    member = db.query(RegularMember).filter(
        RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not member or not _is_active_regular(member):
        raise HTTPException(404, "Member not found")
    return _answer_trip(trip, member.id, data.status, db)


def _mark_on_board(trip: ClubTrip, member_ids: list[int], db: Session) -> None:
    """Whoever is at the table of the trip's evening came along, whatever they had answered."""
    regulars = [i for (i,) in db.query(RegularMember.id).filter(
        RegularMember.id.in_(member_ids), RegularMember.club_id == trip.club_id,
        RegularMember.is_guest == False,  # noqa: E712
    )]
    answered = {r.regular_member_id: r for r in db.query(TripRsvp).filter(TripRsvp.trip_id == trip.id)}
    for mid in regulars:
        if mid in answered:
            answered[mid].status = RsvpStatus.attending.value
        else:
            db.add(TripRsvp(trip_id=trip.id, regular_member_id=mid, status=RsvpStatus.attending.value))


class TripEveningLink(TrimmedModel):
    evening_id: Optional[int]  # null takes the link away


@router.put("/trips/{tid}/evening")
def link_trip_evening(tid: int, data: TripEveningLink, background_tasks: BackgroundTasks,
                      db: Session = Depends(get_db), user: User = Depends(require_committee_or_admin)):
    """Attach an evening that already exists, e.g. one started by hand before trips had their own.

    Its players become the trip's passengers and its absence penalties are taken back.
    """
    trip = _get_trip(tid, user.club_id, db)
    evening = None
    if data.evening_id is not None:
        evening = db.query(Evening).filter(
            Evening.id == data.evening_id, Evening.club_id == trip.club_id).first()
        if not evening:
            raise HTTPException(404, "Evening not found")
        if evening.trip_id not in (None, trip.id):
            raise HTTPException(400, "Dieser Abend gehört schon zu einer anderen Kegelfahrt")
    linked = db.query(Evening).filter(Evening.trip_id == trip.id).all()
    for other in linked:
        if other is not evening:
            other.trip_id = None
    removed = 0
    if evening:
        removed = db.query(PenaltyLog).filter(
            PenaltyLog.evening_id == evening.id, PenaltyLog.penalty_type_name == "Abwesenheit",
            PenaltyLog.player_id.is_(None), PenaltyLog.is_deleted == False,  # noqa: E712
        ).count()
        if removed and season_closed(db, evening.club_id, evening.date.year):
            db.rollback()
            raise HTTPException(400, f"Season {evening.date.year} is closed. Reopen the season first.")
        evening.trip_id = trip.id
        db.flush()
        _do_calculate_absence_penalties(evening, background_tasks, db, user.id, notify=False, commit=False)
        _mark_on_board(trip, [p.regular_member_id for p in evening.players if p.regular_member_id], db)
    record_audit(
        db, club_id=trip.club_id, user=user, category="penalty", action="evening.trip_link",
        entity_type="evening", entity_id=evening.id if evening else (linked[0].id if linked else None),
        summary=(f"Abend {evening.date.strftime('%d.%m.%Y')} mit Kegelfahrt {trip.destination} verknüpft"
                 f" ({removed} Abwesenheitsstrafen entfernt)") if evening
        else f"Verknüpfung mit Kegelfahrt {trip.destination} gelöst",
        after={"trip_id": trip.id, "evening_id": data.evening_id, "absence_penalties_removed": removed},
    )
    db.commit()
    return {"evening_id": data.evening_id, "absence_penalties_removed": removed}


@router.post("/trips/{tid}/start")
def start_trip_evening(tid: int, data: StartEveningBody, db: Session = Depends(get_db),
                       user: User = Depends(require_club_member)):
    """Open the evening that collects penalties, drinks and games of the whole trip.

    No upper date limit: a start queued offline may only arrive after the trip.
    """
    trip = _get_trip(tid, user.club_id, db)
    if trip.id in _trip_evenings(db, [trip.id]):
        raise HTTPException(400, "Für diese Kegelfahrt gibt es schon einen Abend")
    if trip.first_day > wall_now().date():
        raise HTTPException(400, "Der Abend lässt sich erst am Tag der Abfahrt starten")
    ensure_can_open_evening(trip.club_id, trip.first_day.year, db)
    evening = Evening(club_id=trip.club_id, date=trip.date, venue=trip.destination, trip_id=trip.id,
                      created_by=user.id)
    db.add(evening)
    db.flush()
    for m in db.query(RegularMember).filter(
        RegularMember.id.in_(data.member_ids), RegularMember.club_id == trip.club_id,
    ).order_by(RegularMember.id):
        db.add(EveningPlayer(evening_id=evening.id, regular_member_id=m.id, name=m.nickname or m.name))
    _mark_on_board(trip, data.member_ids, db)
    db.commit()
    logger.info("Evening started for trip: evening=%d trip=%d user=%d", evening.id, trip.id, user.id)
    return {"id": evening.id, "date": evening.date.isoformat(), "venue": evening.venue}


# ── Polls ─────────────────────────────────────────────────────────────────────

def _serialize_poll(poll: ClubPoll, options: list, my_vote_ids: set, creator_name: Optional[str],
                    can_edit: bool = False) -> dict:
    return {
        "id": poll.id,
        "title": poll.title,
        "text": poll.text,
        "mode": poll.mode,
        "is_closed": poll.is_closed,
        "created_by_name": creator_name,
        "created_at": poll.created_at.isoformat() if poll.created_at else None,
        "updated_at": poll.updated_at.isoformat() if poll.updated_at else None,
        "can_edit": can_edit,
        "is_date_poll": bool(options) and all(o.date is not None for o in options),
        "options": [
            {
                "id": o.id,
                "text": o.text,
                "sort_order": o.sort_order,
                "vote_count": o.vote_count,
                "voted_by_me": o.id in my_vote_ids,
                "date": o.date.isoformat() if o.date else None,
                "end_date": o.end_date.isoformat() if o.end_date else None,
                "scheduled_evening_id": o.live_evening_id,
                "trip_id": o.live_trip_id,
            }
            for o in options
        ],
    }


def _get_poll_options_with_counts(poll_id: int, db: Session) -> list:
    """Return PollOption rows annotated with vote_count and the still existing evening/trip made from them."""
    from sqlalchemy import func as sqlfunc
    opts = db.query(PollOption).filter(PollOption.poll_id == poll_id).order_by(PollOption.sort_order).all()
    counts = {
        row.option_id: row.cnt
        for row in db.query(PollVote.option_id, sqlfunc.count(PollVote.id).label("cnt"))
        .filter(PollVote.poll_id == poll_id)
        .group_by(PollVote.option_id)
        .all()
    }
    for o in opts:
        o.vote_count = counts.get(o.id, 0)
        o.live_evening_id = _live_id(ScheduledEvening, o.scheduled_evening_id, db)
        o.live_trip_id = _live_id(ClubTrip, o.trip_id, db)
    return opts


def _live_id(model, row_id: Optional[int], db: Session) -> Optional[int]:
    """`row_id` if that row exists and is not soft-deleted, else None."""
    if row_id is None:
        return None
    row = db.get(model, row_id)
    return row_id if row and not row.is_deleted else None


@router.get("/polls")
def list_polls(
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    polls = db.query(ClubPoll).filter(
        ClubPoll.club_id == user.club_id,
        ClubPoll.is_deleted == False,
    ).order_by(func.coalesce(ClubPoll.updated_at, ClubPoll.created_at).desc()).all()

    my_votes_by_poll: dict[int, set] = {}
    all_poll_ids = [p.id for p in polls]
    if all_poll_ids:
        votes = db.query(PollVote).filter(
            PollVote.poll_id.in_(all_poll_ids),
            PollVote.user_id == user.id,
        ).all()
        for v in votes:
            my_votes_by_poll.setdefault(v.poll_id, set()).add(v.option_id)

    result = []
    for poll in polls:
        opts = _get_poll_options_with_counts(poll.id, db)
        result.append(_serialize_poll(poll, opts, my_votes_by_poll.get(poll.id, set()), _creator_name(poll.created_by, db),
                                      _can_manage(user, poll.created_by, db)))
    return result


class PollDateOption(TrimmedModel):
    date: date_type
    end_date: Optional[date_type] = None


class PollCreate(TrimmedModel):
    title: str
    text: Optional[str] = None
    mode: str = "single"  # 'single' | 'multi'
    options: list[str] = []
    date_options: Optional[list[PollDateOption]] = None  # date poll: replaces `options`


def _build_poll_options(data: PollCreate) -> list[PollOption]:
    """The poll's options in display order; date options are sorted chronologically."""
    if data.date_options is None:
        texts = [o.strip() for o in data.options]
        if len(texts) < 2:
            raise HTTPException(400, "A poll needs at least 2 options")
        if not all(texts):
            raise HTTPException(400, "Option text must not be empty")
        return [PollOption(text=text, sort_order=i) for i, text in enumerate(texts)]
    if data.options:
        raise HTTPException(400, "Use either options or date_options")
    ranges = []
    for o in data.date_options:
        end = o.end_date if o.end_date != o.date else None
        if end and end < o.date:
            raise HTTPException(400, "end_date must not be before date")
        ranges.append((o.date, end))
    if len(ranges) < 2:
        raise HTTPException(400, "A poll needs at least 2 options")
    if len(set(ranges)) != len(ranges):
        raise HTTPException(400, "Dates must be unique")
    ranges.sort(key=lambda r: (r[0], r[1] or r[0]))
    return [
        PollOption(text=_date_option_text(start, end), sort_order=i, date=start, end_date=end)
        for i, (start, end) in enumerate(ranges)
    ]


def _date_option_text(start: date_type, end: Optional[date_type]) -> str:
    """Plain-text form of a date option, for everything that only reads `text`."""
    text = start.strftime('%d.%m.%Y')
    return f"{text} – {end.strftime('%d.%m.%Y')}" if end else text


@router.post("/polls")
def create_poll(
    data: PollCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if data.mode not in ("single", "multi"):
        raise HTTPException(400, "mode must be 'single' or 'multi'")
    options = _build_poll_options(data)
    poll = ClubPoll(
        club_id=user.club_id,
        title=data.title.strip(),
        text=data.text.strip() if data.text else None,
        mode=data.mode,
        created_by=user.id,
    )
    db.add(poll)
    db.flush()
    for option in options:
        option.poll_id = poll.id
    db.add_all(options)
    db.commit()
    db.refresh(poll)
    logger.info("Poll created: id=%d club=%d user=%d title=%r mode=%s", poll.id, user.club_id, user.id, poll.title, poll.mode)
    opts = _get_poll_options_with_counts(poll.id, db)
    return _serialize_poll(poll, opts, set(), _creator_name(user.id, db), True)


class PollUpdate(TrimmedModel):
    is_closed: Optional[bool] = None


@router.patch("/polls/{pid}")
def update_poll(
    pid: int,
    data: PollUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    poll = db.query(ClubPoll).filter(
        ClubPoll.id == pid,
        ClubPoll.club_id == user.club_id,
        ClubPoll.is_deleted == False,
    ).first()
    if not poll:
        raise HTTPException(404, "Poll not found")
    _require_manage(user, poll.created_by, db)
    if data.is_closed is not None:
        poll.is_closed = data.is_closed
    db.commit()
    db.refresh(poll)
    opts = _get_poll_options_with_counts(poll.id, db)
    my_votes = {v.option_id for v in db.query(PollVote).filter(PollVote.poll_id == pid, PollVote.user_id == user.id).all()}
    return _serialize_poll(poll, opts, my_votes, _creator_name(poll.created_by, db), True)


@router.delete("/polls/{pid}", status_code=204)
def delete_poll(
    pid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    poll = db.query(ClubPoll).filter(
        ClubPoll.id == pid,
        ClubPoll.club_id == user.club_id,
        ClubPoll.is_deleted == False,
    ).first()
    if not poll:
        raise HTTPException(404, "Poll not found")
    _require_manage(user, poll.created_by, db)
    poll.is_deleted = True
    db.commit()
    logger.info("Poll deleted: id=%d club=%d user=%d", pid, user.club_id, user.id)


class PollOptionAdopt(TrimmedModel):
    target: Literal["evening", "trip"]
    time: Optional[time_type] = None  # evening: start time, 20:00 when missing
    venue: Optional[str] = None  # evening
    destination: Optional[str] = None  # trip, required there
    note: Optional[str] = None


@router.post("/polls/{pid}/options/{oid}/adopt")
def adopt_poll_option(
    pid: int,
    oid: int,
    data: PollOptionAdopt,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    """Turn a date of a date poll into an evening or a Kegelfahrt and close the poll."""
    poll = db.query(ClubPoll).filter(
        ClubPoll.id == pid,
        ClubPoll.club_id == user.club_id,
        ClubPoll.is_deleted == False,  # noqa: E712 — SQLAlchemy filter
    ).first()
    if not poll:
        raise HTTPException(404, "Poll not found")
    _require_manage(user, poll.created_by, db)
    if data.target == "trip" and not user.has_role(UserRole.committee, UserRole.admin):
        raise HTTPException(403, "Vergnügungsausschuss or admin required")  # same rule as create_trip
    # Locked: two people tapping at once must not create the date twice.
    option = db.query(PollOption).filter(
        PollOption.id == oid, PollOption.poll_id == pid).with_for_update().first()
    if not option:
        raise HTTPException(404, "Option not found")
    if option.date is None:
        raise HTTPException(400, "Option has no date")
    if _live_id(ScheduledEvening, option.scheduled_evening_id, db) or _live_id(ClubTrip, option.trip_id, db):
        raise HTTPException(409, "Dieses Datum wurde schon übernommen")

    if data.target == "evening":
        evening = ScheduledEvening(
            club_id=user.club_id,
            created_by=user.id,
            scheduled_at=datetime.combine(option.date, data.time or time_type(20, 0)).replace(tzinfo=UTC),
            venue=data.venue or None,
            note=data.note or None,
        )
        db.add(evening)
        db.flush()
        option.scheduled_evening_id = evening.id
    else:
        if not data.destination:
            raise HTTPException(400, "destination is required for a trip")
        midnight = time_type(0, 0)
        trip = ClubTrip(
            club_id=user.club_id,
            created_by=user.id,
            date=datetime.combine(option.date, midnight, tzinfo=UTC),
            end_date=datetime.combine(option.end_date, midnight, tzinfo=UTC) if option.end_date else None,
            destination=data.destination,
            note=data.note or None,
        )
        db.add(trip)
        db.flush()
        option.trip_id = trip.id
    poll.is_closed = True
    db.commit()
    logger.info("Poll option adopted: poll=%d option=%d target=%s club=%d user=%d", pid, oid, data.target, user.club_id, user.id)
    if data.target == "evening":
        announce_scheduled_evening(evening, background_tasks, db, user)
    else:
        _announce_trip(trip, background_tasks, db)
    db.refresh(poll)
    my_votes = {v.option_id for v in db.query(PollVote).filter(PollVote.poll_id == pid, PollVote.user_id == user.id)}
    return _serialize_poll(poll, _get_poll_options_with_counts(pid, db), my_votes, _creator_name(poll.created_by, db), True)


class PollVoteCreate(TrimmedModel):
    option_ids: list[int]


@router.post("/polls/{pid}/vote", status_code=204)
def cast_vote(
    pid: int,
    data: PollVoteCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    poll = db.query(ClubPoll).filter(
        ClubPoll.id == pid,
        ClubPoll.club_id == user.club_id,
        ClubPoll.is_deleted == False,
    ).first()
    if not poll:
        raise HTTPException(404, "Poll not found")
    if poll.is_closed:
        raise HTTPException(400, "Poll is closed")
    if not data.option_ids:
        raise HTTPException(400, "No options provided")
    if poll.mode == "single" and len(data.option_ids) > 1:
        raise HTTPException(400, "Single-answer poll accepts only one option")

    # Verify all options belong to this poll
    valid_ids = {o.id for o in db.query(PollOption).filter(PollOption.poll_id == pid).all()}
    for oid in data.option_ids:
        if oid not in valid_ids:
            raise HTTPException(400, f"Option {oid} does not belong to this poll")

    # Delete existing votes for this user on this poll, then re-insert
    db.query(PollVote).filter(PollVote.poll_id == pid, PollVote.user_id == user.id).delete()
    for oid in data.option_ids:
        db.add(PollVote(poll_id=pid, option_id=oid, user_id=user.id))
    db.commit()
    logger.info("Vote cast: poll=%d user=%d options=%s", pid, user.id, data.option_ids)


@router.delete("/polls/{pid}/vote", status_code=204)
def retract_vote(
    pid: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    poll = db.query(ClubPoll).filter(
        ClubPoll.id == pid,
        ClubPoll.club_id == user.club_id,
        ClubPoll.is_deleted == False,
    ).first()
    if not poll:
        raise HTTPException(404, "Poll not found")
    if poll.is_closed:
        raise HTTPException(400, "Poll is closed")
    db.query(PollVote).filter(PollVote.poll_id == pid, PollVote.user_id == user.id).delete()
    db.commit()
    logger.info("Vote retracted: poll=%d user=%d", pid, user.id)


# ── Committee members (read — for display; management via club.py) ─────────────

@router.get("/members")
def list_committee_members(
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    from api.deps import list_regular_members_with_role
    return list_regular_members_with_role(db, user.club_id, UserRole.committee)
