"""Club treasury — member balances, payments, expenses, payment requests, guest cost transfers.

Split out of ``club.py``; same ``/club`` URL prefix so every endpoint path is unchanged.
Balance maths lives in ``services/treasury.py``.
"""
import logging
import uuid
from datetime import date as date_type, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from core.clubtime import club_day
from core.schemas import TrimmedModel
from sqlalchemy import or_, and_
from sqlalchemy.orm import Session

from api.deps import can_manage_treasury, require_admin_or_treasurer, require_club_member, require_treasurer
from core.database import get_db
from core.push import push_to_regular_member, push_to_club_admins
from models.club import Club
from models.committee import ClubTrip
from models.evening import RegularMember, EveningPlayer, Evening
from models.payment import MemberPayment, ClubExpense, PaymentRequest, PaymentRequestStatus
from models.penalty import PenaltyLog
from models.user import User, UserRole
from services.audit_log import (
    eur,
    record_audit,
    signed_eur,
    snapshot_expense,
    snapshot_payment,
    snapshot_payment_request,
)
from services.receipts import check_category, current_receipts, serialize_receipt, update_category
from services.membership import was_guest
from services.season import booking_day, ensure_year_open, season_closed
from services.treasury import (
    compute_guest_balances,
    compute_member_balances,
    compute_single_member_balance,
    penalty_euro as _penalty_euro,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/club", tags=["club"])


# ── Member balances & payments ──

@router.get("/member-balances")
def get_member_balances(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Per-member: total penalties (all evenings), total payments, balance."""
    return compute_member_balances(db, user.club_id)


@router.get("/member-payments/{mid}")
def list_member_payments(mid: int, db: Session = Depends(get_db),
                         user: User = Depends(require_club_member)):
    member = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not member: raise HTTPException(404)
    payments = db.query(MemberPayment).filter(
        MemberPayment.regular_member_id == mid, MemberPayment.club_id == user.club_id,
        MemberPayment.is_deleted == False,
    ).order_by(MemberPayment.created_at.desc()).all()
    groups = _expense_groups(db, user.club_id)
    return [{"id": p.id, "amount": p.amount, "note": p.note,
             "club_expense": bool(p.transfer_group_id and p.transfer_group_id in groups),
        "expense_id": groups.get(p.transfer_group_id),
             "created_at": p.created_at.isoformat() if p.created_at else None,
             "updated_at": p.updated_at.isoformat() if p.updated_at else None,
             "date": p.date.isoformat() if p.date else None,
             "is_writeoff": bool(p.is_writeoff)} for p in payments]


@router.get("/member-penalties/{mid}")
def list_member_penalties(mid: int, db: Session = Depends(get_db),
                          user: User = Depends(require_club_member)):
    """Chronological penalty history for one member, across all evenings.

    Each row's ``amount`` is the penalty's marginal contribution to the member's balance, so the
    balance-history graph's cumulative line matches the canonical balance endpoints. For guests this
    mirrors get_guest_balances: player penalties are capped per evening (a guest's fines within one
    evening never exceed guest_penalty_cap) and absence penalties (player_id null) are excluded
    entirely. Regular members are uncapped and include absence penalties, matching get_member_balances.
    """
    member = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not member: raise HTTPException(404)

    guest_cap: float | None = None
    if member.is_guest or member.joined_at is not None:
        club = db.query(Club).filter(Club.id == user.club_id).first()
        s = club.settings if club else None
        guest_cap = (s.extra or {}).get("guest_penalty_cap") if s else None

    player_ids = [
        pid for (pid,) in db.query(EveningPlayer.id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id == mid)
        .all()
    ]

    q = (
        db.query(PenaltyLog, Evening)
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .filter(
            Evening.club_id == user.club_id,
            PenaltyLog.is_deleted == False,
            or_(
                PenaltyLog.player_id.in_(player_ids),
                and_(PenaltyLog.player_id.is_(None), PenaltyLog.regular_member_id == mid),
            ),
        )
        .order_by(PenaltyLog.created_at.asc())
    )

    # Running raw penalty total per evening, used to compute each guest penalty's capped marginal
    # contribution (min(new, cap) - min(old, cap)), same as the treasury-debt-timeline endpoint.
    evening_raw: dict[int, float] = {}
    result = []
    for log, evening in q.all():
        is_absence = log.player_id is None
        as_guest = was_guest(member, evening.date)
        # Guest absence penalties don't count toward the guest balance (mirrors get_guest_balances).
        if as_guest and is_absence:
            continue
        raw = _penalty_euro(log)
        if guest_cap is not None and as_guest and not is_absence:
            old = evening_raw.get(log.evening_id, 0.0)
            new = old + raw
            evening_raw[log.evening_id] = new
            amount = round(min(new, guest_cap) - min(old, guest_cap), 2)
        else:
            amount = raw
        result.append({
            "id": log.id,
            "amount": amount,
            "icon": log.icon,
            "penalty_type_name": log.penalty_type_name,
            "evening_id": log.evening_id,
            "evening_date": evening.date.isoformat() if evening.date else None,
            "is_absence": is_absence,
            "created_at": log.created_at.isoformat() if log.created_at else None,
        })
    return result


class PaymentCreate(TrimmedModel):
    regular_member_id: int
    amount: float
    note: Optional[str] = None
    date: Optional[str] = None  # ISO date string YYYY-MM-DD for backdating
    idempotency_key: Optional[str] = None
    # Member paid a club cost out of pocket (e.g. lane rental): also book a linked club expense
    as_club_expense: bool = False
    # The member owes the club a contribution (entry fee): also book it as a linked income of the club
    as_club_income: bool = False
    trip_id: Optional[int] = None  # Kegelfahrt the expense paid for (only with as_club_expense)
    category: Optional[str] = None  # category of the expense (only with as_club_expense)
    # Write off an open debt: settles the balance without any cash movement (club exit)
    is_writeoff: bool = False


class PaymentUpdate(TrimmedModel):
    amount: Optional[float] = None
    note: Optional[str] = None
    date: Optional[str] = None  # ISO date string; empty string clears the date
    as_club_expense: Optional[bool] = None  # True: also book as club expense; False: drop the paired expense
    trip_id: Optional[int] = None  # Kegelfahrt for a newly created paired expense
    category: Optional[str] = None  # of the paired expense; sent as null clears it, omitted leaves it


def _check_trip(db: Session, club_id: int, trip_id: Optional[int]) -> Optional[int]:
    """Return trip_id if it names a live trip of this club; 400 otherwise."""
    if trip_id is None:
        return None
    found = db.query(ClubTrip.id).filter(
        ClubTrip.id == trip_id, ClubTrip.club_id == club_id, ClubTrip.is_deleted == False,  # noqa: E712
    ).first()
    if not found:
        raise HTTPException(400, "Unbekannte Kegelfahrt")
    return trip_id


def _linked_expense(db: Session, club_id: int, group_id: Optional[str]) -> Optional[ClubExpense]:
    if not group_id:
        return None
    return db.query(ClubExpense).filter(
        ClubExpense.club_id == club_id, ClubExpense.transfer_group_id == group_id,
        ClubExpense.is_deleted == False,
    ).first()


def _linked_payment(db: Session, club_id: int, group_id: Optional[str]) -> Optional[MemberPayment]:
    if not group_id:
        return None
    return db.query(MemberPayment).filter(
        MemberPayment.club_id == club_id, MemberPayment.transfer_group_id == group_id,
        MemberPayment.is_deleted == False,
    ).first()


def _transfer_twin(db: Session, payment: MemberPayment) -> Optional[MemberPayment]:
    """The other half of a guest cost transfer: what the guest is credited, the member is charged."""
    if not payment.transfer_group_id:
        return None
    others = db.query(MemberPayment).filter(
        MemberPayment.club_id == payment.club_id,
        MemberPayment.transfer_group_id == payment.transfer_group_id,
        MemberPayment.id != payment.id, MemberPayment.is_deleted == False,  # noqa: E712
    ).limit(2).all()
    # The payments of a former season close share one group as well, but are no pair
    return others[0] if len(others) == 1 and (others[0].amount > 0) != (payment.amount > 0) \
        and not payment.transfer_group_id.startswith("season-close-") else None


def _member_label(db: Session, member_id: int) -> str:
    m = db.query(RegularMember).filter(RegularMember.id == member_id).first()
    return (m.nickname or m.name) if m else f"#{member_id}"


def _expense_groups(db: Session, club_id: int) -> dict[str, int]:
    """transfer_group_id → id of the live paired club expense (= payment booked as Vereinsausgabe)."""
    rows = db.query(ClubExpense.transfer_group_id, ClubExpense.id).filter(
        ClubExpense.club_id == club_id, ClubExpense.is_deleted == False,  # noqa: E712
        ClubExpense.transfer_group_id.isnot(None),
    ).all()
    return {group: eid for group, eid in rows}


def _payment_dict(p: MemberPayment, expense_id: Optional[int] = None) -> dict:
    return {"id": p.id, "club_expense": expense_id is not None, "expense_id": expense_id, "amount": p.amount, "note": p.note,
            "created_at": p.created_at.isoformat() if p.created_at else None,
            "updated_at": p.updated_at.isoformat() if p.updated_at else None,
            "date": p.date.isoformat() if p.date else None,
            "is_writeoff": bool(p.is_writeoff)}


@router.post("/member-payments", status_code=201)
def create_member_payment(data: PaymentCreate, background_tasks: BackgroundTasks,
                           db: Session = Depends(get_db),
                           user: User = Depends(require_club_member)):
    # The entry fee belongs to taking in a member, which is the admin's to do
    entry_fee = data.as_club_income and user.has_role(UserRole.admin)
    if not entry_fee and not can_manage_treasury(user, db):
        raise HTTPException(403, "Kassenwart (treasurer) role required for this action")
    if data.amount == 0:
        raise HTTPException(400, "Betrag darf nicht 0 sein")
    if data.idempotency_key:
        existing = db.query(MemberPayment).filter(
            MemberPayment.club_id == user.club_id,
            MemberPayment.idempotency_key == data.idempotency_key,
        ).first()
        if existing:
            twin = _linked_expense(db, user.club_id, existing.transfer_group_id)
            return _payment_dict(existing, expense_id=twin.id if twin else None)
    member = db.query(RegularMember).filter(
        RegularMember.id == data.regular_member_id, RegularMember.club_id == user.club_id
    ).first()
    if not member: raise HTTPException(404)
    parsed_date = None
    if data.date:
        try:
            parsed_date = date_type.fromisoformat(data.date)
        except ValueError:
            raise HTTPException(400, "Ungültiges Datum")
    group_id = None
    if data.as_club_expense:
        if data.amount < 0:
            raise HTTPException(400, "Auslagen müssen ein positiver Betrag sein")
        if not data.note:
            raise HTTPException(400, "Beschreibung erforderlich")
        group_id = str(uuid.uuid4())
    elif data.trip_id is not None:
        raise HTTPException(400, "Kegelfahrt nur bei Vereinsausgaben")
    elif data.category:
        raise HTTPException(400, "Kategorie nur bei Vereinsausgaben")
    if data.as_club_income:
        if data.amount > 0:
            raise HTTPException(400, "Beiträge an den Verein müssen ein negativer Betrag sein")
        if not data.note:
            raise HTTPException(400, "Beschreibung erforderlich")
        group_id = str(uuid.uuid4())
    if data.is_writeoff and (data.amount < 0 or data.as_club_expense):
        raise HTTPException(400, "Abschreibung muss ein positiver Betrag sein")
    ensure_year_open(db, user.club_id, parsed_date)
    trip_id = _check_trip(db, user.club_id, data.trip_id)
    category = check_category(data.category, data.amount)
    payment = MemberPayment(
        club_id=user.club_id,
        regular_member_id=data.regular_member_id,
        amount=data.amount,
        note=data.note,
        created_by=user.id,
        date=parsed_date,
        idempotency_key=data.idempotency_key,
        transfer_group_id=group_id,
        is_writeoff=data.is_writeoff,
    )
    db.add(payment)
    expense_row = None
    m_name = member.nickname or member.name
    if group_id:
        # Paired club expense keeps the treasury correct: the member is credited, the club paid the bill.
        # A contribution is the mirror image: the member is charged, the club has an income (negative).
        expense_row = ClubExpense(
            club_id=user.club_id, amount=data.amount,
            description=f"{data.note} {m_name}" if data.as_club_income else data.note,
            created_by=user.id, date=parsed_date, transfer_group_id=group_id, trip_id=trip_id,
            category=category,
        )
        db.add(expense_row)
    db.flush()
    kind_label = "Abschreibung" if data.is_writeoff else "Buchung"
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="payment.create",
        entity_type="member_payment",
        entity_id=payment.id,
        summary=f"{kind_label} {m_name}: {signed_eur(payment.amount)}",
        after=snapshot_payment(payment),
    )
    if expense_row is not None:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="expense.create",
            entity_type="club_expense",
            entity_id=expense_row.id,
            summary=(f"Vereinseinnahme (Beitrag {m_name}): {eur(-expense_row.amount)}" if data.as_club_income
                     else f"Vereinsausgabe (Auslage {m_name}): {eur(expense_row.amount)}"),
            after=snapshot_expense(expense_row),
        )
    db.commit()
    db.refresh(payment)
    logger.info("member payment created: id=%s member=%s amount=%.2f by user=%s",
                payment.id, data.regular_member_id, data.amount, user.id)
    if not data.is_writeoff:
        fee = f"{abs(data.amount):.2f}".replace('.', ',')
        if data.as_club_income:
            title, body = "🧾 Beitrag gebucht", f"{fee}€ ({data.note}) wurden deinem Konto belastet."
        elif data.amount < 0:
            title, body = "💸 Auszahlung erfasst", f"{fee}€ wurden von deinem Konto abgezogen."
        else:
            title, body = "💰 Einzahlung erfasst", f"+{fee}€ in die Kasse eingetragen."
        background_tasks.add_task(
            push_to_regular_member, db, data.regular_member_id, title, body, "/#treasury:bookings", category="payments")
    return _payment_dict(payment, expense_id=expense_row.id if expense_row is not None else None)


@router.patch("/member-payments/{pid}")
def update_member_payment(pid: int, data: PaymentUpdate, background_tasks: BackgroundTasks,
                          db: Session = Depends(get_db),
                          user: User = Depends(require_treasurer)):
    p = db.query(MemberPayment).filter(
        MemberPayment.id == pid, MemberPayment.club_id == user.club_id, MemberPayment.is_deleted == False
    ).first()
    if not p: raise HTTPException(404)
    ensure_year_open(db, user.club_id, booking_day(p))
    before_payment = snapshot_payment(p)
    old_amount = p.amount
    transfer = _transfer_twin(db, p)
    before_transfer = snapshot_payment(transfer) if transfer else None
    if data.amount is not None:
        if data.amount == 0:
            raise HTTPException(400, "Betrag darf nicht 0 sein")
        if transfer and (data.amount > 0) != (old_amount > 0):
            raise HTTPException(400, "Bei einer Übertragung lässt sich die Richtung nicht ändern")
        p.amount = data.amount
    if data.note is not None:
        p.note = data.note.strip() or None
    if data.date is not None:
        if data.date == "":
            p.date = None
        else:
            try:
                p.date = date_type.fromisoformat(data.date)
            except ValueError:
                raise HTTPException(400, "Ungültiges Datum")
    if data.date:
        ensure_year_open(db, user.club_id, p.date)
    p.updated_at = datetime.now(timezone.utc)
    p.updated_by = user.id
    if transfer:
        transfer.amount = -p.amount
        transfer.date = p.date
        transfer.updated_at = p.updated_at
        transfer.updated_by = user.id
    twin = _linked_expense(db, user.club_id, p.transfer_group_id)
    before_twin = snapshot_expense(twin) if twin else None
    twin_created = False
    twin_unlinked = False
    if data.as_club_expense is True and not twin:
        err = None
        if p.amount < 0 or p.is_writeoff:
            err = "Auslagen müssen ein positiver Betrag sein"
        elif not p.note:
            err = "Beschreibung erforderlich"
        elif p.transfer_group_id:
            err = "Buchung ist bereits mit einer anderen Buchung verknüpft"
        if err:
            db.rollback()  # drop the half-applied edits above
            raise HTTPException(400, err)
        p.transfer_group_id = str(uuid.uuid4())
        twin = ClubExpense(
            club_id=user.club_id, amount=p.amount, description=p.note, created_by=user.id,
            date=p.date, transfer_group_id=p.transfer_group_id,
            trip_id=_check_trip(db, user.club_id, data.trip_id),
        )
        db.add(twin)
        twin_created = True
    elif data.as_club_expense is False and twin and not (old_amount < 0 and p.amount < 0):
        # A contribution stays linked: it is no expense in the first place
        twin.is_deleted = True
        twin.deleted_at = p.updated_at
        twin.deleted_by = user.id
        twin.delete_reason = "Nicht mehr als Vereinsausgabe verbucht"
        p.transfer_group_id = None
        twin_unlinked = True
    if twin and not twin_unlinked:
        twin.amount = p.amount
        twin.date = p.date
        if p.note and p.amount > 0:
            twin.description = p.note
        twin.updated_at = p.updated_at
        twin.updated_by = user.id
        if "trip_id" in data.model_fields_set:
            twin.trip_id = _check_trip(db, user.club_id, data.trip_id)
        update_category(twin, "category" in data.model_fields_set, data.category)
    db.flush()
    m_obj = db.query(RegularMember).filter(RegularMember.id == p.regular_member_id).first()
    m_name = (m_obj.nickname or m_obj.name) if m_obj else f"#{p.regular_member_id}"
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="payment.update",
        entity_type="member_payment",
        entity_id=p.id,
        summary=f"Buchung {m_name} geändert: {eur(old_amount)} → {eur(p.amount)}",
        before=before_payment,
        after=snapshot_payment(p),
    )
    if transfer:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="payment.update",
            entity_type="member_payment",
            entity_id=transfer.id,
            summary=(f"Verknüpfte Buchung {_member_label(db, transfer.regular_member_id)} geändert: "
                     f"{eur(-old_amount)} → {eur(transfer.amount)}"),
            before=before_transfer,
            after=snapshot_payment(transfer),
        )
    if twin_unlinked and before_twin is not None:
        # twin variable was kept to emit its soft-delete audit entry
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="expense.delete",
            entity_type="club_expense",
            entity_id=twin.id,
            summary=f"Verknüpfte Ausgabe aufgehoben ({eur(twin.amount)})",
            before=before_twin,
            after=snapshot_expense(twin),
        )
        twin = None
    elif twin is not None:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="expense.create" if twin_created else "expense.update",
            entity_type="club_expense",
            entity_id=twin.id,
            summary=f"Verknüpfte Ausgabe ({m_name}): {eur(twin.amount)}",
            before=None if twin_created else before_twin,
            after=snapshot_expense(twin),
        )
    db.commit()
    db.refresh(p)
    logger.info("member payment updated: id=%s member=%s amount=%.2f→%.2f by user=%s",
                p.id, p.regular_member_id, old_amount, p.amount, user.id)
    if data.amount is not None and data.amount != old_amount:
        for row, sign in ((p, 1), (transfer, -1)):
            if row is None:
                continue
            old_fee = f"{sign * old_amount:.2f}".replace('.', ',')
            new_fee = f"{row.amount:.2f}".replace('.', ',')
            background_tasks.add_task(
                push_to_regular_member, db, row.regular_member_id, "✏️ Buchung geändert",
                f"Eine Buchung wurde von {old_fee}€ auf {new_fee}€ geändert.", "/#treasury:bookings",
                category="payments")
    return _payment_dict(p, expense_id=twin.id if twin is not None else None)


@router.delete("/member-payments/{pid}", status_code=204)
def delete_member_payment(pid: int, background_tasks: BackgroundTasks, reason: Optional[str] = None,
                           db: Session = Depends(get_db),
                           user: User = Depends(require_treasurer)):
    p = db.query(MemberPayment).filter(
        MemberPayment.id == pid, MemberPayment.club_id == user.club_id, MemberPayment.is_deleted == False
    ).first()
    if not p: raise HTTPException(404)
    ensure_year_open(db, user.club_id, booking_day(p))
    before_payment = snapshot_payment(p)
    transfer = _transfer_twin(db, p)
    before_transfer = snapshot_payment(transfer) if transfer else None
    p.is_deleted = True
    p.deleted_at = datetime.now(timezone.utc)
    p.deleted_by = user.id
    p.delete_reason = reason
    twin = _linked_expense(db, user.club_id, p.transfer_group_id)
    before_twin = snapshot_expense(twin) if twin else None
    if twin:
        twin.is_deleted = True
        twin.deleted_at = p.deleted_at
        twin.deleted_by = user.id
        twin.delete_reason = reason
    if transfer:
        transfer.is_deleted = True
        transfer.deleted_at = p.deleted_at
        transfer.deleted_by = user.id
        transfer.delete_reason = reason
    m_obj = db.query(RegularMember).filter(RegularMember.id == p.regular_member_id).first()
    m_name = (m_obj.nickname or m_obj.name) if m_obj else f"#{p.regular_member_id}"
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="payment.delete",
        entity_type="member_payment",
        entity_id=p.id,
        summary=f"Buchung {m_name} storniert ({eur(p.amount)})",
        before=before_payment,
        after=snapshot_payment(p),
    )
    if twin:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="expense.delete",
            entity_type="club_expense",
            entity_id=twin.id,
            summary=f"Verknüpfte Ausgabe storniert ({eur(twin.amount)})",
            before=before_twin,
            after=snapshot_expense(twin),
        )
    if transfer:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="payment.delete",
            entity_type="member_payment",
            entity_id=transfer.id,
            summary=(f"Verknüpfte Buchung {_member_label(db, transfer.regular_member_id)} storniert "
                     f"({eur(transfer.amount)})"),
            before=before_transfer,
            after=snapshot_payment(transfer),
        )
    db.commit()
    logger.info("member payment deleted: id=%s member=%s amount=%.2f by user=%s reason=%s",
                p.id, p.regular_member_id, p.amount, user.id, reason)
    for row in filter(None, (p, transfer)):
        fee = f"{row.amount:.2f}".replace('.', ',')
        background_tasks.add_task(
            push_to_regular_member, db, row.regular_member_id, "🗑️ Buchung storniert",
            f"Eine Buchung über {fee}€ wurde aus deinem Konto entfernt.", "/#treasury:bookings", category="payments")


@router.get("/member-payments")
def list_all_payments(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """All payments for the club, newest first."""
    payments = (
        db.query(MemberPayment, RegularMember)
        .join(RegularMember, RegularMember.id == MemberPayment.regular_member_id)
        .filter(MemberPayment.club_id == user.club_id, MemberPayment.is_deleted == False)
        .order_by(MemberPayment.created_at.desc())
        .all()
    )
    groups = _expense_groups(db, user.club_id)
    return [{
        "id": p.id, "regular_member_id": p.regular_member_id,
        "club_expense": bool(p.transfer_group_id and p.transfer_group_id in groups),
        "expense_id": groups.get(p.transfer_group_id),
        "member_name": m.nickname or m.name,
        "amount": p.amount, "note": p.note,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
        "date": p.date.isoformat() if p.date else None,
        "is_writeoff": bool(p.is_writeoff),
    } for p, m in payments]


# ── Guest balances ──

@router.get("/guest-balances")
def get_guest_balances(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Per-guest: total penalties capped per evening, total payments, balance."""
    return compute_guest_balances(db, user.club_id)


# ── Treasury debt timeline (balance-history graph) ──

@router.get("/treasury-debt-timeline")
def get_treasury_debt_timeline(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Chronological checkpoints of total outstanding member+guest debt across the club's whole history.

    Used as the 'virtual balance' overlay (actual cash + uncollected debt) on the treasury balance-history
    graph. Mirrors get_member_balances / get_guest_balances semantics (incl. the per-evening guest penalty
    cap), but replays every payment/penalty event chronologically instead of returning today's snapshot.
    """
    club = db.query(Club).filter(Club.id == user.club_id).first()
    s = club.settings if club else None
    guest_cap: float | None = (s.extra or {}).get("guest_penalty_cap") if s else None

    members = db.query(RegularMember).filter(RegularMember.club_id == user.club_id).all()
    if not members:
        return []
    member_ids = [m.id for m in members]
    member_by_id = {m.id: m for m in members}
    name_by_id = {m.id: (m.nickname or m.name) for m in members}
    active_non_guest_ids = {m.id for m in members if m.is_active and not m.is_guest}

    player_rows = (
        db.query(EveningPlayer.id, EveningPlayer.regular_member_id, EveningPlayer.evening_id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id.isnot(None))
        .all()
    )
    player_info: dict[int, tuple[int, int]] = {pid: (mid, eid) for pid, mid, eid in player_rows}
    all_player_ids = list(player_info.keys())

    penalty_rows = (
        db.query(PenaltyLog, Evening.date)
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .filter(
            Evening.club_id == user.club_id,
            PenaltyLog.is_deleted == False,
            or_(
                PenaltyLog.player_id.in_(all_player_ids),
                and_(PenaltyLog.player_id.is_(None), PenaltyLog.regular_member_id.in_(member_ids)),
            ),
        )
        .all()
    )
    payments = db.query(MemberPayment).filter(
        MemberPayment.club_id == user.club_id,
        MemberPayment.regular_member_id.in_(member_ids),
        MemberPayment.is_deleted == False,
    ).all()

    def _aware_utc(dt: datetime) -> datetime:
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)

    def _effective_payment_ts(p: MemberPayment) -> Optional[datetime]:
        if p.date is not None:
            return datetime(p.date.year, p.date.month, p.date.day, tzinfo=timezone.utc)
        return _aware_utc(p.created_at) if p.created_at is not None else None

    # Merge penalties (signed debt increases) and payments (debt decreases) into one chronological stream.
    combined: list[tuple] = []
    for log, evening_date in penalty_rows:
        is_absence = log.player_id is None
        if not is_absence:
            mid, eid = player_info.get(log.player_id, (None, None))
        else:
            mid, eid = log.regular_member_id, log.evening_id
        if mid is None or log.created_at is None:
            continue
        m_obj = member_by_id.get(mid)
        as_guest = bool(m_obj and was_guest(m_obj, evening_date))
        if as_guest and is_absence:
            continue
        ts = _aware_utc(log.created_at)
        # An evening entered after the turn of the year still belongs to its own year, as in the report.
        if evening_date is not None and evening_date.year < ts.year:
            ts = datetime(evening_date.year, evening_date.month, evening_date.day, tzinfo=timezone.utc)
        combined.append((ts, mid, _penalty_euro(log), eid, as_guest))
    payment_events = []
    for p in payments:
        ts = _effective_payment_ts(p)
        if ts is not None:
            payment_events.append((ts, p.regular_member_id, p.amount))
    combined.sort(key=lambda row: row[0])
    payment_events.sort(key=lambda row: row[0])

    balances: dict[int, float] = {}
    guest_evening_raw: dict[tuple[int, int], float] = {}
    total_debt = 0.0
    total_credit = 0.0
    checkpoints: list[dict] = []
    prev_rounded_debt = 0.0
    prev_rounded_credit = 0.0

    def apply_delta(mid: int, raw_delta: float, ts):
        nonlocal total_debt, total_credit, prev_rounded_debt, prev_rounded_credit
        old_bal = balances.get(mid, 0.0)
        old_debt = max(0.0, -old_bal)
        old_credit = max(0.0, old_bal)
        new_bal = old_bal + raw_delta
        balances[mid] = new_bal
        new_debt = max(0.0, -new_bal)
        new_credit = max(0.0, new_bal)
        total_debt += (new_debt - old_debt)
        if mid in active_non_guest_ids:
            total_credit += (new_credit - old_credit)
        rounded_debt = round(total_debt, 2)
        rounded_credit = round(total_credit, 2)
        if rounded_debt != prev_rounded_debt or rounded_credit != prev_rounded_credit:
            # Attribute this checkpoint to the member whose debt/credit just moved, so the
            # club-scope curves can be labeled player-specific (the change in this member's
            # debt/credit equals the change in the club total, since only one member moves per event).
            checkpoints.append({
                "ts": ts.isoformat(),
                "total_debt": rounded_debt,
                "total_credit": rounded_credit,
                "member_id": mid,
                "member_name": name_by_id.get(mid, ""),
            })
            prev_rounded_debt = rounded_debt
            prev_rounded_credit = rounded_credit

    pi, qi = 0, 0
    while pi < len(combined) or qi < len(payment_events):
        next_penalty = combined[pi] if pi < len(combined) else None
        next_payment = payment_events[qi] if qi < len(payment_events) else None
        if next_payment is None or (next_penalty is not None and next_penalty[0] <= next_payment[0]):
            ts, mid, amount, eid, as_guest = next_penalty
            if as_guest and guest_cap is not None:
                key = (mid, eid)
                old_raw = guest_evening_raw.get(key, 0.0)
                new_raw = old_raw + amount
                guest_evening_raw[key] = new_raw
                capped_delta = min(new_raw, guest_cap) - min(old_raw, guest_cap)
                apply_delta(mid, -capped_delta, ts)
            else:
                apply_delta(mid, -amount, ts)
            pi += 1
        else:
            ts, mid, amount = next_payment
            apply_delta(mid, amount, ts)
            qi += 1

    return checkpoints


# ── Guest cost transfer ──

class GuestCostTransfer(TrimmedModel):
    guest_id: int
    target_member_id: int
    amount: float
    note: Optional[str] = None


@router.post("/guest-cost-transfer", status_code=201)
def transfer_guest_costs(data: GuestCostTransfer, db: Session = Depends(get_db),
                         user: User = Depends(require_treasurer)):
    """Pass on a guest's outstanding cost to a regular member.

    Stats / PenaltyLog are untouched. Two paired MemberPayment rows are
    created: a positive credit on the guest (offsetting their debt) and a
    negative debit on the target member (taking on the cost).
    """
    if data.amount <= 0:
        raise HTTPException(400, "amount must be positive")
    if data.guest_id == data.target_member_id:
        raise HTTPException(400, "guest and target must differ")

    guest = db.query(RegularMember).filter(
        RegularMember.id == data.guest_id, RegularMember.club_id == user.club_id
    ).first()
    if not guest:
        raise HTTPException(404, "guest not found")
    if not guest.is_guest:
        raise HTTPException(400, "source must be a guest")

    target = db.query(RegularMember).filter(
        RegularMember.id == data.target_member_id, RegularMember.club_id == user.club_id
    ).first()
    if not target:
        raise HTTPException(404, "target member not found")
    if target.is_guest:
        raise HTTPException(400, "target must be a regular member")

    extra = f": {data.note}" if data.note else ""
    transfer_group_id = str(uuid.uuid4())
    guest_payment = MemberPayment(
        club_id=user.club_id,
        regular_member_id=guest.id,
        amount=data.amount,
        note=f"Übertragen auf {target.nickname or target.name}{extra}",
        created_by=user.id,
        transfer_group_id=transfer_group_id,
    )
    target_payment = MemberPayment(
        club_id=user.club_id,
        regular_member_id=target.id,
        amount=-data.amount,
        note=f"Übernommen von {guest.nickname or guest.name}{extra}",
        created_by=user.id,
        transfer_group_id=transfer_group_id,
    )
    db.add_all([guest_payment, target_payment])
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="guest_transfer.create",
        entity_type="member_payment",
        entity_id=target_payment.id,
        summary=f"Gastkosten übertragen: {guest.nickname or guest.name} → {target.nickname or target.name} ({eur(data.amount)})",
        after={"guest_payment": snapshot_payment(guest_payment), "target_payment": snapshot_payment(target_payment)},
    )
    db.commit()
    db.refresh(guest_payment)
    db.refresh(target_payment)
    logger.info("guest cost transfer: %s€ from guest=%s to member=%s by user=%s",
                data.amount, guest.id, target.id, user.id)
    return {
        "guest_payment_id": guest_payment.id,
        "target_payment_id": target_payment.id,
    }


# ── Treasury payout ──

class PayoutEntry(TrimmedModel):
    regular_member_id: int
    amount: float  # positive = amount to pay out to member (reduces their balance)


class TreasuryPayout(TrimmedModel):
    payouts: list[PayoutEntry]
    note: Optional[str] = None


@router.post("/treasury-payout", status_code=201)
def create_treasury_payout(data: TreasuryPayout, db: Session = Depends(get_db),
                            user: User = Depends(require_treasurer)):
    """Bulk payout: distribute treasury funds to members as negative payment entries."""
    entries = [e for e in data.payouts if e.amount != 0]
    if not entries:
        raise HTTPException(400, "Keine Beträge angegeben")

    member_ids = [e.regular_member_id for e in entries]
    members = db.query(RegularMember).filter(
        RegularMember.id.in_(member_ids),
        RegularMember.club_id == user.club_id,
    ).all()
    valid_ids = {m.id for m in members}
    for e in entries:
        if e.regular_member_id not in valid_ids:
            raise HTTPException(404, f"Mitglied {e.regular_member_id} nicht gefunden")

    note_text = data.note or "Auszahlung"
    payments = []
    for e in entries:
        payments.append(MemberPayment(
            club_id=user.club_id,
            regular_member_id=e.regular_member_id,
            amount=-abs(e.amount),  # negative = payout from club to member
            note=note_text,
            created_by=user.id,
        ))
    db.add_all(payments)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="payout.create",
        entity_type="member_payment",
        entity_id=payments[0].id if payments else None,
        summary=f"Auszahlung an {len(payments)} Mitglieder ({eur(sum(abs(e.amount) for e in entries))})",
        after={"count": len(payments), "note": note_text, "payments": [snapshot_payment(p) for p in payments]},
    )
    db.commit()
    logger.info("Treasury payout: %d entries, total=%.2f by admin=%d",
                len(payments), sum(abs(e.amount) for e in entries), user.id)
    return {"created": len(payments)}


# ── Club expenses ──

class ExpenseCreate(TrimmedModel):
    amount: float
    description: str
    date: Optional[str] = None  # ISO date string YYYY-MM-DD for backdating
    idempotency_key: Optional[str] = None
    trip_id: Optional[int] = None  # Kegelfahrt this expense paid for
    category: Optional[str] = None  # one of EXPENSE_CATEGORIES


class ExpenseUpdate(TrimmedModel):
    amount: Optional[float] = None
    description: Optional[str] = None
    date: Optional[str] = None  # ISO date string; empty string clears the date
    trip_id: Optional[int] = None  # sent as null clears the link; omitted leaves it
    category: Optional[str] = None  # same as trip_id


def _serialize_expense(e: ClubExpense, receipt: Optional[dict] = None) -> dict:
    return {
        "id": e.id, "amount": e.amount, "description": e.description,
        "created_at": e.created_at.isoformat() if e.created_at else None,
        "updated_at": e.updated_at.isoformat() if e.updated_at else None,
        "date": e.date.isoformat() if e.date else None,
        "linked_payment": bool(e.transfer_group_id),
        "trip_id": e.trip_id,
        "category": e.category,
        "receipt": receipt,
    }


def _expense_out(db: Session, e: ClubExpense, user: User) -> dict:
    return _serialize_expense(e, serialize_receipt(current_receipts(db, e.club_id, [e.id]).get(e.id), user))


@router.get("/expenses")
def list_expenses(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """All club expenses, newest first."""
    expenses = (
        db.query(ClubExpense)
        .filter(ClubExpense.club_id == user.club_id, ClubExpense.is_deleted == False)
        .order_by(ClubExpense.created_at.desc())
        .all()
    )
    receipts = current_receipts(db, user.club_id)
    return [_serialize_expense(e, serialize_receipt(receipts.get(e.id), user)) for e in expenses]


@router.post("/expenses", status_code=201)
def create_expense(data: ExpenseCreate, db: Session = Depends(get_db),
                   user: User = Depends(require_treasurer)):
    if data.amount == 0:
        raise HTTPException(400, "Betrag darf nicht 0 sein")
    if data.idempotency_key:
        existing = db.query(ClubExpense).filter(
            ClubExpense.club_id == user.club_id,
            ClubExpense.idempotency_key == data.idempotency_key,
        ).first()
        if existing:
            return _expense_out(db, existing, user)
    parsed_date = None
    if data.date:
        try:
            parsed_date = date_type.fromisoformat(data.date)
        except ValueError:
            raise HTTPException(400, "Ungültiges Datum")
    ensure_year_open(db, user.club_id, parsed_date)
    expense = ClubExpense(
        club_id=user.club_id,
        amount=data.amount,
        description=data.description,
        created_by=user.id,
        date=parsed_date,
        idempotency_key=data.idempotency_key,
        trip_id=_check_trip(db, user.club_id, data.trip_id),
        category=check_category(data.category, data.amount),
    )
    db.add(expense)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="expense.create",
        entity_type="club_expense",
        entity_id=expense.id,
        summary=f"Vereinsausgabe: {expense.description} ({eur(expense.amount)})",
        after=snapshot_expense(expense),
    )
    db.commit()
    db.refresh(expense)
    logger.info("club expense created: id=%s amount=%.2f by user=%s", expense.id, data.amount, user.id)
    return _expense_out(db, expense, user)


@router.patch("/expenses/{eid}")
def update_expense(eid: int, data: ExpenseUpdate, db: Session = Depends(get_db),
                   user: User = Depends(require_treasurer)):
    expense = db.query(ClubExpense).filter(
        ClubExpense.id == eid, ClubExpense.club_id == user.club_id, ClubExpense.is_deleted == False
    ).first()
    if not expense:
        raise HTTPException(404)
    ensure_year_open(db, user.club_id, booking_day(expense))
    before_exp = snapshot_expense(expense)
    old_amount = expense.amount
    if data.amount is not None:
        if data.amount == 0:
            raise HTTPException(400, "Betrag darf nicht 0 sein")
        expense.amount = data.amount
    if data.description is not None:
        if not data.description.strip():
            raise HTTPException(400, "Beschreibung darf nicht leer sein")
        expense.description = data.description.strip()
    if data.date is not None:
        if data.date == "":
            expense.date = None
        else:
            try:
                expense.date = date_type.fromisoformat(data.date)
            except ValueError:
                raise HTTPException(400, "Ungültiges Datum")
    if data.date:
        ensure_year_open(db, user.club_id, expense.date)
    if "trip_id" in data.model_fields_set:
        expense.trip_id = _check_trip(db, user.club_id, data.trip_id)
    update_category(expense, "category" in data.model_fields_set, data.category)
    expense.updated_at = datetime.now(timezone.utc)
    expense.updated_by = user.id
    twin = _linked_payment(db, user.club_id, expense.transfer_group_id)
    before_twin = snapshot_payment(twin) if twin else None
    if twin:
        twin.amount = expense.amount
        twin.date = expense.date
        if data.description is not None and expense.amount > 0:
            twin.note = expense.description
        twin.updated_at = expense.updated_at
        twin.updated_by = user.id
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="expense.update",
        entity_type="club_expense",
        entity_id=expense.id,
        summary=f"Vereinsausgabe geändert: {expense.description} ({eur(old_amount)} → {eur(expense.amount)})",
        before=before_exp,
        after=snapshot_expense(expense),
    )
    if twin is not None:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="payment.update",
            entity_type="member_payment",
            entity_id=twin.id,
            summary=f"Verknüpfte Buchung aktualisiert ({eur(twin.amount)})",
            before=before_twin,
            after=snapshot_payment(twin),
        )
    db.commit()
    db.refresh(expense)
    logger.info("club expense updated: id=%s amount=%.2f→%.2f by user=%s",
                expense.id, old_amount, expense.amount, user.id)
    return _expense_out(db, expense, user)


@router.delete("/expenses/{eid}", status_code=204)
def delete_expense(eid: int, reason: Optional[str] = None, db: Session = Depends(get_db),
                   user: User = Depends(require_treasurer)):
    expense = db.query(ClubExpense).filter(
        ClubExpense.id == eid, ClubExpense.club_id == user.club_id, ClubExpense.is_deleted == False
    ).first()
    if not expense:
        raise HTTPException(404)
    ensure_year_open(db, user.club_id, booking_day(expense))
    before_exp = snapshot_expense(expense)
    expense.is_deleted = True
    expense.deleted_at = datetime.now(timezone.utc)
    expense.deleted_by = user.id
    expense.delete_reason = reason
    twin = _linked_payment(db, user.club_id, expense.transfer_group_id)
    before_twin = snapshot_payment(twin) if twin else None
    if twin:
        twin.is_deleted = True
        twin.deleted_at = expense.deleted_at
        twin.deleted_by = user.id
        twin.delete_reason = reason
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="expense.delete",
        entity_type="club_expense",
        entity_id=expense.id,
        summary=f"Vereinsausgabe storniert: {expense.description} ({eur(expense.amount)})",
        before=before_exp,
        after=snapshot_expense(expense),
    )
    if twin:
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="payment.delete",
            entity_type="member_payment",
            entity_id=twin.id,
            summary=f"Verknüpfte Buchung storniert ({eur(twin.amount)})",
            before=before_twin,
            after=snapshot_payment(twin),
        )
    db.commit()
    logger.info("club expense deleted: id=%s amount=%.2f by user=%s reason=%s",
                expense.id, expense.amount, user.id, reason)


# ── My balance (own member) ──

@router.get("/my-balance")
def get_my_balance(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Return the current user's own balance (debt or credit)."""
    if not user.regular_member_id:
        return {"balance": None, "penalty_total": None, "payments_total": None}
    return compute_single_member_balance(db, user.club_id, user.regular_member_id)


# ── Payment requests ──

def _fmt_request(r: PaymentRequest, member_name: str) -> dict:
    return {
        "id": r.id,
        "regular_member_id": r.regular_member_id,
        "member_name": member_name,
        "amount": r.amount,
        "note": r.note,
        "status": r.status.value,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
    }


@router.get("/payment-requests")
def list_payment_requests(db: Session = Depends(get_db), user: User = Depends(require_admin_or_treasurer)):
    """All pending payment requests. An admin always sees them, only the Kassenwart answers them."""
    rows = (
        db.query(PaymentRequest, RegularMember)
        .join(RegularMember, RegularMember.id == PaymentRequest.regular_member_id)
        .filter(PaymentRequest.club_id == user.club_id,
                PaymentRequest.status == PaymentRequestStatus.pending)
        .order_by(PaymentRequest.created_at.desc())
        .all()
    )
    return [_fmt_request(r, m.nickname or m.name) for r, m in rows]


@router.get("/payment-requests/my")
def list_my_payment_requests(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Current user: own payment requests (all statuses), newest first."""
    if not user.regular_member_id:
        return []
    requests = (
        db.query(PaymentRequest)
        .filter(PaymentRequest.club_id == user.club_id,
                PaymentRequest.regular_member_id == user.regular_member_id)
        .order_by(PaymentRequest.created_at.desc())
        .limit(10)
        .all()
    )
    name = user.name
    return [_fmt_request(r, name) for r in requests]


class PaymentRequestCreate(TrimmedModel):
    amount: float
    note: Optional[str] = None


@router.post("/payment-requests", status_code=201)
def create_payment_request(data: PaymentRequestCreate,
                           background_tasks: BackgroundTasks,
                           db: Session = Depends(get_db),
                            user: User = Depends(require_club_member)):
    """Member: signal that a transfer (PayPal or bank) has been made."""
    if not user.regular_member_id:
        raise HTTPException(400, "Kein Roster-Eintrag verknüpft")
    if data.amount <= 0:
        raise HTTPException(400, "Betrag muss positiv sein")
    req = PaymentRequest(
        club_id=user.club_id,
        regular_member_id=user.regular_member_id,
        amount=round(data.amount, 2),
        note=data.note,
        status=PaymentRequestStatus.pending,
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    member = db.query(RegularMember).filter(RegularMember.id == user.regular_member_id).first()
    member_display = (member.nickname or member.name) if member else user.name
    fee = f"{req.amount:.2f}".replace('.', ',')
    background_tasks.add_task(
        push_to_club_admins,
        db,
        user.club_id,
        "💸 Neue Zahlungsanfrage",
        f"{member_display} hat {fee}€ überwiesen und wartet auf Bestätigung.",
        f"/#treasury:treasurer?rid={req.id}",
        category="payments",
        extra={
            "rid": req.id,
            "tag": f"payment-request-{req.id}",
            "actions": [
                {"action": "confirm", "title": "✅ Genehmigen"},
                {"action": "reject", "title": "❌ Ablehnen"},
            ],
        },
    )
    return _fmt_request(req, member_display)


@router.patch("/payment-requests/{rid}/confirm", status_code=200)
def confirm_payment_request(rid: int, background_tasks: BackgroundTasks,
                             db: Session = Depends(get_db),
                             user: User = Depends(require_treasurer)):
    """Admin: confirm request → creates a MemberPayment and marks request confirmed."""
    req = db.query(PaymentRequest).filter(
        PaymentRequest.id == rid, PaymentRequest.club_id == user.club_id
    ).with_for_update().first()
    if not req:
        raise HTTPException(404)
    if req.status != PaymentRequestStatus.pending:
        raise HTTPException(400, "Anfrage bereits bearbeitet")
    before_req = snapshot_payment_request(req)
    # The money moved when the member reported it, not when it was confirmed
    paid_on = club_day(req.created_at) if req.created_at else None
    if paid_on and season_closed(db, user.club_id, paid_on.year):
        paid_on = None
    payment = MemberPayment(
        club_id=user.club_id,
        regular_member_id=req.regular_member_id,
        amount=req.amount,
        note=req.note or "Überweisung",
        created_by=user.id,
        date=paid_on,
    )
    db.add(payment)
    req.status = PaymentRequestStatus.confirmed
    req.resolved_at = datetime.now(timezone.utc)
    req.resolved_by = user.id
    db.flush()
    member = db.query(RegularMember).filter(RegularMember.id == req.regular_member_id).first()
    member_name = (member.nickname or member.name) if member else ""
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="payment_request.confirm",
        entity_type="payment_request",
        entity_id=req.id,
        summary=f"Zahlungsanfrage bestätigt ({member_name}: {eur(req.amount)})",
        before=before_req,
        after=snapshot_payment_request(req),
    )
    db.commit()
    db.refresh(req)
    fee = f"{req.amount:.2f}".replace('.', ',')
    background_tasks.add_task(
        push_to_regular_member, db, req.regular_member_id, "✅ Zahlung bestätigt",
        f"{fee}€ wurden in dein Konto eingetragen.",
        f"/#treasury:bookings?memberName={member_name}", "payments")
    return _fmt_request(req, member_name)


@router.patch("/payment-requests/{rid}/reject", status_code=200)
def reject_payment_request(rid: int, background_tasks: BackgroundTasks,
                            db: Session = Depends(get_db),
                            user: User = Depends(require_treasurer)):
    """Admin: reject a payment request."""
    req = db.query(PaymentRequest).filter(
        PaymentRequest.id == rid, PaymentRequest.club_id == user.club_id
    ).with_for_update().first()
    if not req:
        raise HTTPException(404)
    if req.status != PaymentRequestStatus.pending:
        raise HTTPException(400, "Anfrage bereits bearbeitet")
    before_req = snapshot_payment_request(req)
    req.status = PaymentRequestStatus.rejected
    req.resolved_at = datetime.now(timezone.utc)
    req.resolved_by = user.id
    member = db.query(RegularMember).filter(RegularMember.id == req.regular_member_id).first()
    member_name = (member.nickname or member.name) if member else ""
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="treasury",
        action="payment_request.reject",
        entity_type="payment_request",
        entity_id=req.id,
        summary=f"Zahlungsanfrage abgelehnt ({member_name}: {eur(req.amount)})",
        before=before_req,
        after=snapshot_payment_request(req),
    )
    db.commit()
    db.refresh(req)
    background_tasks.add_task(
        push_to_regular_member, db, req.regular_member_id, "❌ Zahlung abgelehnt",
        f"Deine Zahlungsanfrage über {req.amount:.2f}€ wurde abgelehnt.",
        f"/#treasury:accounts?member={member.id}&memberName={member_name}", "payments")
    return _fmt_request(req, member_name)


@router.post("/remind-debtors", status_code=200)
def remind_debtors(background_tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """Admin: send push notification to every member with outstanding debt."""
    reminded = 0
    for row in compute_member_balances(db, user.club_id):
        balance = row["balance"]
        if balance < -0.005:
            debt_str = f"{abs(balance):.2f}".replace('.', ',')
            mid = row["regular_member_id"]
            display_name = row["nickname"] or row["name"]
            background_tasks.add_task(
                push_to_regular_member, db, mid,
                "💳 Offener Betrag",
                f"Du hast noch {debt_str}€ offen in der Vereinskasse.",
                f"/#treasury:accounts?member={mid}&memberName={display_name}",
            )
            reminded += 1
    return {"reminded_count": reminded}
