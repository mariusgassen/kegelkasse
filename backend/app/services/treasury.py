"""Canonical treasury calculations — single source of truth for balances, penalties and write-offs.

All monetary sums are accumulated with :class:`decimal.Decimal` and rounded half-up to cents
at the API boundary, avoiding floating-point drift across the treasury endpoints, reports,
season snapshots, reminders and email digests.
"""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from sqlalchemy import case, func
from sqlalchemy.orm import Session

from models.club import Club
from models.evening import Evening, EveningPlayer, RegularMember
from models.payment import MemberPayment
from models.penalty import CorrectionKind, PenaltyLog, PenaltyMode
from services.membership import was_guest

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


def to_decimal(value: object) -> Decimal:
    """Convert a numeric value (Decimal, float, int, str, None) cleanly to Decimal."""
    if value is None:
        return ZERO
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def round_money(value: object) -> float:
    """Round a monetary value half-up to 2 decimal places and return a JSON-ready float."""
    d = to_decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)
    # Normalize -0.00 to 0.0
    return 0.0 if d == ZERO else float(d)


def penalty_euro_decimal(log: PenaltyLog) -> Decimal:
    """Return the euro amount of a PenaltyLog entry as an exact Decimal."""
    mode = log.mode.value if isinstance(log.mode, PenaltyMode) else str(log.mode)
    if mode == "euro":
        return to_decimal(log.amount)
    if log.unit_amount is not None:
        return to_decimal(log.amount) * to_decimal(log.unit_amount)
    return ZERO


def penalty_euro(log: PenaltyLog) -> float:
    """Return the euro amount of a PenaltyLog entry as a cent-rounded float."""
    return round_money(penalty_euro_decimal(log))


def counted_logs(e: Evening) -> list[PenaltyLog]:
    """The penalties that belong to the evening and its year: the base of every total and ranking.

    Left out are sums carried over from before (they only count in balances) and absence fees of
    people who were guests that day, which nobody owes.
    """
    logs = [log for log in e.penalty_log if not log.is_deleted and not log.is_opening]
    if not any(log.player_id is None and log.regular_member_id is not None for log in logs):
        return logs
    roster = {m.id: m for m in e.club.regular_members}

    def owed(log: PenaltyLog) -> bool:
        m = roster.get(log.regular_member_id) if log.player_id is None else None
        return m is None or not was_guest(m, e.date)

    return [log for log in logs if owed(log)]


# SQL equivalent of penalty_euro_decimal — lets balance queries aggregate in the DB (GROUP BY)
# instead of loading every PenaltyLog row into Python.
PENALTY_EURO_SQL = case(
    (PenaltyLog.mode == "euro", PenaltyLog.amount),
    (PenaltyLog.unit_amount.isnot(None), PenaltyLog.amount * PenaltyLog.unit_amount),
    else_=0,
)


def club_guest_cap(db: Session, club_id: int) -> Optional[Decimal]:
    club = db.query(Club).filter(Club.id == club_id).first()
    s = club.settings if club else None
    raw_cap = (s.extra or {}).get("guest_penalty_cap") if s else None
    return to_decimal(raw_cap) if raw_cap is not None else None


def capped_member_penalties(
    db: Session,
    club_id: int,
    members: list[RegularMember],
    guest_penalty_cap: Optional[Decimal],
    *,
    start_date: Optional[datetime] = None,
    end_date: Optional[datetime] = None,
    without_opening: bool = False,
) -> dict[int, Decimal]:
    """Compute effective penalties per member, applying guest cap & absence exclusion per evening.

    Sums carried over from before are owed and so included, unless ``without_opening`` asks for the
    penalties of the period alone.
    """
    if not members:
        return {}
    by_id = {m.id: m for m in members}
    member_ids = list(by_id.keys())

    player_q = (
        db.query(
            EveningPlayer.regular_member_id,
            EveningPlayer.evening_id,
            Evening.date,
            func.sum(PENALTY_EURO_SQL),
        )
        .join(PenaltyLog, PenaltyLog.player_id == EveningPlayer.id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(
            Evening.club_id == club_id,
            EveningPlayer.regular_member_id.in_(member_ids),
            PenaltyLog.is_deleted == False,  # noqa: E712
        )
    )
    if start_date is not None:
        player_q = player_q.filter(Evening.date >= start_date)
    if end_date is not None:
        player_q = player_q.filter(Evening.date < end_date)
    if without_opening:
        player_q = player_q.filter(
            func.coalesce(PenaltyLog.correction_kind, "") != CorrectionKind.opening.value)
    player_rows = player_q.group_by(EveningPlayer.regular_member_id, EveningPlayer.evening_id, Evening.date).all()

    totals: dict[int, Decimal] = {}
    for mid, _eid, edate, total in player_rows:
        m = by_id[mid]
        amt = to_decimal(total)
        if guest_penalty_cap is not None and was_guest(m, edate):
            amt = min(amt, guest_penalty_cap)
        totals[mid] = totals.get(mid, ZERO) + amt

    absence_q = (
        db.query(PenaltyLog.regular_member_id, Evening.date, func.sum(PENALTY_EURO_SQL))
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .filter(
            Evening.club_id == club_id,
            PenaltyLog.player_id.is_(None),
            PenaltyLog.regular_member_id.in_(member_ids),
            PenaltyLog.is_deleted == False,  # noqa: E712
        )
    )
    if start_date is not None:
        absence_q = absence_q.filter(Evening.date >= start_date)
    if end_date is not None:
        absence_q = absence_q.filter(Evening.date < end_date)
    for mid, edate, total in absence_q.group_by(PenaltyLog.regular_member_id, Evening.date).all():
        m = by_id[mid]
        if not was_guest(m, edate):
            totals[mid] = totals.get(mid, ZERO) + to_decimal(total)

    return totals


def writeoff_by_member(
    db: Session,
    club_id: int,
    *,
    start_date: Optional[datetime] = None,
    end_date: Optional[datetime] = None,
) -> dict[int, Decimal]:
    """Sum of non-deleted write-off bookings per member.

    Write-offs count in ``payments_total`` (they settle the member's balance) but are not cash,
    so cash-on-hand math subtracts them. ``start_date``/``end_date`` restrict by ``created_at``
    exactly like the year-filtered payments sum, so both stay consistent.
    """
    q = db.query(MemberPayment.regular_member_id, func.sum(MemberPayment.amount)).filter(
        MemberPayment.club_id == club_id,
        MemberPayment.is_deleted == False,  # noqa: E712
        MemberPayment.is_writeoff == True,  # noqa: E712
    )
    if start_date is not None and end_date is not None:
        q = q.filter(MemberPayment.created_at >= start_date, MemberPayment.created_at < end_date)
    rows = q.group_by(MemberPayment.regular_member_id).all()
    return {mid: to_decimal(total) for mid, total in rows}


def compute_member_balances(
    db: Session,
    club_id: int,
    *,
    year: Optional[int] = None,
) -> list[dict]:
    """Compute canonical balances for all active non-guest members of ``club_id``.

    When ``year`` is provided, restricts penalties and payments to ``[year-01-01, (year+1)-01-01)``
    (matching season-close semantics). Always excludes soft-deleted penalties and payments.
    """
    members = (
        db.query(RegularMember)
        .filter(
            RegularMember.club_id == club_id,
            RegularMember.is_active == True,  # noqa: E712
            RegularMember.is_guest == False,  # noqa: E712
        )
        .order_by(RegularMember.name)
        .all()
    )
    if not members:
        return []

    start_date = datetime(year, 1, 1, tzinfo=timezone.utc) if year is not None else None
    end_date = datetime(year + 1, 1, 1, tzinfo=timezone.utc) if year is not None else None

    # Player penalties (non-absence), summed per member in the DB.
    player_q = (
        db.query(EveningPlayer.regular_member_id, func.sum(PENALTY_EURO_SQL))
        .join(PenaltyLog, PenaltyLog.player_id == EveningPlayer.id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(
            Evening.club_id == club_id,
            EveningPlayer.regular_member_id.isnot(None),
            PenaltyLog.is_deleted == False,  # noqa: E712
        )
    )
    if start_date is not None and end_date is not None:
        player_q = player_q.filter(Evening.date >= start_date, Evening.date < end_date)
    penalty_by_member: dict[int, Decimal] = {
        mid: to_decimal(total)
        for mid, total in player_q.group_by(EveningPlayer.regular_member_id).all()
    }

    # Absence penalties (player_id=null, regular_member_id set directly), summed per member.
    absence_q = (
        db.query(PenaltyLog.regular_member_id, func.sum(PENALTY_EURO_SQL))
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .filter(
            Evening.club_id == club_id,
            PenaltyLog.player_id.is_(None),
            PenaltyLog.regular_member_id.isnot(None),
            PenaltyLog.is_deleted == False,  # noqa: E712
        )
    )
    if start_date is not None and end_date is not None:
        absence_q = absence_q.filter(Evening.date >= start_date, Evening.date < end_date)
    absence_by_member: dict[int, Decimal] = {
        mid: to_decimal(total)
        for mid, total in absence_q.group_by(PenaltyLog.regular_member_id).all()
    }

    # Payments, summed per member (excluding soft-deleted rows).
    payments_q = db.query(MemberPayment.regular_member_id, func.sum(MemberPayment.amount)).filter(
        MemberPayment.club_id == club_id,
        MemberPayment.is_deleted == False,  # noqa: E712
    )
    if start_date is not None and end_date is not None:
        payments_q = payments_q.filter(
            MemberPayment.created_at >= start_date,
            MemberPayment.created_at < end_date,
        )
    payments_by_member: dict[int, Decimal] = {
        mid: to_decimal(total)
        for mid, total in payments_q.group_by(MemberPayment.regular_member_id).all()
    }

    # Write-offs are part of payments_total (they settle the balance); report them over the same
    # window so writeoff_total always explains its share of payments_total.
    writeoffs = writeoff_by_member(db, club_id, start_date=start_date, end_date=end_date)

    # Promoted guests keep the guest cap & absence exclusion for evenings prior to joined_at.
    joined_members = [m for m in members if m.joined_at is not None]
    capped_totals: dict[int, Decimal] = {}
    capped_ids: set[int] = set()
    if joined_members:
        guest_cap = club_guest_cap(db, club_id)
        capped_totals = capped_member_penalties(
            db, club_id, joined_members, guest_cap, start_date=start_date, end_date=end_date
        )
        capped_ids = {m.id for m in joined_members}

    result: list[dict] = []
    for m in members:
        if m.id in capped_ids:
            penalty_total = capped_totals.get(m.id, ZERO)
        else:
            penalty_total = penalty_by_member.get(m.id, ZERO) + absence_by_member.get(m.id, ZERO)
        payments_total = payments_by_member.get(m.id, ZERO)
        writeoff_total = writeoffs.get(m.id, ZERO)
        result.append(
            {
                "regular_member_id": m.id,
                "name": m.name,
                "nickname": m.nickname,
                "penalty_total": round_money(penalty_total),
                "payments_total": round_money(payments_total),
                "writeoff_total": round_money(writeoff_total),
                "balance": round_money(payments_total - penalty_total),
            }
        )
    return result


def compute_member_balance_map(db: Session, club_id: int) -> dict[int, float]:
    """Return ``{regular_member_id: balance}`` for all active non-guest members."""
    return {row["regular_member_id"]: row["balance"] for row in compute_member_balances(db, club_id)}


def compute_single_member_balance(db: Session, club_id: int, member_id: int) -> dict:
    """Compute canonical balance summary for one regular member.

    Guests go through :func:`compute_guest_balances` so the per-evening cap and the absence rule
    match ``/guest-balances`` exactly (digest, ``/my-balance`` and treasury list agree).
    """
    member = (
        db.query(RegularMember)
        .filter(RegularMember.id == member_id, RegularMember.club_id == club_id)
        .first()
    )
    if member is not None and member.is_guest and member.is_active:
        for row in compute_guest_balances(db, club_id):
            if row["regular_member_id"] == member_id:
                return {k: row[k] for k in (
                    "regular_member_id", "penalty_total", "payments_total", "writeoff_total", "balance")}
        return {
            "regular_member_id": member_id,
            "penalty_total": 0.0,
            "payments_total": 0.0,
            "writeoff_total": 0.0,
            "balance": 0.0,
        }

    if member is not None and member.joined_at is not None:
        guest_cap = club_guest_cap(db, club_id)
        penalty_total = capped_member_penalties(db, club_id, [member], guest_cap).get(member_id, ZERO)
    else:
        player_penalty = (
            db.query(func.sum(PENALTY_EURO_SQL))
            .select_from(PenaltyLog)
            .join(EveningPlayer, EveningPlayer.id == PenaltyLog.player_id)
            .join(Evening, Evening.id == EveningPlayer.evening_id)
            .filter(
                Evening.club_id == club_id,
                EveningPlayer.regular_member_id == member_id,
                PenaltyLog.is_deleted == False,  # noqa: E712
            )
            .scalar()
        )
        absence_penalty = (
            db.query(func.sum(PENALTY_EURO_SQL))
            .select_from(PenaltyLog)
            .join(Evening, Evening.id == PenaltyLog.evening_id)
            .filter(
                Evening.club_id == club_id,
                PenaltyLog.player_id.is_(None),
                PenaltyLog.regular_member_id == member_id,
                PenaltyLog.is_deleted == False,  # noqa: E712
            )
            .scalar()
        )
        penalty_total = to_decimal(player_penalty) + to_decimal(absence_penalty)
    payments_sum = (
        db.query(func.sum(MemberPayment.amount))
        .filter(
            MemberPayment.club_id == club_id,
            MemberPayment.regular_member_id == member_id,
            MemberPayment.is_deleted == False,  # noqa: E712
        )
        .scalar()
    )
    writeoff_sum = (
        db.query(func.sum(MemberPayment.amount))
        .filter(
            MemberPayment.club_id == club_id,
            MemberPayment.regular_member_id == member_id,
            MemberPayment.is_deleted == False,  # noqa: E712
            MemberPayment.is_writeoff == True,  # noqa: E712
        )
        .scalar()
    )

    payments_total = to_decimal(payments_sum)
    writeoff_total = to_decimal(writeoff_sum)
    return {
        "regular_member_id": member_id,
        "penalty_total": round_money(penalty_total),
        "payments_total": round_money(payments_total),
        "writeoff_total": round_money(writeoff_total),
        "balance": round_money(payments_total - penalty_total),
    }


def compute_guest_balances(db: Session, club_id: int) -> list[dict]:
    """Compute canonical per-guest balances with per-evening cap (applied from exit on)."""
    guest_penalty_cap = club_guest_cap(db, club_id)

    guests = (
        db.query(RegularMember)
        .filter(
            RegularMember.club_id == club_id,
            RegularMember.is_active == True,  # noqa: E712
            RegularMember.is_guest == True,  # noqa: E712
        )
        .order_by(RegularMember.name)
        .all()
    )
    if not guests:
        return []

    guest_ids = [g.id for g in guests]
    penalty_by_member = capped_member_penalties(db, club_id, guests, guest_penalty_cap)

    payments_by_member: dict[int, Decimal] = {
        mid: to_decimal(total)
        for mid, total in (
            db.query(MemberPayment.regular_member_id, func.sum(MemberPayment.amount))
            .filter(
                MemberPayment.club_id == club_id,
                MemberPayment.regular_member_id.in_(guest_ids),
                MemberPayment.is_deleted == False,  # noqa: E712
            )
            .group_by(MemberPayment.regular_member_id)
            .all()
        )
    }

    writeoffs = writeoff_by_member(db, club_id)

    result: list[dict] = []
    for g in guests:
        penalty_total = penalty_by_member.get(g.id, ZERO)
        payments_total = payments_by_member.get(g.id, ZERO)
        if round_money(penalty_total) == 0.0 and round_money(payments_total) == 0.0:
            continue
        result.append(
            {
                "regular_member_id": g.id,
                "name": g.name,
                "nickname": g.nickname,
                "penalty_total": round_money(penalty_total),
                "payments_total": round_money(payments_total),
                "writeoff_total": round_money(writeoffs.get(g.id, ZERO)),
                "balance": round_money(payments_total - penalty_total),
            }
        )
    return result
