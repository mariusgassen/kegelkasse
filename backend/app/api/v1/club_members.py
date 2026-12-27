"""Club members — app users, roster (Stammspieler), roles, invites, merges.

Split out of ``club.py``; same ``/club`` URL prefix so every endpoint path is unchanged.
"""
import logging
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ConfigDict, Field
from core.schemas import TrimmedModel
from sqlalchemy import or_, func
from sqlalchemy.orm import Session

from api.deps import (
    ensure_club_retains_admin,
    require_club_member,
    require_treasurer,
    require_club_admin,
)
from core.clubtime import wall_now
from core.database import get_db
from core.email import normalize_contact_email, set_person_email
from models.bowling import BowlingScore
from models.club import ClubPin, ClubPinHolder
from models.committee import TripRsvp
from models.evening import RegularMember, EveningPlayer, Evening
from models.payment import MemberPayment, PaymentRequest
from models.penalty import PenaltyLog
from models.schedule import MemberRsvp, ScheduledEveningGuest
from models.user import User, UserRole, InviteToken, CLUB_ASSIGNABLE_ROLES, normalize_roles
from services.audit_log import eur, record_audit, snapshot_payment, snapshot_regular_member
from services.membership import memberships, set_memberships
from services.pins import hand_over
from services.treasury import compute_single_member_balance

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/club", tags=["club"])


@router.get("/members")
def get_members(include_inactive: bool = False, db: Session = Depends(get_db),
                user: User = Depends(require_club_member)):
    all_club_users = db.query(User).filter(User.club_id == user.club_id).all()
    dirty = False
    for u in all_club_users:
        if not u.is_active and u.roles != [UserRole.member.value]:
            u.set_roles([UserRole.member])
            dirty = True
    if dirty:
        db.commit()

    q = db.query(User).filter(User.club_id == user.club_id)
    if not include_inactive:
        q = q.filter(User.is_active == True)
    users = q.order_by(User.name).all()
    return [{"id": u.id, "name": u.name, "role": u.primary_role.value,
             "roles": sorted(list(u.all_roles)),
             "regular_member_id": u.regular_member_id, "is_active": u.is_active,
             "avatar": u.avatar, "username": u.username} for u in users]


class ClubMemberRolesUpdate(TrimmedModel):
    roles: list[str]


def _set_club_member_roles(db: Session, actor: User, member_id: int, requested_roles: list[str]) -> dict:
    target = db.query(User).filter(User.id == member_id, User.club_id == actor.club_id).first()
    if not target:
        raise HTTPException(404)
    if not target.is_active:
        raise HTTPException(400, "Cannot modify roles of an inactive user")
    if target.is_superadmin and not actor.is_superadmin:
        raise HTTPException(403, "Cannot modify operator roles")

    valid_roles = {r.value for r in UserRole}
    club_assignable = {r.value for r in CLUB_ASSIGNABLE_ROLES}
    platform_roles = valid_roles - club_assignable
    for r in requested_roles:
        if r not in valid_roles:
            raise HTTPException(400, "Invalid role")
    if not actor.is_superadmin:
        existing_platform = target.all_roles & platform_roles
        requested_platform = set(requested_roles) & platform_roles
        if requested_platform != existing_platform:
            raise HTTPException(403, "Only the operator can assign platform roles")

    normalized = normalize_roles(requested_roles)
    ensure_club_retains_admin(db, target, new_roles=normalized)
    before_roles = sorted(list(target.all_roles))
    target.roles = normalized
    record_audit(
        db,
        club_id=actor.club_id,
        user=actor,
        category="member",
        action="member.roles_update",
        entity_type="user",
        entity_id=target.id,
        summary=f"Rollen für {target.name}: {', '.join(sorted(list(target.all_roles)))}",
        before={"roles": before_roles},
        after={"roles": sorted(list(target.all_roles))},
    )
    db.commit()
    db.refresh(target)
    logger.info("Member roles updated: user=%d new_roles=%r by admin=%d", member_id, target.roles, actor.id)
    return {
        "ok": True,
        "id": target.id,
        "role": target.primary_role.value,
        "roles": sorted(list(target.all_roles)),
    }


@router.patch("/members/{member_id}/role")
def update_member_role(member_id: int, role: str, db: Session = Depends(get_db),
                       user: User = Depends(require_club_admin)):
    """Admin only: promote or demote club members (single-role convenience endpoint)."""
    return _set_club_member_roles(db, user, member_id, [role])


@router.patch("/members/{member_id}/roles")
def update_member_roles(member_id: int, data: ClubMemberRolesUpdate, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    """Admin only: set all club roles for a club member."""
    return _set_club_member_roles(db, user, member_id, data.roles)


@router.delete("/members/{member_id}")
def deactivate_member(member_id: int, db: Session = Depends(get_db),
                      user: User = Depends(require_club_admin)):
    """Admin only: soft-delete a club member (preserves stats)."""
    target = db.query(User).filter(User.id == member_id, User.club_id == user.club_id).first()
    if not target: raise HTTPException(404)
    if target.is_superadmin:
        raise HTTPException(403, "Cannot deactivate the operator")
    if target.id == user.id:
        raise HTTPException(400, "Verwende 'Konto löschen' im eigenen Profil")
    ensure_club_retains_admin(db, target, will_be_active=False)
    before_user = {"is_active": bool(target.is_active), "roles": sorted(list(target.all_roles))}
    target.is_active = False
    target.set_roles([UserRole.member])
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="user.deactivate",
        entity_type="user",
        entity_id=target.id,
        summary=f"Benutzerkonto deaktiviert: {target.name}",
        before=before_user,
        after={"is_active": False, "roles": sorted(list(target.all_roles))},
    )
    db.commit()
    # Drop the sessions too, so a later reactivation doesn't silently revive a
    # refresh token that has been sitting on an old device for months.
    from core.refresh import revoke_all_for_user
    revoke_all_for_user(db, target.id)
    logger.info("Member deactivated: user=%d by admin=%d", member_id, user.id)
    return {"ok": True}


@router.patch("/members/{member_id}/reactivate")
def reactivate_member(member_id: int, db: Session = Depends(get_db),
                      user: User = Depends(require_club_admin)):
    """Admin only: reactivate a previously deactivated member."""
    target = db.query(User).filter(User.id == member_id, User.club_id == user.club_id).first()
    if not target: raise HTTPException(404)
    before_active = bool(target.is_active)
    target.is_active = True
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="user.reactivate",
        entity_type="user",
        entity_id=target.id,
        summary=f"Benutzerkonto reaktiviert: {target.name}",
        before={"is_active": before_active},
        after={"is_active": True},
    )
    db.commit()
    return {"ok": True}


class LinkRosterRequest(TrimmedModel):
    regular_member_id: Optional[int] = None


@router.patch("/members/{member_id}/link")
def link_user_to_roster(member_id: int, data: LinkRosterRequest, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    """Admin only: link or unlink a user account to a roster (RegularMember) entry."""
    target = db.query(User).filter(User.id == member_id, User.club_id == user.club_id).first()
    if not target: raise HTTPException(404)
    if data.regular_member_id is not None:
        member = db.query(RegularMember).filter(
            RegularMember.id == data.regular_member_id,
            RegularMember.club_id == user.club_id
        ).first()
        if not member: raise HTTPException(404, "Roster-Eintrag nicht gefunden")
    before_rm_id = target.regular_member_id
    target.regular_member_id = data.regular_member_id
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="user.link_roster",
        entity_type="user",
        entity_id=target.id,
        summary=f"Kontoverknüpfung {target.name}: Roster #{data.regular_member_id}",
        before={"regular_member_id": before_rm_id},
        after={"regular_member_id": target.regular_member_id},
    )
    db.commit()
    return {"ok": True}


# ── Regular members (Stammspieler) ──

def _linked_users_by_member_id(db: Session, club_id: int | None) -> dict[int, User]:
    if not club_id:
        return {}
    users = db.query(User).filter(User.club_id == club_id).all()
    by_rm: dict[int, User] = {}
    for u in users:
        if u.regular_member_id is not None:
            by_rm[u.regular_member_id] = u
    return by_rm


def _member_dict(
    m: RegularMember,
    avatar: str | None = None,
    evening_count: int = 0,
    linked_user: User | None = None,
    include_email: bool = False,
    include_private: bool = False,
) -> dict:
    is_active_member = bool(m.is_active) and m.deactivated_at is None
    u_roles = linked_user.all_roles if (linked_user and linked_user.is_active and is_active_member) else set()
    resolved_avatar = avatar if avatar is not None else (linked_user.avatar if linked_user else None)
    # The person's address is for club admins only; full birth_date (year) & opt-out are private to admin/self
    contact = {"email": m.email} if include_email else {}
    private_fields = (
        {
            "birth_date": m.birth_date.isoformat() if m.birth_date else None,
            "birthday_opt_out": bool(m.birthday_opt_out),
        }
        if include_private
        else {}
    )
    return {
        **contact,
        **private_fields,
        "id": m.id, "name": m.name, "nickname": m.nickname,
        "is_guest": m.is_guest, "is_active": m.is_active,
        "is_committee": UserRole.committee.value in u_roles,
        "is_auditor": UserRole.auditor.value in u_roles,
        "is_zeugwart": UserRole.zeugwart.value in u_roles,
        "is_treasurer": UserRole.treasurer.value in u_roles,
        "roles": sorted(u_roles) if (linked_user and linked_user.is_active and is_active_member) else [],
        "avatar": resolved_avatar,
        "deactivated_at": m.deactivated_at.isoformat() if m.deactivated_at else None,
        "joined_at": m.joined_at.isoformat() if m.joined_at else None,
        "memberships": memberships(m),
        "evening_count": evening_count,
    }


@router.get("/regular-members")
def list_regular_members(include_inactive: bool = False, db: Session = Depends(get_db),
                         user: User = Depends(require_club_member)):
    evening_subq = (
        db.query(
            EveningPlayer.regular_member_id.label("mid"),
            func.count(func.distinct(EveningPlayer.evening_id)).label("count"),
        )
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id.isnot(None))
        .group_by(EveningPlayer.regular_member_id)
        .subquery()
    )

    q = (db.query(RegularMember, User.avatar, func.coalesce(evening_subq.c.count, 0))
         .outerjoin(User, User.id == RegularMember.user_id)
         .outerjoin(evening_subq, evening_subq.c.mid == RegularMember.id)
         .filter(RegularMember.club_id == user.club_id))
    if not include_inactive:
        q = q.filter(RegularMember.is_active == True)
    rows = q.order_by(RegularMember.name).all()
    by_rm = _linked_users_by_member_id(db, user.club_id)
    by_uid = {u.id: u for u in db.query(User).filter(User.club_id == user.club_id).all()} if user.club_id else {}
    is_admin_user = user.has_role(UserRole.admin)
    return [
        _member_dict(
            m,
            avatar,
            int(count or 0),
            linked_user=by_rm.get(m.id) or (by_uid.get(m.user_id) if m.user_id else None),
            include_email=is_admin_user,
            include_private=is_admin_user or (user.regular_member_id == m.id),
        )
        for m, avatar, count in rows
    ]


class MembershipSpell(TrimmedModel):
    model_config = ConfigDict(populate_by_name=True)
    start: Optional[date] = Field(None, alias="from")  # empty: since before the app
    end: Optional[date] = Field(None, alias="to")  # first day no longer a member; empty: still one


class RegularMemberCreate(TrimmedModel):
    name: str
    nickname: Optional[str] = None
    is_guest: bool = False
    # Admin-only; omitted = unchanged, empty = remove
    email: Optional[str] = None
    # Admin-only; ISO date/datetime when a promoted guest joined (empty = clear)
    joined_at: Optional[str] = None
    # Admin-only here (members edit their own via /auth/profile); ISO date YYYY-MM-DD (empty = clear)
    birth_date: Optional[str] = None
    birthday_opt_out: Optional[bool] = None
    # Admin-only, on update; all known spells in order, corrected; cannot add one
    memberships: Optional[list[MembershipSpell]] = Field(None, max_length=20)


def _parse_optional_dt(raw: str) -> datetime:
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        raise HTTPException(400, "Ungültiges Datum")
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _parse_optional_date(raw: str) -> date:
    try:
        d = date.fromisoformat(raw)
    except ValueError:
        raise HTTPException(400, "Ungültiges Datum")
    if d < date(1900, 1, 1) or d > wall_now().date():
        raise HTTPException(400, "Ungültiges Geburtsdatum")
    return d


def _apply_email(db: Session, m: RegularMember, data: RegularMemberCreate, user: User,
                 linked_user: User | None = None) -> None:
    """Set the person's address when an admin sent one; everybody else's value is ignored."""
    if "email" not in data.model_fields_set or not user.has_role(UserRole.admin):
        return
    try:
        set_person_email(db, normalize_contact_email(data.email), member=m, user=linked_user)
    except ValueError as exc:
        raise HTTPException(400, "E-Mail wird bereits verwendet" if "use" in str(exc) else "Invalid email address")


@router.post("/regular-members")
def create_regular_member(data: RegularMemberCreate, db: Session = Depends(get_db),
                          user: User = Depends(require_club_member)):
    is_admin_user = user.has_role(UserRole.admin)
    m = RegularMember(club_id=user.club_id, name=data.name,
                      nickname=data.nickname, is_guest=data.is_guest)
    _apply_email(db, m, data, user)
    if is_admin_user:
        if "joined_at" in data.model_fields_set:
            m.joined_at = _parse_optional_dt(data.joined_at) if data.joined_at else None
        if "birth_date" in data.model_fields_set:
            m.birth_date = _parse_optional_date(data.birth_date) if data.birth_date else None
        if "birthday_opt_out" in data.model_fields_set and data.birthday_opt_out is not None:
            m.birthday_opt_out = bool(data.birthday_opt_out)
    db.add(m)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.create",
        entity_type="regular_member",
        entity_id=m.id,
        summary=f"{'Gast' if m.is_guest else 'Stammspieler'} angelegt: {m.nickname or m.name}",
        after=snapshot_regular_member(m),
    )
    db.commit()
    db.refresh(m)
    return _member_dict(m, include_email=is_admin_user, include_private=is_admin_user)


@router.put("/regular-members/{mid}")
def update_regular_member(mid: int, data: RegularMemberCreate, db: Session = Depends(get_db),
                          user: User = Depends(require_club_member)):
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    before_m = snapshot_regular_member(m)
    before_email = m.email
    m.name = data.name
    m.nickname = data.nickname
    m.is_guest = data.is_guest
    by_rm = _linked_users_by_member_id(db, user.club_id)
    _apply_email(db, m, data, user, by_rm.get(m.id))
    before_birth_date = m.birth_date
    is_admin_user = user.has_role(UserRole.admin)
    if is_admin_user:
        if data.memberships is not None:
            try:
                set_memberships(m, [(s.start, s.end) for s in data.memberships])
            except ValueError as exc:
                raise HTTPException(400, str(exc))
        if "joined_at" in data.model_fields_set:
            m.joined_at = _parse_optional_dt(data.joined_at) if data.joined_at else None
        if "birth_date" in data.model_fields_set:
            m.birth_date = _parse_optional_date(data.birth_date) if data.birth_date else None
        if "birthday_opt_out" in data.model_fields_set and data.birthday_opt_out is not None:
            m.birthday_opt_out = bool(data.birthday_opt_out)
    db.flush()
    email_changed = m.email != before_email
    birth_date_changed = m.birth_date != before_birth_date
    after_m = snapshot_regular_member(m)
    if email_changed:
        after_m["email_changed"] = True
    if birth_date_changed:
        after_m["birth_date_changed"] = True
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.update",
        entity_type="regular_member",
        entity_id=m.id,
        summary=f"Mitglied bearbeitet: {m.nickname or m.name}",
        before=before_m,
        after=after_m,
        skip_noop=not (email_changed or birth_date_changed),
    )
    db.commit()
    count = (
        db.query(func.count(func.distinct(EveningPlayer.evening_id)))
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id == mid)
        .scalar()
    ) or 0
    return _member_dict(m, evening_count=int(count), linked_user=by_rm.get(m.id),
                        include_email=is_admin_user,
                        include_private=is_admin_user or (user.regular_member_id == m.id))


class DeactivateRegularMemberBody(TrimmedModel):
    deactivated_at: Optional[str] = None  # ISO date/datetime string — lets an admin backdate to the real departure date


@router.patch("/regular-members/{mid}/deactivate")
def deactivate_regular_member(mid: int, data: Optional[DeactivateRegularMemberBody] = None,
                              db: Session = Depends(get_db),
                              user: User = Depends(require_club_admin)):
    """Admin only: mark a regular member as having left, ahead of the final removal decision.

    Excludes them from future-evening logic (absence penalties, RSVP prompts/reminders) and
    locks their login, but — unlike `delete_regular_member` — leaves `is_guest`/`is_active`
    untouched, so their balance stays visible in the treasury until settled. Reversible via
    the existing reactivate endpoint.

    `deactivated_at` defaults to now, but can be backdated to when the member actually left —
    `purge_penalties_since_deactivation` and the future-evening exclusions below key off this
    date, so backdating it retroactively covers evenings between the real departure and today.
    """
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    if m.is_guest:
        raise HTTPException(400, "Gäste sind bereits von künftigen Abenden ausgeschlossen")
    if m.deactivated_at:
        raise HTTPException(400, "Mitglied ist bereits deaktiviert")
    deactivated_at = datetime.now(timezone.utc)
    if data and data.deactivated_at:
        deactivated_at = _parse_optional_dt(data.deactivated_at)
    linked_user = db.query(User).filter(User.regular_member_id == mid, User.club_id == user.club_id).first()
    if linked_user:
        ensure_club_retains_admin(db, linked_user, will_be_active=False)
    before_m = snapshot_regular_member(m)
    m.deactivated_at = deactivated_at
    if linked_user:
        linked_user.is_active = False
        linked_user.set_roles([UserRole.member])
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.deactivate",
        entity_type="regular_member",
        entity_id=m.id,
        summary=f"Mitglied deaktiviert: {m.nickname or m.name}",
        before=before_m,
        after=snapshot_regular_member(m),
    )
    db.commit()
    db.refresh(m)
    if linked_user:
        from core.refresh import revoke_all_for_user
        revoke_all_for_user(db, linked_user.id)
    logger.info("Regular member deactivated: member=%d by admin=%d", mid, user.id)
    count = (
        db.query(func.count(func.distinct(EveningPlayer.evening_id)))
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id == mid)
        .scalar()
    ) or 0
    return _member_dict(m, evening_count=int(count))


@router.post("/regular-members/{mid}/purge-penalties-since-deactivation")
def purge_penalties_since_deactivation(mid: int, db: Session = Depends(get_db),
                                       user: User = Depends(require_club_admin)):
    """Admin only: soft-delete penalties logged for evenings after this member's deactivation
    date — cleans up entries mistakenly booked for someone who had already left, before the
    final removal from the roster.
    """
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    if not m.deactivated_at:
        raise HTTPException(400, "Mitglied ist nicht deaktiviert")
    rows = (
        db.query(PenaltyLog)
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .outerjoin(EveningPlayer, EveningPlayer.id == PenaltyLog.player_id)
        .filter(
            Evening.club_id == user.club_id,
            Evening.date > m.deactivated_at,
            PenaltyLog.is_deleted == False,
            or_(EveningPlayer.regular_member_id == mid, PenaltyLog.regular_member_id == mid),
        )
        .all()
    )
    for row in rows:
        row.is_deleted = True
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="penalty",
        action="penalty.purge",
        entity_type="regular_member",
        entity_id=m.id,
        summary=f"{len(rows)} Strafen seit Deaktivierung für {m.nickname or m.name} bereinigt",
        after={"removed": len(rows), "member_id": m.id},
    )
    db.commit()
    logger.info("Purged %d penalt(y/ies) since deactivation: member=%d by admin=%d", len(rows), mid, user.id)
    return {"ok": True, "removed": len(rows)}


@router.delete("/regular-members/{mid}")
def delete_regular_member(mid: int, left_on: Optional[date] = None, db: Session = Depends(get_db),
                          user: User = Depends(require_club_admin)):
    linked_user = _remove_member(db, mid, left_on, user)
    db.commit()
    if linked_user:
        from core.refresh import revoke_all_for_user
        revoke_all_for_user(db, linked_user.id)
    logger.info("Regular member removed from club: member=%d by admin=%d", mid, user.id)
    return {"ok": True}


def _remove_member(db: Session, mid: int, left_on: Optional[date], user: User) -> Optional[User]:
    """Turn a member into a guest without committing. Returns their app account, whose sessions must end."""
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    if m.is_guest:
        # Guests stay part of the club history (evening participation, stats) — never deletable
        raise HTTPException(400, "Gäste können nicht entfernt werden — sie bleiben Teil der Vereinshistorie")
    linked_user = db.query(User).filter(User.regular_member_id == mid, User.club_id == user.club_id).first()
    if linked_user:
        ensure_club_retains_admin(db, linked_user, will_be_active=False)
    # Regular member leaving — convert to guest so they can still play, block login, clear pins
    before_m = snapshot_regular_member(m)
    m.is_guest = True
    if m.deactivated_at is None:
        # Exit date: the guest cap applies from here on
        m.deactivated_at = _parse_optional_dt(left_on.isoformat()) if left_on else datetime.now(timezone.utc)
    for pin in db.query(ClubPin).filter(ClubPin.holder_regular_member_id == mid).all():
        hand_over(pin, None, m.deactivated_at)
    if linked_user:
        linked_user.is_active = False
        linked_user.set_roles([UserRole.member])
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.remove",
        entity_type="regular_member",
        entity_id=m.id,
        summary=f"Stammspieler aus Verein entfernt (Gast-Status): {m.nickname or m.name}",
        before=before_m,
        after=snapshot_regular_member(m),
    )
    return linked_user


class SettleAccountBody(TrimmedModel):
    left_on: Optional[date] = None  # the exit day, for somebody whose exit is not entered yet
    payout: float = Field(default=0, ge=0)  # how much of a credit is paid out


@router.post("/regular-members/{mid}/settle")
def settle_account(mid: int, data: SettleAccountBody, db: Session = Depends(get_db),
                   user: User = Depends(require_treasurer)):
    """Close the account of somebody who leaves: write off what is open, pay out the credit, make them a guest.

    One transaction, so nobody ends up removed with an account that was never settled. The Kassenwart settles
    once the exit is entered; entering the exit itself stays with the admin.
    """
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m:
        raise HTTPException(404)
    if m.deactivated_at is None and not user.has_role(UserRole.admin):
        raise HTTPException(403, "Den Austritt trägt ein Admin ein")
    linked_user = _remove_member(db, mid, data.left_on, user)
    db.flush()
    balance = compute_single_member_balance(db, user.club_id, mid)["balance"]
    booked = []
    if balance < 0:
        booked.append(MemberPayment(club_id=user.club_id, regular_member_id=mid, amount=-balance,
                                    note="Vereinsaustritt – Strafen abgeschrieben", created_by=user.id, is_writeoff=True))
    if data.payout > 0:
        booked.append(MemberPayment(club_id=user.club_id, regular_member_id=mid, amount=-round(data.payout, 2),
                                    note="Vereinsaustritt", created_by=user.id))
    db.add_all(booked)
    db.flush()
    for p in booked:
        kind = "Abschreibung" if p.is_writeoff else "Auszahlung"
        record_audit(
            db,
            club_id=user.club_id,
            user=user,
            category="treasury",
            action="payment.create",
            entity_type="member_payment",
            entity_id=p.id,
            summary=f"{kind} {m.nickname or m.name}: {eur(abs(p.amount))}",
            after=snapshot_payment(p),
        )
    db.commit()
    if linked_user:
        from core.refresh import revoke_all_for_user
        revoke_all_for_user(db, linked_user.id)
    logger.info("Account settled: member=%d by user=%d", mid, user.id)
    return {"ok": True}


class ReactivateRegularMemberBody(TrimmedModel):
    # ISO date (club wall-clock day) a guest becomes a member; earlier evenings keep the guest cap.
    # For a former member: the day they came back, required once they were removed. Omitted for a member
    # who was only deactivated, it undoes that.
    joined_at: Optional[str] = None


@router.patch("/regular-members/{mid}/reactivate")
def reactivate_regular_member(mid: int, data: Optional[ReactivateRegularMemberBody] = None,
                              db: Session = Depends(get_db),
                              user: User = Depends(require_club_admin)):
    """Admin only: promote a guest back to regular member, or undo a deactivation — either way
    restores their linked user account and clears any deactivation marker."""
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    # Only a pure guest gets a join date: evenings from that day on count as member evenings. A former
    # member coming back keeps their earlier spells instead of being capped retroactively.
    # Members removed before exit dates were recorded have no deactivated_at; their absence penalties
    # (only ever logged for members) still mark them as former members.
    was_member = m.deactivated_at is not None or db.query(PenaltyLog.id).filter(
        PenaltyLog.regular_member_id == m.id, PenaltyLog.player_id.is_(None)).first() is not None
    before_m = snapshot_regular_member(m)
    back = _parse_optional_dt(data.joined_at) if data and data.joined_at else None
    if m.deactivated_at is not None and (back or m.is_guest):
        if back is None or back.date() < m.deactivated_at.date():
            raise HTTPException(400, "Der Wiedereintritt braucht ein Datum ab dem Austritt")
        m.past_memberships = memberships(m)
        m.joined_at = back
    elif m.is_guest and not was_member and m.joined_at is None:
        if back:
            m.joined_at = back
        else:
            m.joined_at = wall_now().replace(hour=0, minute=0, second=0, microsecond=0)
    m.is_guest = False
    m.is_active = True
    m.deactivated_at = None
    linked_user = db.query(User).filter(User.regular_member_id == mid, User.club_id == user.club_id).first()
    if linked_user:
        linked_user.is_active = True
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.reactivate",
        entity_type="regular_member",
        entity_id=m.id,
        summary=f"Mitglied reaktiviert / aufgenommen: {m.nickname or m.name}",
        before=before_m,
        after=snapshot_regular_member(m),
    )
    db.commit()
    return {"ok": True}


@router.post("/regular-members/{discard_id}/merge-into/{keep_id}")
def merge_regular_members(discard_id: int, keep_id: int, db: Session = Depends(get_db),
                          user: User = Depends(require_club_admin)):
    """Re-attribute all data from discard to keep, then soft-delete discard.

    Guests included: merging a form-registered guest into a manually created one moves planned
    evenings, treasury entries, penalties, RSVPs and pins, so nothing of the discarded entry is
    lost (guests are never deletable, the discard just becomes inactive).
    """
    discard = db.query(RegularMember).filter(
        RegularMember.id == discard_id, RegularMember.club_id == user.club_id).first()
    keep = db.query(RegularMember).filter(
        RegularMember.id == keep_id, RegularMember.club_id == user.club_id).first()
    if not discard or not keep:
        raise HTTPException(404)
    if discard_id == keep_id:
        raise HTTPException(400, "Gleicher Eintrag")
    # Re-attribute evening players
    db.query(EveningPlayer).filter(EveningPlayer.regular_member_id == discard_id).update(
        {EveningPlayer.regular_member_id: keep_id})
    # Re-attribute linked user accounts
    db.query(User).filter(User.regular_member_id == discard_id).update(
        {User.regular_member_id: keep_id})
    # Re-attribute invite tokens
    db.query(InviteToken).filter(InviteToken.regular_member_id == discard_id).update(
        {InviteToken.regular_member_id: keep_id})
    # Re-attribute planned guests (scheduled evenings) — the display name follows the kept
    # entry, same as picking the guest from the "Bekannte Gäste" chips
    db.query(ScheduledEveningGuest).filter(ScheduledEveningGuest.regular_member_id == discard_id).update(
        {ScheduledEveningGuest.regular_member_id: keep_id,
         ScheduledEveningGuest.name: keep.nickname or keep.name})
    # Re-attribute treasury entries (payments, payment requests)
    db.query(MemberPayment).filter(MemberPayment.regular_member_id == discard_id).update(
        {MemberPayment.regular_member_id: keep_id})
    db.query(PaymentRequest).filter(PaymentRequest.regular_member_id == discard_id).update(
        {PaymentRequest.regular_member_id: keep_id})
    # Re-attribute penalties logged directly for the member (absence entries)
    db.query(PenaltyLog).filter(PenaltyLog.regular_member_id == discard_id).update(
        {PenaltyLog.regular_member_id: keep_id})
    # Re-attribute pins
    db.query(ClubPin).filter(ClubPin.holder_regular_member_id == discard_id).update(
        {ClubPin.holder_regular_member_id: keep_id})
    db.query(ClubPinHolder).filter(ClubPinHolder.regular_member_id == discard_id).update(
        {ClubPinHolder.regular_member_id: keep_id})
    # Re-attribute mini-bowling scores
    db.query(BowlingScore).filter(BowlingScore.regular_member_id == discard_id).update(
        {BowlingScore.regular_member_id: keep_id})
    # RSVPs — unique per (scheduled evening, member): where keep already answered, the
    # discard's answer is dropped instead of moved (keep wins)
    keep_rsvp_evenings = [r.scheduled_evening_id for r in db.query(MemberRsvp).filter(
        MemberRsvp.regular_member_id == keep_id)]
    if keep_rsvp_evenings:
        db.query(MemberRsvp).filter(
            MemberRsvp.regular_member_id == discard_id,
            MemberRsvp.scheduled_evening_id.in_(keep_rsvp_evenings),
        ).delete(synchronize_session=False)
    db.query(MemberRsvp).filter(MemberRsvp.regular_member_id == discard_id).update(
        {MemberRsvp.regular_member_id: keep_id})
    # Answers to trips — same rule
    keep_rsvp_trips = [r.trip_id for r in db.query(TripRsvp).filter(TripRsvp.regular_member_id == keep_id)]
    if keep_rsvp_trips:
        db.query(TripRsvp).filter(
            TripRsvp.regular_member_id == discard_id, TripRsvp.trip_id.in_(keep_rsvp_trips),
        ).delete(synchronize_session=False)
    db.query(TripRsvp).filter(TripRsvp.regular_member_id == discard_id).update(
        {TripRsvp.regular_member_id: keep_id})
    # Keep the contact address and birth_date when only the discarded entry had one; preserve opt-out
    keep.email = keep.email or discard.email
    keep.birth_date = keep.birth_date or discard.birth_date
    keep.birthday_opt_out = bool(keep.birthday_opt_out) or bool(discard.birthday_opt_out)
    # Soft-delete the discarded entry
    discard.is_active = False
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.merge",
        entity_type="regular_member",
        entity_id=keep.id,
        summary=f"Mitglieder zusammengeführt: {discard.nickname or discard.name} → {keep.nickname or keep.name}",
        before={"discard_id": discard.id, "discard_name": discard.nickname or discard.name},
        after={"keep_id": keep.id, "keep_name": keep.nickname or keep.name},
    )
    db.commit()
    return {"ok": True, "kept_id": keep_id}


@router.post("/regular-members/{mid}/invite")
def create_member_invite(mid: int, db: Session = Depends(get_db),
                         user: User = Depends(require_club_admin)):
    """Create a one-time invite link pre-linked to a specific Stammspieler."""
    from datetime import timedelta
    import secrets as _secrets
    from models.user import InviteToken
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    token_val = _secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    invite = InviteToken(
        token=token_val, club_id=user.club_id,
        created_by=user.id, expires_at=expires,
        regular_member_id=mid,
    )
    db.add(invite)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.invite_create",
        entity_type="regular_member",
        entity_id=m.id,
        summary=f"Einladungslink erstellt für {m.nickname or m.name}",
        after={"regular_member_id": m.id, "member_name": m.nickname or m.name},
    )
    db.commit()
    return {"token": token_val, "invite_url": f"/join?token={token_val}", "member_name": m.name}


# ── Committee member management ───────────────────────────────────────────────

class CommitteeToggle(TrimmedModel):
    is_committee: bool


@router.patch("/members/{mid}/committee")
def set_committee_member(
    mid: int,
    data: CommitteeToggle,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_admin),
):
    """Toggle the committee role for a regular member's linked user (admin only)."""
    from api.deps import toggle_regular_member_role
    member = toggle_regular_member_role(
        db, user.club_id, mid, UserRole.committee, data.is_committee, commit=False
    )
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="member",
        action="member.committee_toggle",
        entity_type="regular_member",
        entity_id=member.id,
        summary=f"Vergnügungsausschuss für {member.nickname or member.name}: {'aktiv' if data.is_committee else 'entfernt'}",
        after={"regular_member_id": member.id, "is_committee": data.is_committee},
    )
    db.commit()
    return {"id": member.id, "is_committee": data.is_committee}
