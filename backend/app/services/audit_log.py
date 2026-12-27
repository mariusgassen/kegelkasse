"""Append-only admin audit log recording and snapshot helpers (R6)."""
from __future__ import annotations

import enum
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any, Optional

from sqlalchemy.orm import Session

from models.audit import AuditLog
from models.club import Club, ClubPin, ClubSettings
from models.evening import ClubTeam, RegularMember
from models.game import GameTemplate
from models.payment import ClubExpense, MemberPayment, PaymentRequest
from models.penalty import PenaltyLog, PenaltyType
from models.user import User


def _json_safe(val: Any) -> Any:
    """Convert ORM/Python types (Decimal, date, datetime, Enum) into JSON-serializable values."""
    if val is None:
        return None
    if isinstance(val, enum.Enum):
        return val.value
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (datetime, date)):
        return val.isoformat()
    if isinstance(val, dict):
        return {str(k): _json_safe(v) for k, v in val.items()}
    if isinstance(val, (list, tuple)):
        return [_json_safe(v) for v in val]
    return val


def eur(amount: float) -> str:
    """Format a monetary amount in German comma-decimal style without touching surrounding text."""
    return f"{amount:.2f}".replace(".", ",") + " €"


def signed_eur(amount: float) -> str:
    return f"{amount:+.2f}".replace(".", ",") + " €"


def actor_display_name(db: Session, user: Optional[User]) -> str:
    """Resolve frozen display name (nickname or name) for an acting user."""
    if user is None:
        return "System"
    if user.regular_member_id:
        m = db.query(RegularMember).filter(RegularMember.id == user.regular_member_id).first()
        if m:
            return m.nickname or m.name
    return user.name


def record_audit(
    db: Session,
    *,
    club_id: Optional[int],
    user: Optional[User],
    category: str,
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    summary: str,
    before: Optional[dict[str, Any]] = None,
    after: Optional[dict[str, Any]] = None,
    skip_noop: bool = True,
    actor_name: Optional[str] = None,
) -> Optional[AuditLog]:
    """Append an immutable entry to ``audit_log`` (must be committed with the caller's transaction)."""
    if club_id is None:
        return None
    safe_before = _json_safe(before) if before is not None else None
    safe_after = _json_safe(after) if after is not None else None
    if skip_noop and safe_before is not None and safe_after is not None and safe_before == safe_after:
        return None
    entry = AuditLog(
        club_id=club_id,
        actor_user_id=user.id if user else None,
        actor_name=actor_name or actor_display_name(db, user),
        category=category,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        summary=summary,
        before_data=safe_before,
        after_data=safe_after,
    )
    db.add(entry)
    return entry


# ── Snapshot builders (strip secrets & sensitive PII) ────────────────────────

def snapshot_payment(p: MemberPayment) -> dict[str, Any]:
    return {
        "id": p.id,
        "regular_member_id": p.regular_member_id,
        "amount": float(p.amount) if p.amount is not None else None,
        "note": p.note,
        "date": p.date.isoformat() if p.date else None,
        "is_writeoff": bool(p.is_writeoff),
        "is_deleted": bool(p.is_deleted),
        "delete_reason": p.delete_reason,
        "transfer_group_id": p.transfer_group_id,
    }


def snapshot_expense(e: ClubExpense) -> dict[str, Any]:
    return {
        "id": e.id,
        "amount": float(e.amount) if e.amount is not None else None,
        "description": e.description,
        "category": e.category,
        "date": e.date.isoformat() if e.date else None,
        "trip_id": e.trip_id,
        "is_deleted": bool(e.is_deleted),
        "delete_reason": e.delete_reason,
        "transfer_group_id": e.transfer_group_id,
    }


def snapshot_payment_request(r: PaymentRequest) -> dict[str, Any]:
    return {
        "id": r.id,
        "regular_member_id": r.regular_member_id,
        "amount": float(r.amount) if r.amount is not None else None,
        "note": r.note,
        "status": r.status.value if hasattr(r.status, "value") else str(r.status),
    }


def snapshot_penalty(l: PenaltyLog) -> dict[str, Any]:
    return {
        "id": l.id,
        "evening_id": l.evening_id,
        "player_id": l.player_id,
        "regular_member_id": l.regular_member_id,
        "player_name": l.player_name,
        "penalty_type_name": l.penalty_type_name,
        "icon": l.icon,
        "amount": float(l.amount) if l.amount is not None else None,
        "mode": l.mode.value if hasattr(l.mode, "value") else str(l.mode),
        "unit_amount": float(l.unit_amount) if l.unit_amount is not None else None,
        "game_id": l.game_id,
        "booked_at": datetime.fromtimestamp(l.client_timestamp / 1000, UTC).isoformat(),
        "is_deleted": bool(l.is_deleted),
    }


def snapshot_club_settings(club: Optional[Club], s: Optional[ClubSettings]) -> dict[str, Any]:
    extra = (s.extra or {}) if s else {}
    return {
        "club_name": club.name if club else None,
        "home_venue": s.home_venue if s else None,
        "logo_url": s.logo_url if s else None,
        "primary_color": s.primary_color if s else None,
        "secondary_color": s.secondary_color if s else None,
        "bg_color": extra.get("bg_color"),
        "map_style": extra.get("map_style"),
        "guest_penalty_cap": extra.get("guest_penalty_cap"),
        "paypal_me": extra.get("paypal_me"),
        "bank_iban": extra.get("bank_iban"),
        "bank_account_holder": extra.get("bank_account_holder"),
        "no_cancel_fee": extra.get("no_cancel_fee"),
        "pin_penalty": extra.get("pin_penalty"),
        "default_evening_time": extra.get("default_evening_time"),
        "throw_tracking_enabled": extra.get("throw_tracking_enabled", True),
        "king_tips_enabled": extra.get("king_tips_enabled", False),
        "audio_callouts_enabled": extra.get("audio_callouts_enabled", True),
        "capture_hold_seconds": extra.get("capture_hold_seconds"),
        "public_schedule_enabled": extra.get("public_schedule_enabled", False),
    }


def snapshot_penalty_type(pt: PenaltyType) -> dict[str, Any]:
    return {
        "id": pt.id,
        "name": pt.name,
        "icon": pt.icon,
        "default_amount": float(pt.default_amount) if pt.default_amount is not None else None,
        "sound_key": pt.sound_key,
        "is_correction": bool(pt.is_correction),
        "is_active": bool(pt.is_active),
    }


def snapshot_game_template(gt: GameTemplate) -> dict[str, Any]:
    return {
        "id": gt.id,
        "name": gt.name,
        "description": gt.description,
        "winner_type": gt.winner_type.value if hasattr(gt.winner_type, "value") else str(gt.winner_type),
        "turn_mode": gt.turn_mode,
        "is_opener": bool(gt.is_opener),
        "is_president_game": bool(gt.is_president_game),
        "default_loser_penalty": float(gt.default_loser_penalty) if gt.default_loser_penalty is not None else 0.0,
        "per_point_penalty": float(gt.per_point_penalty) if gt.per_point_penalty is not None else 0.0,
        "manual_penalties": bool(gt.manual_penalties),
        "sort_order": gt.sort_order,
        "is_active": bool(gt.is_active),
    }


def snapshot_club_team(team: ClubTeam) -> dict[str, Any]:
    return {
        "id": team.id,
        "name": team.name,
        "sort_order": team.sort_order,
        "is_active": bool(team.is_active),
    }


def snapshot_club_pin(pin: ClubPin) -> dict[str, Any]:
    return {
        "id": pin.id,
        "name": pin.name,
        "icon": pin.icon,
        "holder_regular_member_id": pin.holder_regular_member_id,
        "holder_name": pin.holder_name,
        "is_president_pin": bool(getattr(pin, "is_president_pin", False)),
        "description": pin.description,
        "past_holders": [{"name": h.name, "from": h.start and h.start.isoformat(), "to": h.end and h.end.isoformat()}
                         for h in pin.past_holders],
    }


def snapshot_regular_member(m: RegularMember) -> dict[str, Any]:
    return {
        "id": m.id,
        "name": m.name,
        "nickname": m.nickname,
        "is_guest": bool(m.is_guest),
        "is_active": bool(m.is_active),
        "deactivated_at": m.deactivated_at.isoformat() if m.deactivated_at else None,
        "joined_at": m.joined_at.isoformat() if m.joined_at else None,
        "past_memberships": m.past_memberships or [],
        "email_set": bool(m.email),
        "birth_date_set": bool(getattr(m, "birth_date", None)),
        "birthday_opt_out": bool(getattr(m, "birthday_opt_out", False)),
    }
