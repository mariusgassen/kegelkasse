"""
Club management — settings, regular members, penalty types, game templates.
All write operations require club_admin role.
Read operations available to all club members.
"""
import logging
import uuid
from datetime import date as date_type, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, UploadFile, File
from core.schemas import TrimmedModel
from sqlalchemy import or_, and_, func, case
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from api.deps import (
    ensure_club_retains_admin,
    require_club_member,
    require_club_admin,
    require_it_admin,
    require_treasurer,
)
from api.v1.app_icon import serialize_app_icon
from api.v1.stickers import CARTO_STYLES, DEFAULT_MAP_STYLE
from core.database import get_db
from core.push import push_to_regular_member, push_to_club_admins
from core.storage import get_storage, key_from_url, url_for_key
from models.bowling import BowlingScore
from models.club import Club, ClubSettings, ClubPin
from models.committee import ClubTrip
from models.evening import RegularMember, ClubTeam, EveningPlayer, Evening
from models.game import GameTemplate, WinnerType
from models.payment import MemberPayment, ClubExpense, PaymentRequest, PaymentRequestStatus
from models.penalty import PenaltyType, PenaltyLog, SOUND_PRESET_KEYS
from models.schedule import MemberRsvp, ScheduledEveningGuest
from models.user import User, UserRole, InviteToken, CLUB_ASSIGNABLE_ROLES, normalize_roles

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/club", tags=["club"])

DEFAULT_CAPTURE_HOLD_SECONDS = 4
MIN_CAPTURE_HOLD_SECONDS = 2
MAX_CAPTURE_HOLD_SECONDS = 15


def _validate_capture_hold_seconds(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not (
        MIN_CAPTURE_HOLD_SECONDS <= value <= MAX_CAPTURE_HOLD_SECONDS
    ):
        raise HTTPException(
            400,
            f"capture_hold_seconds must be between {MIN_CAPTURE_HOLD_SECONDS} and {MAX_CAPTURE_HOLD_SECONDS}",
        )
    return value


def _serialize_settings(s: ClubSettings) -> dict:
    extra = s.extra or {}
    return {
        "home_venue": s.home_venue,
        "logo_url": s.logo_url,
        "primary_color": s.primary_color or "#e8a020",
        "secondary_color": s.secondary_color or "#6b7c5a",
        "bg_color": extra.get("bg_color"),
        "map_style": extra.get("map_style") or DEFAULT_MAP_STYLE,
        "guest_penalty_cap": extra.get("guest_penalty_cap"),
        "paypal_me": extra.get("paypal_me"),
        "no_cancel_fee": extra.get("no_cancel_fee"),
        "pin_penalty": extra.get("pin_penalty"),
        "default_evening_time": extra.get("default_evening_time"),
        "ical_token": extra.get("ical_token"),
        # Public read-only TV/beamer scoreboard link (#74) — same secret-token pattern as the
        # iCal feed: unguessable, rotatable, and the only thing a device without a login needs.
        "scoreboard_token": extra.get("scoreboard_token"),
        # Camera-based pin/throw tracking (feature #33). Opt-out per club: clubs whose bowling
        # machine can't feed throw data hide it in the UI and stats. Defaults to enabled so
        # existing clubs keep their current behaviour.
        "throw_tracking_enabled": extra.get("throw_tracking_enabled", True),
        # Audio call-outs (0-pin buzzer + per-PenaltyType sounds) played on the logging device.
        # Club-level master switch since these play over shared/kiosk speakers, not just one
        # phone — defaults to enabled so existing clubs keep their current behaviour.
        "audio_callouts_enabled": extra.get("audio_callouts_enabled", True),
        # Seconds a selected person stays active in quick capture before releasing (2–15 s).
        "capture_hold_seconds": extra.get("capture_hold_seconds", DEFAULT_CAPTURE_HOLD_SECONDS),
        # Unauthenticated read-only schedule at /public/clubs/{slug}/schedule, e.g. for the club's
        # website. Opt-in: the endpoint has no secret, so it stays dark until an admin enables it.
        "public_schedule_enabled": extra.get("public_schedule_enabled", False),
    }


# ── Club info & settings ──

def _ensure_public_tokens(s: ClubSettings, db: Session) -> None:
    """Lazily generate the public link tokens for clubs that predate them.

    `ical_token` predates migration 023, `scoreboard_token` was added with the TV scoreboard (#74).
    Both are plain uuid4 secrets living in `extra`, so a club never has to be migrated to get one.
    """
    import uuid
    extra = dict(s.extra or {})
    missing = [k for k in ("ical_token", "scoreboard_token") if not extra.get(k)]
    if not missing:
        return
    for key in missing:
        extra[key] = str(uuid.uuid4())
    s.extra = extra
    db.commit()


@router.get("/")
def get_club(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    club = db.query(Club).filter(Club.id == user.club_id).first()
    if not club: raise HTTPException(404)
    s = club.settings
    if s:
        _ensure_public_tokens(s, db)
    settings = _serialize_settings(s) if s else {}
    # Club-branded app icon (#102): URLs for the manifest / apple-touch-icon while it's switched on.
    settings["app_icon"] = serialize_app_icon(s, club.name)
    return {
        "id": club.id, "name": club.name, "slug": club.slug,
        "settings": settings,
    }


class ClubSettingsUpdate(TrimmedModel):
    home_venue: Optional[str] = None
    primary_color: Optional[str] = None
    secondary_color: Optional[str] = None
    bg_color: Optional[str] = None
    map_style: Optional[str] = None
    guest_penalty_cap: Optional[float] = None
    paypal_me: Optional[str] = None
    no_cancel_fee: Optional[float] = None  # extra penalty for members who did not cancel
    pin_penalty: Optional[float] = None   # penalty for not bringing pins to an evening
    default_evening_time: Optional[str] = None  # default start time for scheduled evenings (HH:MM)
    throw_tracking_enabled: Optional[bool] = None  # camera-based pin/throw tracking on/off (#33)
    audio_callouts_enabled: Optional[bool] = None  # 0-pin buzzer + per-PenaltyType sounds on/off
    capture_hold_seconds: Optional[int] = None  # quick-capture hold timer duration in seconds (2–15)
    public_schedule_enabled: Optional[bool] = None  # unauthenticated /public schedule endpoint on/off
    name: Optional[str] = None  # club name rename


_SETTINGS_COLUMNS = {"home_venue", "primary_color", "secondary_color"}
_SETTINGS_EXTRA = {"bg_color", "map_style", "guest_penalty_cap", "paypal_me", "no_cancel_fee", "pin_penalty",
                   "default_evening_time", "throw_tracking_enabled", "audio_callouts_enabled",
                   "capture_hold_seconds", "public_schedule_enabled"}


@router.patch("/settings")
def update_club_settings(data: ClubSettingsUpdate, db: Session = Depends(get_db),
                         user: User = Depends(require_club_admin)):
    """Admin only: update club settings (home venue, colors) and club name."""
    payload = data.model_dump(exclude_none=True)
    if "map_style" in payload and payload["map_style"] not in CARTO_STYLES:
        raise HTTPException(400, "Invalid map style")
    if "capture_hold_seconds" in payload:
        _validate_capture_hold_seconds(payload["capture_hold_seconds"])
    if "name" in payload:
        club = db.query(Club).filter(Club.id == user.club_id).first()
        if club:
            club.name = payload["name"]
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    extra = dict(s.extra or {})
    extra_changed = False
    for field, value in payload.items():
        if field in _SETTINGS_COLUMNS:
            setattr(s, field, value)
        elif field in _SETTINGS_EXTRA:
            extra[field] = value
            extra_changed = True
    if extra_changed:
        s.extra = extra
        flag_modified(s, "extra")
    db.commit()
    return {"ok": True}


@router.post("/settings/regenerate-ical-token")
def regenerate_ical_token(db: Session = Depends(get_db), user: User = Depends(require_it_admin)):
    """IT-Admin only: rotate the iCal feed token (invalidates old links)."""
    import uuid
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    extra = dict(s.extra or {})
    extra["ical_token"] = str(uuid.uuid4())
    s.extra = extra
    db.commit()
    return {"ical_token": extra["ical_token"]}


@router.post("/settings/regenerate-scoreboard-token")
def regenerate_scoreboard_token(db: Session = Depends(get_db), user: User = Depends(require_it_admin)):
    """IT-Admin only: rotate the public TV scoreboard token (invalidates old links)."""
    import uuid
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    extra = dict(s.extra or {})
    extra["scoreboard_token"] = str(uuid.uuid4())
    s.extra = extra
    db.commit()
    return {"scoreboard_token": extra["scoreboard_token"]}


_ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml"}
_MAX_LOGO_SIZE = 5 * 1024 * 1024  # 5 MB


@router.post("/logo")
async def upload_club_logo(
        file: UploadFile = File(...),
        db: Session = Depends(get_db),
        user: User = Depends(require_club_admin),
):
    """Admin only: upload a club logo image (JPEG/PNG/WebP/GIF/SVG, max 5 MB)."""
    if file.content_type not in _ALLOWED_CONTENT_TYPES:
        raise HTTPException(400, "Unsupported file type. Use JPEG, PNG, WebP, GIF or SVG.")

    # Read and size-check
    data = await file.read()
    if len(data) > _MAX_LOGO_SIZE:
        raise HTTPException(413, "Logo too large. Maximum size is 5 MB.")

    # Determine extension from content-type for safety (ignore original filename)
    _ext_map = {
        "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
        "image/gif": "gif", "image/svg+xml": "svg",
    }
    ext = _ext_map[file.content_type]
    key = f"logos/club_{user.club_id}_{uuid.uuid4().hex}.{ext}"
    storage = get_storage()
    storage.put(key, data, file.content_type)

    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)

    # Delete the old logo if it was an uploaded one
    old_key = key_from_url(s.logo_url)
    if old_key:
        storage.delete(old_key)

    s.logo_url = url_for_key(key)
    db.commit()
    logger.info("Logo uploaded: club=%d key=%s", user.club_id, key)
    return {"logo_url": s.logo_url}


@router.delete("/logo")
def delete_club_logo(db: Session = Depends(get_db), user: User = Depends(require_club_admin)):
    """Admin only: remove the club logo."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        raise HTTPException(404)
    old_key = key_from_url(s.logo_url)
    if old_key:
        get_storage().delete(old_key)
    s.logo_url = None
    db.commit()
    logger.info("Logo deleted: club=%d user=%d", user.club_id, user.id)
    return {"ok": True}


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
    target.roles = normalized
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
    target.is_active = False
    target.set_roles([UserRole.member])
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
    target.is_active = True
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
    target.regular_member_id = data.regular_member_id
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
) -> dict:
    is_active_member = bool(m.is_active) and m.deactivated_at is None
    u_roles = linked_user.all_roles if (linked_user and linked_user.is_active and is_active_member) else set()
    resolved_avatar = avatar if avatar is not None else (linked_user.avatar if linked_user else None)
    return {
        "id": m.id, "name": m.name, "nickname": m.nickname,
        "is_guest": m.is_guest, "is_active": m.is_active,
        "is_committee": UserRole.committee.value in u_roles,
        "is_auditor": UserRole.auditor.value in u_roles,
        "is_zeugwart": UserRole.zeugwart.value in u_roles,
        "is_treasurer": UserRole.treasurer.value in u_roles,
        "roles": sorted(u_roles) if (linked_user and linked_user.is_active and is_active_member) else [],
        "avatar": resolved_avatar,
        "deactivated_at": m.deactivated_at.isoformat() if m.deactivated_at else None,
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
    return [
        _member_dict(
            m,
            avatar,
            int(count or 0),
            linked_user=by_rm.get(m.id) or (by_uid.get(m.user_id) if m.user_id else None),
        )
        for m, avatar, count in rows
    ]


class RegularMemberCreate(TrimmedModel):
    name: str
    nickname: Optional[str] = None
    is_guest: bool = False


@router.post("/regular-members")
def create_regular_member(data: RegularMemberCreate, db: Session = Depends(get_db),
                          user: User = Depends(require_club_member)):
    m = RegularMember(club_id=user.club_id, name=data.name,
                      nickname=data.nickname, is_guest=data.is_guest)
    db.add(m)
    db.commit()
    db.refresh(m)
    return _member_dict(m)


@router.put("/regular-members/{mid}")
def update_regular_member(mid: int, data: RegularMemberCreate, db: Session = Depends(get_db),
                          user: User = Depends(require_club_member)):
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    m.name = data.name
    m.nickname = data.nickname
    m.is_guest = data.is_guest
    db.commit()
    count = (
        db.query(func.count(func.distinct(EveningPlayer.evening_id)))
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id == mid)
        .scalar()
    ) or 0
    by_rm = _linked_users_by_member_id(db, user.club_id)
    return _member_dict(m, evening_count=int(count), linked_user=by_rm.get(m.id))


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
        try:
            deactivated_at = datetime.fromisoformat(data.deactivated_at)
        except ValueError:
            raise HTTPException(400, "Ungültiges Datum")
        if deactivated_at.tzinfo is None:
            deactivated_at = deactivated_at.replace(tzinfo=timezone.utc)
    linked_user = db.query(User).filter(User.regular_member_id == mid, User.club_id == user.club_id).first()
    if linked_user:
        ensure_club_retains_admin(db, linked_user, will_be_active=False)
    m.deactivated_at = deactivated_at
    if linked_user:
        linked_user.is_active = False
        linked_user.set_roles([UserRole.member])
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
    db.commit()
    logger.info("Purged %d penalt(y/ies) since deactivation: member=%d by admin=%d", len(rows), mid, user.id)
    return {"ok": True, "removed": len(rows)}


@router.delete("/regular-members/{mid}")
def delete_regular_member(mid: int, db: Session = Depends(get_db),
                          user: User = Depends(require_club_admin)):
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    if m.is_guest:
        # Guests stay part of the club history (evening participation, stats) — never deletable
        raise HTTPException(400, "Gäste können nicht entfernt werden — sie bleiben Teil der Vereinshistorie")
    linked_user = db.query(User).filter(User.regular_member_id == mid, User.club_id == user.club_id).first()
    if linked_user:
        ensure_club_retains_admin(db, linked_user, will_be_active=False)
    # Regular member leaving — convert to guest so they can still play, block login, clear pins
    m.is_guest = True
    if m.deactivated_at is None:
        m.deactivated_at = datetime.now(timezone.utc)  # exit date: the guest cap applies from here on
    for pin in db.query(ClubPin).filter(ClubPin.holder_regular_member_id == mid).all():
        pin.holder_regular_member_id = None
        pin.holder_name = None
        pin.assigned_at = None
    if linked_user:
        linked_user.is_active = False
        linked_user.set_roles([UserRole.member])
    db.commit()
    if linked_user:
        from core.refresh import revoke_all_for_user
        revoke_all_for_user(db, linked_user.id)
    logger.info("Regular member removed from club: member=%d by admin=%d", mid, user.id)
    return {"ok": True}


@router.patch("/regular-members/{mid}/reactivate")
def reactivate_regular_member(mid: int, db: Session = Depends(get_db),
                               user: User = Depends(require_club_admin)):
    """Admin only: promote a guest back to regular member, or undo a deactivation — either way
    restores their linked user account and clears any deactivation marker."""
    m = db.query(RegularMember).filter(RegularMember.id == mid, RegularMember.club_id == user.club_id).first()
    if not m: raise HTTPException(404)
    m.is_guest = False
    m.is_active = True
    m.deactivated_at = None
    linked_user = db.query(User).filter(User.regular_member_id == mid, User.club_id == user.club_id).first()
    if linked_user:
        linked_user.is_active = True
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
    # Soft-delete the discarded entry
    discard.is_active = False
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
    db.commit()
    return {"token": token_val, "invite_url": f"/join?token={token_val}", "member_name": m.name}


# ── Penalty types — admin write, all read ──

@router.get("/penalty-types")
def list_penalty_types(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    return db.query(PenaltyType).filter(
        PenaltyType.club_id == user.club_id, PenaltyType.is_active == True
    ).order_by(PenaltyType.default_amount, PenaltyType.name).all()


class PenaltyTypeCreate(TrimmedModel):
    # No sort_order: penalty types are ordered by price, then name (see list_penalty_types).
    icon: str = "⚠️"
    name: str
    default_amount: float = 0.5
    sound_key: Optional[str] = None  # preset audio call-out key, see SOUND_PRESET_KEYS


def _clean_sound_key(value: Optional[str]) -> Optional[str]:
    """Silently drop an unknown preset key rather than 422 — same tolerance as digest_frequency."""
    return value if value in SOUND_PRESET_KEYS else None


@router.post("/penalty-types")
def create_penalty_type(data: PenaltyTypeCreate, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    payload = data.model_dump()
    payload["sound_key"] = _clean_sound_key(payload.get("sound_key"))
    pt = PenaltyType(club_id=user.club_id, **payload)
    db.add(pt)
    db.commit()
    db.refresh(pt)
    return pt


@router.put("/penalty-types/{ptid}")
def update_penalty_type(ptid: int, data: PenaltyTypeCreate, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    pt = db.query(PenaltyType).filter(PenaltyType.id == ptid, PenaltyType.club_id == user.club_id).first()
    if not pt: raise HTTPException(404)
    payload = data.model_dump()
    payload["sound_key"] = _clean_sound_key(payload.get("sound_key"))
    for k, v in payload.items(): setattr(pt, k, v)
    db.commit()
    db.refresh(pt)
    return pt


@router.delete("/penalty-types/{ptid}")
def delete_penalty_type(ptid: int, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    pt = db.query(PenaltyType).filter(PenaltyType.id == ptid, PenaltyType.club_id == user.club_id).first()
    if not pt: raise HTTPException(404)
    pt.is_active = False
    db.commit()
    return {"ok": True}


# ── Game templates — admin write, all read ──

@router.get("/game-templates")
def list_game_templates(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    return db.query(GameTemplate).filter(
        GameTemplate.club_id == user.club_id, GameTemplate.is_active == True
    ).order_by(GameTemplate.sort_order).all()


class GameTemplateCreate(TrimmedModel):
    name: str
    description: Optional[str] = None
    winner_type: str = "individual"
    turn_mode: Optional[str] = None
    is_opener: bool = False
    is_president_game: bool = False
    default_loser_penalty: float = 0
    per_point_penalty: float = 0
    manual_penalties: bool = False
    sort_order: int = 0


def _template_dict(gt: GameTemplate) -> dict:
    return {
        "id": gt.id, "name": gt.name, "is_opener": gt.is_opener,
        "is_president_game": gt.is_president_game,
        "winner_type": gt.winner_type,
        "turn_mode": gt.turn_mode,
        "default_loser_penalty": gt.default_loser_penalty,
        "per_point_penalty": gt.per_point_penalty,
        "manual_penalties": gt.manual_penalties,
    }


@router.post("/game-templates")
def create_game_template(data: GameTemplateCreate, db: Session = Depends(get_db),
                         user: User = Depends(require_club_admin)):
    wt = data.winner_type if data.winner_type in ("team", "individual") else "individual"
    gt = GameTemplate(
        club_id=user.club_id,
        name=data.name, description=data.description,
        winner_type=WinnerType(wt),
        turn_mode=data.turn_mode if wt == "team" else None,
        is_opener=data.is_opener,
        is_president_game=data.is_president_game,
        default_loser_penalty=data.default_loser_penalty,
        per_point_penalty=data.per_point_penalty,
        manual_penalties=data.manual_penalties,
        sort_order=data.sort_order
    )
    db.add(gt)
    db.commit()
    db.refresh(gt)
    return _template_dict(gt)


@router.put("/game-templates/{gtid}")
def update_game_template(gtid: int, data: GameTemplateCreate, db: Session = Depends(get_db),
                         user: User = Depends(require_club_admin)):
    gt = db.query(GameTemplate).filter(GameTemplate.id == gtid, GameTemplate.club_id == user.club_id).first()
    if not gt: raise HTTPException(404)
    wt = data.winner_type if data.winner_type in ("team", "individual") else "individual"
    gt.name = data.name
    gt.description = data.description
    gt.winner_type = WinnerType(wt)
    gt.turn_mode = data.turn_mode if wt == "team" else None
    gt.is_opener = data.is_opener
    gt.is_president_game = data.is_president_game
    gt.default_loser_penalty = data.default_loser_penalty
    gt.per_point_penalty = data.per_point_penalty
    gt.manual_penalties = data.manual_penalties
    gt.sort_order = data.sort_order
    db.commit()
    return _template_dict(gt)


@router.delete("/game-templates/{gtid}")
def delete_game_template(gtid: int, db: Session = Depends(get_db),
                         user: User = Depends(require_club_admin)):
    gt = db.query(GameTemplate).filter(GameTemplate.id == gtid, GameTemplate.club_id == user.club_id).first()
    if not gt: raise HTTPException(404)
    gt.is_active = False
    db.commit()
    return {"ok": True}


# ── Club Teams ──

def _team_dict(team: ClubTeam) -> dict:
    return {"id": team.id, "name": team.name, "sort_order": team.sort_order}


@router.get("/teams")
def list_club_teams(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    teams = db.query(ClubTeam).filter(
        ClubTeam.club_id == user.club_id, ClubTeam.is_active == True
    ).order_by(ClubTeam.sort_order, ClubTeam.name).all()
    return [_team_dict(t) for t in teams]


class ClubTeamUpsert(TrimmedModel):
    name: str
    sort_order: int = 0


@router.post("/teams")
def create_club_team(data: ClubTeamUpsert, db: Session = Depends(get_db),
                     user: User = Depends(require_club_admin)):
    team = ClubTeam(club_id=user.club_id, name=data.name, sort_order=data.sort_order)
    db.add(team)
    db.commit()
    db.refresh(team)
    return _team_dict(team)


@router.put("/teams/{tid}")
def update_club_team(tid: int, data: ClubTeamUpsert, db: Session = Depends(get_db),
                     user: User = Depends(require_club_admin)):
    team = db.query(ClubTeam).filter(ClubTeam.id == tid, ClubTeam.club_id == user.club_id).first()
    if not team: raise HTTPException(404)
    team.name = data.name
    team.sort_order = data.sort_order
    db.commit()
    return _team_dict(team)


@router.delete("/teams/{tid}")
def delete_club_team(tid: int, db: Session = Depends(get_db),
                     user: User = Depends(require_club_admin)):
    team = db.query(ClubTeam).filter(ClubTeam.id == tid, ClubTeam.club_id == user.club_id).first()
    if not team: raise HTTPException(404)
    team.is_active = False
    db.commit()
    return {"ok": True}


# ── Member balances & payments ──

def _penalty_euro(l: PenaltyLog) -> float:
    if l.mode == "euro":
        return l.amount
    if l.unit_amount is not None:
        return l.amount * l.unit_amount
    return 0.0


# SQL equivalent of _penalty_euro — lets the balance endpoints sum penalties in the database
# (GROUP BY) instead of loading every PenaltyLog row into Python. Keep the two in lock-step.
_PENALTY_EURO_SQL = case(
    (PenaltyLog.mode == "euro", PenaltyLog.amount),
    (PenaltyLog.unit_amount.isnot(None), PenaltyLog.amount * PenaltyLog.unit_amount),
    else_=0.0,
)


def _writeoff_by_member(db: Session, club_id: int) -> dict[int, float]:
    """Sum of write-off bookings per member. They count in `payments_total` (they settle the
    balance) but are not cash, so cash-on-hand maths subtracts them."""
    return {
        mid: float(total or 0.0)
        for mid, total in (
            db.query(MemberPayment.regular_member_id, func.sum(MemberPayment.amount))
            .filter(MemberPayment.club_id == club_id, MemberPayment.is_deleted == False,
                    MemberPayment.is_writeoff == True)
            .group_by(MemberPayment.regular_member_id)
            .all()
        )
    }


@router.get("/member-balances")
def get_member_balances(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Per-member: total penalties (all evenings), total payments, balance."""
    members = db.query(RegularMember).filter(
        RegularMember.club_id == user.club_id,
        RegularMember.is_active == True,
        RegularMember.is_guest == False,
    ).order_by(RegularMember.name).all()

    # Player penalties (non-absence), summed per member in the DB via the EveningPlayer join.
    penalty_by_member: dict[int, float] = {
        mid: float(total or 0.0)
        for mid, total in (
            db.query(EveningPlayer.regular_member_id, func.sum(_PENALTY_EURO_SQL))
            .join(PenaltyLog, PenaltyLog.player_id == EveningPlayer.id)
            .join(Evening, Evening.id == EveningPlayer.evening_id)
            .filter(
                Evening.club_id == user.club_id,
                EveningPlayer.regular_member_id.isnot(None),
                PenaltyLog.is_deleted == False,
            )
            .group_by(EveningPlayer.regular_member_id)
            .all()
        )
    }

    # Absence penalties (player_id=null, regular_member_id set directly), summed per member.
    absence_by_member: dict[int, float] = {
        mid: float(total or 0.0)
        for mid, total in (
            db.query(PenaltyLog.regular_member_id, func.sum(_PENALTY_EURO_SQL))
            .join(Evening, Evening.id == PenaltyLog.evening_id)
            .filter(
                Evening.club_id == user.club_id,
                PenaltyLog.player_id.is_(None),
                PenaltyLog.regular_member_id.isnot(None),
                PenaltyLog.is_deleted == False,
            )
            .group_by(PenaltyLog.regular_member_id)
            .all()
        )
    }

    # Payments, summed per member.
    payments_by_member: dict[int, float] = {
        mid: float(total or 0.0)
        for mid, total in (
            db.query(MemberPayment.regular_member_id, func.sum(MemberPayment.amount))
            .filter(MemberPayment.club_id == user.club_id, MemberPayment.is_deleted == False)
            .group_by(MemberPayment.regular_member_id)
            .all()
        )
    }
    writeoff_by_member = _writeoff_by_member(db, user.club_id)

    result = []
    for m in members:
        penalty_total = penalty_by_member.get(m.id, 0.0) + absence_by_member.get(m.id, 0.0)
        payments_total = payments_by_member.get(m.id, 0.0)
        result.append({
            "regular_member_id": m.id,
            "name": m.name,
            "nickname": m.nickname,
            "penalty_total": round(penalty_total, 2),
            "payments_total": round(payments_total, 2),
            "writeoff_total": round(writeoff_by_member.get(m.id, 0.0), 2),
            "balance": round(payments_total - penalty_total, 2),
        })
    return result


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
    if member.is_guest:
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
        as_guest = member.is_guest and not _before_leave(evening.date, member.deactivated_at)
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
    trip_id: Optional[int] = None  # Kegelfahrt the expense paid for (only with as_club_expense)
    # Write off an open debt: settles the balance without any cash movement (club exit)
    is_writeoff: bool = False


class PaymentUpdate(TrimmedModel):
    amount: Optional[float] = None
    note: Optional[str] = None
    date: Optional[str] = None  # ISO date string; empty string clears the date
    as_club_expense: Optional[bool] = None  # True: also book as club expense; False: drop the paired expense
    trip_id: Optional[int] = None  # Kegelfahrt for a newly created paired expense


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


def _expense_groups(db: Session, club_id: int) -> set[str]:
    """transfer_group_ids that have a live paired club expense (= payment booked as Vereinsausgabe)."""
    rows = db.query(ClubExpense.transfer_group_id).filter(
        ClubExpense.club_id == club_id, ClubExpense.is_deleted == False,  # noqa: E712
        ClubExpense.transfer_group_id.isnot(None),
    ).all()
    return {r[0] for r in rows}


def _payment_dict(p: MemberPayment, has_expense: bool = False) -> dict:
    return {"id": p.id, "club_expense": has_expense, "amount": p.amount, "note": p.note,
            "created_at": p.created_at.isoformat() if p.created_at else None,
            "updated_at": p.updated_at.isoformat() if p.updated_at else None,
            "date": p.date.isoformat() if p.date else None,
            "is_writeoff": bool(p.is_writeoff)}


@router.post("/member-payments", status_code=201)
def create_member_payment(data: PaymentCreate, background_tasks: BackgroundTasks,
                           db: Session = Depends(get_db),
                           user: User = Depends(require_treasurer)):
    if data.amount == 0:
        raise HTTPException(400, "Betrag darf nicht 0 sein")
    if data.idempotency_key:
        existing = db.query(MemberPayment).filter(
            MemberPayment.club_id == user.club_id,
            MemberPayment.idempotency_key == data.idempotency_key,
        ).first()
        if existing:
            return _payment_dict(existing)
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
    if data.is_writeoff and (data.amount < 0 or data.as_club_expense):
        raise HTTPException(400, "Abschreibung muss ein positiver Betrag sein")
    trip_id = _check_trip(db, user.club_id, data.trip_id)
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
    if group_id:
        # Paired club expense keeps the treasury correct: the member is credited, the club paid the bill.
        db.add(ClubExpense(
            club_id=user.club_id, amount=data.amount, description=data.note,
            created_by=user.id, date=parsed_date, transfer_group_id=group_id, trip_id=trip_id,
        ))
    db.commit()
    db.refresh(payment)
    logger.info("member payment created: id=%s member=%s amount=%.2f by user=%s",
                payment.id, data.regular_member_id, data.amount, user.id)
    if not data.is_writeoff:
        fee = f"{data.amount:.2f}".replace('.', ',')
        background_tasks.add_task(
            push_to_regular_member, db, data.regular_member_id, "💰 Einzahlung erfasst",
            f"+{fee}€ in die Kasse eingetragen.", "/#treasury:bookings", category="payments")
    return _payment_dict(payment, has_expense=bool(group_id))


@router.patch("/member-payments/{pid}")
def update_member_payment(pid: int, data: PaymentUpdate, background_tasks: BackgroundTasks,
                          db: Session = Depends(get_db),
                          user: User = Depends(require_treasurer)):
    p = db.query(MemberPayment).filter(
        MemberPayment.id == pid, MemberPayment.club_id == user.club_id, MemberPayment.is_deleted == False
    ).first()
    if not p: raise HTTPException(404)
    old_amount = p.amount
    if data.amount is not None:
        if data.amount == 0:
            raise HTTPException(400, "Betrag darf nicht 0 sein")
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
    p.updated_at = datetime.now(timezone.utc)
    p.updated_by = user.id
    twin = _linked_expense(db, user.club_id, p.transfer_group_id)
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
    elif data.as_club_expense is False and twin:
        twin.is_deleted = True
        twin.deleted_at = p.updated_at
        twin.deleted_by = user.id
        twin.delete_reason = "Nicht mehr als Vereinsausgabe verbucht"
        p.transfer_group_id = None
        twin = None
    if twin:
        twin.amount = p.amount
        twin.date = p.date
        if p.note:
            twin.description = p.note
        twin.updated_at = p.updated_at
        twin.updated_by = user.id
        if data.trip_id is not None:
            twin.trip_id = _check_trip(db, user.club_id, data.trip_id)
    db.commit()
    db.refresh(p)
    logger.info("member payment updated: id=%s member=%s amount=%.2f→%.2f by user=%s",
                p.id, p.regular_member_id, old_amount, p.amount, user.id)
    if data.amount is not None and data.amount != old_amount:
        old_fee = f"{old_amount:.2f}".replace('.', ',')
        new_fee = f"{p.amount:.2f}".replace('.', ',')
        background_tasks.add_task(
            push_to_regular_member, db, p.regular_member_id, "✏️ Buchung geändert",
            f"Eine Buchung wurde von {old_fee}€ auf {new_fee}€ geändert.", "/#treasury:bookings",
            category="payments")
    return _payment_dict(p, has_expense=twin is not None)


@router.delete("/member-payments/{pid}", status_code=204)
def delete_member_payment(pid: int, background_tasks: BackgroundTasks, reason: Optional[str] = None,
                           db: Session = Depends(get_db),
                           user: User = Depends(require_treasurer)):
    p = db.query(MemberPayment).filter(
        MemberPayment.id == pid, MemberPayment.club_id == user.club_id, MemberPayment.is_deleted == False
    ).first()
    if not p: raise HTTPException(404)
    p.is_deleted = True
    p.deleted_at = datetime.now(timezone.utc)
    p.deleted_by = user.id
    p.delete_reason = reason
    twin = _linked_expense(db, user.club_id, p.transfer_group_id)
    if twin:
        twin.is_deleted = True
        twin.deleted_at = p.deleted_at
        twin.deleted_by = user.id
        twin.delete_reason = reason
    db.commit()
    logger.info("member payment deleted: id=%s member=%s amount=%.2f by user=%s reason=%s",
                p.id, p.regular_member_id, p.amount, user.id, reason)
    fee = f"{p.amount:.2f}".replace('.', ',')
    background_tasks.add_task(
        push_to_regular_member, db, p.regular_member_id, "🗑️ Buchung storniert",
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
        "member_name": m.nickname or m.name,
        "amount": p.amount, "note": p.note,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
        "date": p.date.isoformat() if p.date else None,
        "is_writeoff": bool(p.is_writeoff),
    } for p, m in payments]


# ── Guest balances ──

def _before_leave(evening_date, left_at) -> bool:
    """True if the evening happened while the member still belonged to the club.

    The guest cap (and the exclusion of absence penalties) only applies once someone is a guest —
    i.e. from their exit on. Earlier evenings were played as a regular member and stay uncapped.
    """
    if left_at is None or evening_date is None:
        return False
    a = evening_date.replace(tzinfo=None) if evening_date.tzinfo else evening_date
    b = left_at.replace(tzinfo=None) if left_at.tzinfo else left_at
    return a < b


@router.get("/guest-balances")
def get_guest_balances(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Per-guest: total penalties capped per evening, total payments, balance."""
    club = db.query(Club).filter(Club.id == user.club_id).first()
    s = club.settings if club else None
    guest_penalty_cap: float | None = (s.extra or {}).get("guest_penalty_cap") if s else None

    guests = db.query(RegularMember).filter(
        RegularMember.club_id == user.club_id,
        RegularMember.is_active == True,
        RegularMember.is_guest == True,
    ).order_by(RegularMember.name).all()

    if not guests:
        return []

    guest_ids = [g.id for g in guests]

    # Penalties summed per (member_id, evening_id) in the DB — the guest cap is a per-evening rule,
    # so we group by evening then apply the cap in Python over the (small) grouped rows.
    penalty_per_evening = (
        db.query(
            EveningPlayer.regular_member_id,
            EveningPlayer.evening_id,
            Evening.date,
            func.sum(_PENALTY_EURO_SQL),
        )
        .join(PenaltyLog, PenaltyLog.player_id == EveningPlayer.id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(
            Evening.club_id == user.club_id,
            EveningPlayer.regular_member_id.in_(guest_ids),
            PenaltyLog.is_deleted == False,
        )
        .group_by(EveningPlayer.regular_member_id, EveningPlayer.evening_id, Evening.date)
        .all()
    )
    left_at_by_id = {g.id: g.deactivated_at for g in guests}

    # Apply the per-evening cap only from the exit on; earlier evenings count in full.
    penalty_by_member: dict[int, float] = {}
    for mid, _eid, edate, total in penalty_per_evening:
        total = float(total or 0.0)
        if guest_penalty_cap is not None and not _before_leave(edate, left_at_by_id.get(mid)):
            total = min(total, guest_penalty_cap)
        penalty_by_member[mid] = penalty_by_member.get(mid, 0.0) + total

    # Absence penalties from before the exit still belong to the (then regular) member.
    for mid, edate, total in (
        db.query(PenaltyLog.regular_member_id, Evening.date, func.sum(_PENALTY_EURO_SQL))
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .filter(
            Evening.club_id == user.club_id,
            PenaltyLog.player_id.is_(None),
            PenaltyLog.regular_member_id.in_(guest_ids),
            PenaltyLog.is_deleted == False,
        )
        .group_by(PenaltyLog.regular_member_id, Evening.date)
        .all()
    ):
        if _before_leave(edate, left_at_by_id.get(mid)):
            penalty_by_member[mid] = penalty_by_member.get(mid, 0.0) + float(total or 0.0)

    # Payments (guests can also have payments recorded)
    payments_by_member: dict[int, float] = {
        mid: float(total or 0.0)
        for mid, total in (
            db.query(MemberPayment.regular_member_id, func.sum(MemberPayment.amount))
            .filter(
                MemberPayment.club_id == user.club_id,
                MemberPayment.regular_member_id.in_(guest_ids),
                MemberPayment.is_deleted == False,
            )
            .group_by(MemberPayment.regular_member_id)
            .all()
        )
    }

    writeoff_by_member = _writeoff_by_member(db, user.club_id)

    result = []
    for g in guests:
        penalty_total = round(penalty_by_member.get(g.id, 0.0), 2)
        payments_total = round(payments_by_member.get(g.id, 0.0), 2)
        if penalty_total == 0.0 and payments_total == 0.0:
            continue  # skip guests with no activity
        result.append({
            "regular_member_id": g.id,
            "name": g.name,
            "nickname": g.nickname,
            "penalty_total": penalty_total,
            "payments_total": payments_total,
            "writeoff_total": round(writeoff_by_member.get(g.id, 0.0), 2),
            "balance": round(payments_total - penalty_total, 2),
        })
    return result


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
    name_by_id = {m.id: (m.nickname or m.name) for m in members}
    guest_ids = {m.id for m in members if m.is_guest}
    non_guest_ids = [mid for mid in member_ids if mid not in guest_ids]

    player_rows = (
        db.query(EveningPlayer.id, EveningPlayer.regular_member_id, EveningPlayer.evening_id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id.isnot(None))
        .all()
    )
    player_info: dict[int, tuple[int, int]] = {pid: (mid, eid) for pid, mid, eid in player_rows}
    all_player_ids = list(player_info.keys())

    penalty_rows = (
        db.query(PenaltyLog)
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .filter(
            Evening.club_id == user.club_id,
            PenaltyLog.is_deleted == False,
            or_(
                PenaltyLog.player_id.in_(all_player_ids),
                and_(PenaltyLog.player_id.is_(None), PenaltyLog.regular_member_id.in_(non_guest_ids)),
            ),
        )
        .all()
    )
    payments = db.query(MemberPayment).filter(
        MemberPayment.club_id == user.club_id,
        MemberPayment.regular_member_id.in_(member_ids),
        MemberPayment.is_deleted == False,
    ).all()

    # Merge penalties (signed debt increases) and payments (debt decreases) into one chronological stream.
    combined: list[tuple] = []
    for log in penalty_rows:
        if log.player_id is not None:
            mid, eid = player_info.get(log.player_id, (None, None))
        else:
            mid, eid = log.regular_member_id, log.evening_id
        if mid is None or log.created_at is None:
            continue
        combined.append((log.created_at, mid, _penalty_euro(log), eid))
    payment_events = [(p.created_at, p.regular_member_id, p.amount) for p in payments if p.created_at is not None]
    combined.sort(key=lambda row: row[0])
    payment_events.sort(key=lambda row: row[0])

    balances: dict[int, float] = {}
    guest_evening_raw: dict[tuple[int, int], float] = {}
    total_debt = 0.0
    checkpoints: list[dict] = []
    prev_rounded: float | None = None

    def apply_delta(mid: int, raw_delta: float, ts):
        nonlocal total_debt, prev_rounded
        old_bal = balances.get(mid, 0.0)
        old_debt = max(0.0, -old_bal)
        new_bal = old_bal + raw_delta
        balances[mid] = new_bal
        new_debt = max(0.0, -new_bal)
        total_debt += (new_debt - old_debt)
        rounded = round(total_debt, 2)
        if rounded != prev_rounded:
            # Attribute this checkpoint to the member whose outstanding debt just moved, so the
            # club-scope overlay points can be labeled player-specific (the change in this member's
            # debt equals the change in the club total, since only one member moves per event).
            checkpoints.append({
                "ts": ts.isoformat(),
                "total_debt": rounded,
                "member_id": mid,
                "member_name": name_by_id.get(mid, ""),
            })
            prev_rounded = rounded

    pi, qi = 0, 0
    while pi < len(combined) or qi < len(payment_events):
        next_penalty = combined[pi] if pi < len(combined) else None
        next_payment = payment_events[qi] if qi < len(payment_events) else None
        if next_payment is None or (next_penalty is not None and next_penalty[0] <= next_payment[0]):
            ts, mid, amount, eid = next_penalty
            if mid in guest_ids and guest_cap is not None:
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


class ExpenseUpdate(TrimmedModel):
    amount: Optional[float] = None
    description: Optional[str] = None
    date: Optional[str] = None  # ISO date string; empty string clears the date
    trip_id: Optional[int] = None  # sent as null clears the link; omitted leaves it


def _serialize_expense(e: ClubExpense) -> dict:
    return {
        "id": e.id, "amount": e.amount, "description": e.description,
        "created_at": e.created_at.isoformat() if e.created_at else None,
        "updated_at": e.updated_at.isoformat() if e.updated_at else None,
        "date": e.date.isoformat() if e.date else None,
        "linked_payment": bool(e.transfer_group_id),
        "trip_id": e.trip_id,
    }


@router.get("/expenses")
def list_expenses(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """All club expenses, newest first."""
    expenses = (
        db.query(ClubExpense)
        .filter(ClubExpense.club_id == user.club_id, ClubExpense.is_deleted == False)
        .order_by(ClubExpense.created_at.desc())
        .all()
    )
    return [_serialize_expense(e) for e in expenses]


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
            return _serialize_expense(existing)
    parsed_date = None
    if data.date:
        try:
            parsed_date = date_type.fromisoformat(data.date)
        except ValueError:
            raise HTTPException(400, "Ungültiges Datum")
    expense = ClubExpense(
        club_id=user.club_id,
        amount=data.amount,
        description=data.description,
        created_by=user.id,
        date=parsed_date,
        idempotency_key=data.idempotency_key,
        trip_id=_check_trip(db, user.club_id, data.trip_id),
    )
    db.add(expense)
    db.commit()
    db.refresh(expense)
    logger.info("club expense created: id=%s amount=%.2f by user=%s", expense.id, data.amount, user.id)
    return _serialize_expense(expense)


@router.patch("/expenses/{eid}")
def update_expense(eid: int, data: ExpenseUpdate, db: Session = Depends(get_db),
                   user: User = Depends(require_treasurer)):
    expense = db.query(ClubExpense).filter(
        ClubExpense.id == eid, ClubExpense.club_id == user.club_id, ClubExpense.is_deleted == False
    ).first()
    if not expense:
        raise HTTPException(404)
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
    if "trip_id" in data.model_fields_set:
        expense.trip_id = _check_trip(db, user.club_id, data.trip_id)
    expense.updated_at = datetime.now(timezone.utc)
    expense.updated_by = user.id
    twin = _linked_payment(db, user.club_id, expense.transfer_group_id)
    if twin:
        twin.amount = expense.amount
        twin.date = expense.date
        twin.updated_at = expense.updated_at
        twin.updated_by = user.id
    db.commit()
    db.refresh(expense)
    logger.info("club expense updated: id=%s amount=%.2f→%.2f by user=%s",
                expense.id, old_amount, expense.amount, user.id)
    return _serialize_expense(expense)


@router.delete("/expenses/{eid}", status_code=204)
def delete_expense(eid: int, reason: Optional[str] = None, db: Session = Depends(get_db),
                   user: User = Depends(require_treasurer)):
    expense = db.query(ClubExpense).filter(
        ClubExpense.id == eid, ClubExpense.club_id == user.club_id, ClubExpense.is_deleted == False
    ).first()
    if not expense:
        raise HTTPException(404)
    expense.is_deleted = True
    expense.deleted_at = datetime.now(timezone.utc)
    expense.deleted_by = user.id
    expense.delete_reason = reason
    twin = _linked_payment(db, user.club_id, expense.transfer_group_id)
    if twin:
        twin.is_deleted = True
        twin.deleted_at = expense.deleted_at
        twin.deleted_by = user.id
        twin.delete_reason = reason
    db.commit()
    logger.info("club expense deleted: id=%s amount=%.2f by user=%s reason=%s",
                expense.id, expense.amount, user.id, reason)


# ── My balance (own member) ──

@router.get("/my-balance")
def get_my_balance(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Return the current user's own balance (debt or credit)."""
    if not user.regular_member_id:
        return {"balance": None, "penalty_total": None, "payments_total": None}

    # Player IDs for this member
    player_rows = (
        db.query(EveningPlayer.id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id == user.regular_member_id)
        .all()
    )
    player_ids = [r[0] for r in player_rows]

    # Penalties via player_id
    penalty_total = 0.0
    if player_ids:
        for l in db.query(PenaltyLog).filter(
            PenaltyLog.player_id.in_(player_ids), PenaltyLog.is_deleted == False
        ).all():
            penalty_total += _penalty_euro(l)

    # Absence penalties
    for l in db.query(PenaltyLog).join(Evening, Evening.id == PenaltyLog.evening_id).filter(
        Evening.club_id == user.club_id,
        PenaltyLog.player_id.is_(None),
        PenaltyLog.regular_member_id == user.regular_member_id,
        PenaltyLog.is_deleted == False,
    ).all():
        penalty_total += _penalty_euro(l)

    # Payments
    payments_total = sum(
        p.amount for p in db.query(MemberPayment).filter(
            MemberPayment.club_id == user.club_id,
            MemberPayment.regular_member_id == user.regular_member_id,
            MemberPayment.is_deleted == False,
        ).all()
    )

    return {
        "regular_member_id": user.regular_member_id,
        "penalty_total": round(penalty_total, 2),
        "payments_total": round(payments_total, 2),
        "writeoff_total": round(_writeoff_by_member(db, user.club_id).get(user.regular_member_id, 0.0), 2),
        "balance": round(payments_total - penalty_total, 2),
    }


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
def list_payment_requests(db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """Admin: all pending payment requests."""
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
    """Member: signal that a PayPal transfer has been made."""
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
        f"/#treasury:accounts?rid={req.id}",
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
    payment = MemberPayment(
        club_id=user.club_id,
        regular_member_id=req.regular_member_id,
        amount=req.amount,
        note=req.note or "PayPal-Überweisung",
        created_by=user.id,
    )
    db.add(payment)
    req.status = PaymentRequestStatus.confirmed
    req.resolved_at = datetime.now(timezone.utc)
    req.resolved_by = user.id
    db.commit()
    db.refresh(req)
    member = db.query(RegularMember).filter(RegularMember.id == req.regular_member_id).first()
    member_name = (member.nickname or member.name) if member else ""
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
    req.status = PaymentRequestStatus.rejected
    req.resolved_at = datetime.now(timezone.utc)
    req.resolved_by = user.id
    db.commit()
    db.refresh(req)
    member = db.query(RegularMember).filter(RegularMember.id == req.regular_member_id).first()
    member_name = (member.nickname or member.name) if member else ""
    background_tasks.add_task(
        push_to_regular_member, db, req.regular_member_id, "❌ Zahlung abgelehnt",
        f"Deine Zahlungsanfrage über {req.amount:.2f}€ wurde abgelehnt.",
        f"/#treasury:accounts?member={member.id}&memberName={member_name}", "payments")
    return _fmt_request(req, member_name)


_DEFAULT_REMINDER_SETTINGS: dict = {
    "debt_weekly": {"enabled": False, "weekday": 1, "min_debt": 5.0},
    "upcoming_evening": {"enabled": False, "days_before": 5},
    "rsvp_reminder": {"enabled": False, "days_before": 3},
    "debt_day_of": {"enabled": False},
    "payment_request_nudge": {"enabled": False, "days_pending": 3},
    "auto_report": {"enabled": False, "days_before": 1},
}


@router.get("/reminder-settings")
def get_reminder_settings(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Get club-level reminder configuration."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    extra = (s.extra or {}) if s else {}
    saved = extra.get("reminders", {})
    result: dict = {}
    for key, defaults in _DEFAULT_REMINDER_SETTINGS.items():
        merged = dict(defaults)
        merged.update(saved.get(key, {}))
        result[key] = merged
    return result


class ReminderSettingsUpdate(TrimmedModel):
    debt_weekly: Optional[dict] = None
    upcoming_evening: Optional[dict] = None
    rsvp_reminder: Optional[dict] = None
    debt_day_of: Optional[dict] = None
    payment_request_nudge: Optional[dict] = None
    auto_report: Optional[dict] = None


@router.patch("/reminder-settings")
def update_reminder_settings(data: ReminderSettingsUpdate, db: Session = Depends(get_db),
                              user: User = Depends(require_club_admin)):
    """Admin: update club-level reminder configuration."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    extra = dict(s.extra or {})
    saved = dict(extra.get("reminders", {}))
    payload = data.model_dump(exclude_none=True)
    for key, value in payload.items():
        if key in _DEFAULT_REMINDER_SETTINGS:
            existing = dict(_DEFAULT_REMINDER_SETTINGS[key])
            existing.update(saved.get(key, {}))
            existing.update(value)
            saved[key] = existing
    extra["reminders"] = saved
    s.extra = extra
    db.commit()
    return {"ok": True}


# ── Email (SMTP) server settings — per club ──

_EMAIL_DEFAULTS = {
    "enabled": False,
    "host": "",
    "port": 587,
    "username": "",
    "from_address": "",
    "from_name": "",
    "use_tls": True,
    "use_ssl": False,
    "landing_url": "",  # club website linked as "homepage" from every email (default: the app)
    "base_url": "",  # overrides the server-wide APP_BASE_URL for this club's email links (custom domain)
}


@router.get("/email-settings")
def get_email_settings(db: Session = Depends(get_db), user: User = Depends(require_it_admin)):
    """Admin: return the club's SMTP config. The password is never returned (only whether it is set)."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    saved = ((s.extra or {}).get("email") or {}) if s else {}
    result = dict(_EMAIL_DEFAULTS)
    for key in _EMAIL_DEFAULTS:
        if key in saved:
            result[key] = saved[key]
    result["password_set"] = bool(saved.get("password"))
    return result


class EmailSettingsUpdate(TrimmedModel):
    enabled: Optional[bool] = None
    host: Optional[str] = None
    port: Optional[int] = None
    username: Optional[str] = None
    password: Optional[str] = None  # None = keep existing; string = replace
    from_address: Optional[str] = None
    from_name: Optional[str] = None
    use_tls: Optional[bool] = None
    use_ssl: Optional[bool] = None
    base_url: Optional[str] = None  # e.g. "https://kegeln.meinverein.de" — empty string clears it
    landing_url: Optional[str] = None  # club website / landing page — empty string clears it


@router.patch("/email-settings")
def update_email_settings(data: EmailSettingsUpdate, db: Session = Depends(get_db),
                          user: User = Depends(require_it_admin)):
    """Admin: update the club's SMTP config. Password is only changed when provided."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    from core.crypto import encrypt_secret
    extra = dict(s.extra or {})
    cfg = dict(extra.get("email", {}))
    payload = data.model_dump(exclude_unset=True)
    landing = payload.get("landing_url")
    if landing and not landing.lower().startswith(("http://", "https://")):
        raise HTTPException(400, "Landing-Page-URL muss mit http:// oder https:// beginnen.")
    for key, value in payload.items():
        if key == "password":
            if value:  # only overwrite when a non-empty password is supplied — encrypted at rest
                cfg["password"] = encrypt_secret(value)
            continue
        cfg[key] = value
    extra["email"] = cfg
    s.extra = extra
    db.commit()
    result = dict(_EMAIL_DEFAULTS)
    for key in _EMAIL_DEFAULTS:
        if key in cfg:
            result[key] = cfg[key]
    result["password_set"] = bool(cfg.get("password"))
    return result


class TestEmailRequest(TrimmedModel):
    to: Optional[str] = None


@router.post("/email-settings/test")
def test_email_settings(data: TestEmailRequest = TestEmailRequest(), db: Session = Depends(get_db),
                        user: User = Depends(require_it_admin)):
    """Admin: send a test email using the saved SMTP config (to the given address or self)."""
    from core.email import build_email_bodies, email_theme, get_club_email_config, send_club_email
    club = db.query(Club).filter(Club.id == user.club_id).first()
    cfg = get_club_email_config(club)
    if not cfg:
        raise HTTPException(400, "E-Mail-Versand ist nicht konfiguriert oder deaktiviert.")
    to_address = (data.to or user.email or "").strip()
    if not to_address:
        raise HTTPException(400, "Keine Empfängeradresse angegeben.")
    subject = "Kegelkasse 🎳 — Test-E-Mail"
    body = "Diese Test-E-Mail bestätigt, dass der E-Mail-Versand für deinen Verein funktioniert."
    text, html = build_email_bodies(subject, body, "/", theme=email_theme(club),
                                    locale=user.preferred_locale)
    try:
        send_club_email(cfg, to_address, subject, text, html)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Test email failed for club %s: %s", user.club_id, exc)
        raise HTTPException(400, f"E-Mail konnte nicht gesendet werden: {exc}")
    logger.info("Test email sent for club %s to %s", user.club_id, to_address)
    return {"ok": True, "sent_to": to_address}


# ── Telegram bot settings — per club ──

_TELEGRAM_DEFAULTS = {"enabled": False, "bot_username": ""}


@router.get("/telegram-settings")
def get_telegram_settings(db: Session = Depends(get_db), user: User = Depends(require_it_admin)):
    """Admin: return the club's Telegram bot config. The token is never returned (only whether it is set)."""
    from core.config import settings as app_settings
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    saved = ((s.extra or {}).get("telegram") or {}) if s else {}
    result = dict(_TELEGRAM_DEFAULTS)
    for key in _TELEGRAM_DEFAULTS:
        if key in saved:
            result[key] = saved[key]
    result["bot_token_set"] = bool(saved.get("bot_token"))
    result["webhook_registered"] = bool(app_settings.APP_BASE_URL)
    return result


class TelegramSettingsUpdate(TrimmedModel):
    enabled: Optional[bool] = None
    bot_token: Optional[str] = None  # None = keep existing; non-empty string = replace + re-validate


@router.patch("/telegram-settings")
def update_telegram_settings(data: TelegramSettingsUpdate, db: Session = Depends(get_db),
                             user: User = Depends(require_it_admin)):
    """Admin: update the club's Telegram bot. A new token is validated (and its username fetched)
    via Telegram's getMe before being saved; the webhook is (de)registered to match `enabled`."""
    from core.config import settings as app_settings
    from core.crypto import encrypt_secret, decrypt_secret
    from core.telegram import delete_webhook, get_bot_info, set_webhook

    # Validate a new token *before* touching the session — a rejected token must
    # leave no half-added ClubSettings row behind for a later, unrelated commit to pick up.
    bot_info = None
    if data.bot_token:
        try:
            bot_info = get_bot_info(data.bot_token)
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(400, f"Bot-Token ungültig — Telegram konnte den Bot nicht bestätigen: {exc}")

    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    extra = dict(s.extra or {})
    cfg = dict(extra.get("telegram", {}))

    if bot_info is not None:
        cfg["bot_token"] = encrypt_secret(data.bot_token)
        cfg["bot_username"] = bot_info.get("username") or ""
        cfg.setdefault("webhook_secret", uuid.uuid4().hex)
    if data.enabled is not None:
        cfg["enabled"] = data.enabled
    extra["telegram"] = cfg
    s.extra = extra
    db.commit()

    # Best-effort webhook (de)registration — never blocks saving the settings themselves.
    if cfg.get("enabled") and cfg.get("bot_token") and app_settings.APP_BASE_URL:
        try:
            webhook_url = f"{app_settings.APP_BASE_URL.rstrip('/')}/api/v1/telegram/webhook/{user.club_id}/{cfg['webhook_secret']}"
            set_webhook(decrypt_secret(cfg["bot_token"]), webhook_url)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Telegram setWebhook failed for club %s: %s", user.club_id, exc)
    elif not cfg.get("enabled") and cfg.get("bot_token"):
        try:
            delete_webhook(decrypt_secret(cfg["bot_token"]))
        except Exception as exc:  # noqa: BLE001
            logger.warning("Telegram deleteWebhook failed for club %s: %s", user.club_id, exc)

    result = dict(_TELEGRAM_DEFAULTS)
    for key in _TELEGRAM_DEFAULTS:
        if key in cfg:
            result[key] = cfg[key]
    result["bot_token_set"] = bool(cfg.get("bot_token"))
    result["webhook_registered"] = bool(app_settings.APP_BASE_URL)
    return result


@router.post("/telegram-settings/test")
def test_telegram_settings(db: Session = Depends(get_db), user: User = Depends(require_it_admin)):
    """Admin: send a test message to the admin's own linked Telegram chat."""
    from core.telegram import get_club_telegram_config, send_telegram_message
    from core.crypto import decrypt_secret
    cfg = get_club_telegram_config(user.club)
    if not cfg:
        raise HTTPException(400, "Telegram-Versand ist nicht konfiguriert oder deaktiviert.")
    if not user.telegram_chat_id:
        raise HTTPException(400, "Verbinde zuerst dein eigenes Telegram-Konto im Profil (Einstellungen → Telegram).")
    try:
        send_telegram_message(decrypt_secret(cfg["bot_token"]), user.telegram_chat_id,
                              "Kegelkasse 🎳 — Test-Nachricht. Telegram-Versand funktioniert!")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Test Telegram message failed for club %s: %s", user.club_id, exc)
        raise HTTPException(400, f"Telegram-Nachricht konnte nicht gesendet werden: {exc}")
    logger.info("Test Telegram message sent for club %s", user.club_id)
    return {"ok": True}


class BroadcastPushRequest(TrimmedModel):
    title: str
    body: str
    url: str = "/"


@router.post("/broadcast-push")
def broadcast_push(data: BroadcastPushRequest, background_tasks: BackgroundTasks,
                   db: Session = Depends(get_db), user: User = Depends(require_club_admin)):
    """Admin: send a custom push notification to all club members (async background)."""
    from core.push import push_to_club
    background_tasks.add_task(push_to_club, db, user.club_id, data.title, data.body, data.url)
    return {"ok": True}


@router.post("/remind-debtors", status_code=200)
def remind_debtors(background_tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """Admin: send push notification to every member with outstanding debt."""
    members = db.query(RegularMember).filter(
        RegularMember.club_id == user.club_id,
        RegularMember.is_active == True,
        RegularMember.is_guest == False,
    ).all()

    player_rows = (
        db.query(EveningPlayer.id, EveningPlayer.regular_member_id)
        .join(Evening, Evening.id == EveningPlayer.evening_id)
        .filter(Evening.club_id == user.club_id, EveningPlayer.regular_member_id.isnot(None))
        .all()
    )
    member_player_ids: dict[int, list[int]] = {}
    for pid, mid in player_rows:
        member_player_ids.setdefault(mid, []).append(pid)

    all_player_ids = [pid for ids in member_player_ids.values() for pid in ids]
    penalty_rows = (
        db.query(PenaltyLog)
        .filter(PenaltyLog.player_id.in_(all_player_ids), PenaltyLog.is_deleted == False)
        .all()
    ) if all_player_ids else []
    penalty_by_player: dict[int, float] = {}
    for log in penalty_rows:
        penalty_by_player[log.player_id] = penalty_by_player.get(log.player_id, 0.0) + _penalty_euro(log)

    absence_rows = (
        db.query(PenaltyLog)
        .join(Evening, Evening.id == PenaltyLog.evening_id)
        .filter(
            Evening.club_id == user.club_id,
            PenaltyLog.player_id.is_(None),
            PenaltyLog.regular_member_id.isnot(None),
            PenaltyLog.is_deleted == False,
        )
        .all()
    )
    absence_by_member: dict[int, float] = {}
    for log in absence_rows:
        absence_by_member[log.regular_member_id] = absence_by_member.get(log.regular_member_id, 0.0) + _penalty_euro(log)

    payments = db.query(MemberPayment).filter(
        MemberPayment.club_id == user.club_id, MemberPayment.is_deleted == False
    ).all()
    payments_by_member: dict[int, float] = {}
    for p in payments:
        payments_by_member[p.regular_member_id] = payments_by_member.get(p.regular_member_id, 0.0) + p.amount

    reminded = 0
    for m in members:
        player_ids = member_player_ids.get(m.id, [])
        penalty_total = sum(penalty_by_player.get(pid, 0.0) for pid in player_ids)
        penalty_total += absence_by_member.get(m.id, 0.0)
        payments_total = payments_by_member.get(m.id, 0.0)
        balance = round(payments_total - penalty_total, 2)
        if balance < -0.01:
            debt_str = f"{abs(balance):.2f}".replace('.', ',')
            background_tasks.add_task(
                push_to_regular_member, db, m.id,
                "💳 Offener Betrag",
                f"Du hast noch {debt_str}€ offen in der Vereinskasse.",
                f"/#treasury:accounts?member={m.id}&memberName={m.nickname or m.name}",
            )
            reminded += 1
    return {"reminded_count": reminded}


# ── Club pins ──

def _pin_dict(p: ClubPin) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "icon": p.icon,
        "holder_regular_member_id": p.holder_regular_member_id,
        "holder_name": p.holder_name,
        "assigned_at": p.assigned_at.isoformat() if p.assigned_at else None,
    }


@router.get("/pins")
def list_pins(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """All club pins with current holder."""
    pins = db.query(ClubPin).filter(ClubPin.club_id == user.club_id).order_by(ClubPin.id).all()
    return [_pin_dict(p) for p in pins]


class PinCreate(TrimmedModel):
    name: str
    icon: Optional[str] = "📌"


@router.post("/pins", status_code=201)
def create_pin(data: PinCreate, db: Session = Depends(get_db),
               user: User = Depends(require_club_admin)):
    pin = ClubPin(
        club_id=user.club_id,
        name=data.name,
        icon=data.icon or "📌",
    )
    db.add(pin)
    db.commit()
    db.refresh(pin)
    return _pin_dict(pin)


class PinUpdate(TrimmedModel):
    name: Optional[str] = None
    icon: Optional[str] = None
    holder_regular_member_id: Optional[int] = None  # None = clear holder
    assigned_at: Optional[str] = None  # ISO date string to override assignment date


@router.put("/pins/{pid}")
def update_pin(pid: int, data: PinUpdate, db: Session = Depends(get_db),
               user: User = Depends(require_club_admin)):
    pin = db.query(ClubPin).filter(ClubPin.id == pid, ClubPin.club_id == user.club_id).first()
    if not pin:
        raise HTTPException(404)
    if data.name is not None:
        pin.name = data.name
    if data.icon is not None:
        pin.icon = data.icon
    # Assign / clear holder (explicit None clears, missing key = no change)
    payload = data.model_dump(exclude_unset=True)
    if "holder_regular_member_id" in payload:
        mid = payload["holder_regular_member_id"]
        if mid is not None:
            member = db.query(RegularMember).filter(
                RegularMember.id == mid, RegularMember.club_id == user.club_id
            ).first()
            if not member:
                raise HTTPException(404, "Mitglied nicht gefunden")
            pin.holder_regular_member_id = mid
            pin.holder_name = member.name
            pin.assigned_at = datetime.now(timezone.utc)
        else:
            pin.holder_regular_member_id = None
            pin.holder_name = None
            pin.assigned_at = None
    # Allow explicit override of assigned_at date
    if data.assigned_at is not None and pin.holder_regular_member_id is not None:
        try:
            pin.assigned_at = datetime.fromisoformat(data.assigned_at).replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    db.commit()
    return _pin_dict(pin)


@router.delete("/pins/{pid}", status_code=204)
def delete_pin(pid: int, db: Session = Depends(get_db),
               user: User = Depends(require_club_admin)):
    pin = db.query(ClubPin).filter(ClubPin.id == pid, ClubPin.club_id == user.club_id).first()
    if not pin:
        raise HTTPException(404)
    db.delete(pin)
    db.commit()


# ── Club configuration export / import ──
# Bundles the club's *setup* config — branding, penalty types, game templates, teams, pins — into
# a portable JSON blob so an admin can seed a second (e.g. test/staging) club with the same setup.
# Deliberately excludes live/personal data: evenings, games, payments, members, the uploaded logo
# file, PayPal link, and the iCal/scoreboard secret tokens (per-club secrets that must never be
# cloned into another club).

_CONFIG_VERSION = 1


class ConfigPenaltyType(TrimmedModel):
    icon: str = "⚠️"
    name: str
    default_amount: float = 0.5
    sound_key: Optional[str] = None


class ConfigGameTemplate(TrimmedModel):
    name: str
    description: Optional[str] = None
    winner_type: str = "individual"
    turn_mode: Optional[str] = None
    is_opener: bool = False
    is_president_game: bool = False
    default_loser_penalty: float = 0
    per_point_penalty: float = 0
    manual_penalties: bool = False
    sort_order: int = 0


class ConfigTeam(TrimmedModel):
    name: str
    sort_order: int = 0


class ConfigPin(TrimmedModel):
    name: str
    icon: str = "📌"


class ConfigSettings(TrimmedModel):
    home_venue: Optional[str] = None
    primary_color: Optional[str] = None
    secondary_color: Optional[str] = None
    bg_color: Optional[str] = None
    map_style: Optional[str] = None
    guest_penalty_cap: Optional[float] = None
    no_cancel_fee: Optional[float] = None
    pin_penalty: Optional[float] = None
    default_evening_time: Optional[str] = None
    throw_tracking_enabled: Optional[bool] = None
    audio_callouts_enabled: Optional[bool] = None
    capture_hold_seconds: Optional[int] = None


class ClubConfigBundle(TrimmedModel):
    version: int = _CONFIG_VERSION
    club_name: Optional[str] = None
    exported_at: Optional[str] = None
    settings: ConfigSettings = ConfigSettings()
    penalty_types: list[ConfigPenaltyType] = []
    game_templates: list[ConfigGameTemplate] = []
    teams: list[ConfigTeam] = []
    pins: list[ConfigPin] = []


@router.get("/config/export", response_model=ClubConfigBundle)
def export_club_config(db: Session = Depends(get_db), user: User = Depends(require_it_admin)):
    """Admin only: export the club's setup configuration as a portable JSON bundle."""
    club = db.query(Club).filter(Club.id == user.club_id).first()
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    extra = (s.extra or {}) if s else {}
    penalty_types = db.query(PenaltyType).filter(
        PenaltyType.club_id == user.club_id, PenaltyType.is_active == True
    ).order_by(PenaltyType.default_amount, PenaltyType.name).all()
    game_templates = db.query(GameTemplate).filter(
        GameTemplate.club_id == user.club_id, GameTemplate.is_active == True
    ).order_by(GameTemplate.sort_order).all()
    teams = db.query(ClubTeam).filter(
        ClubTeam.club_id == user.club_id, ClubTeam.is_active == True
    ).order_by(ClubTeam.sort_order, ClubTeam.name).all()
    pins = db.query(ClubPin).filter(ClubPin.club_id == user.club_id).order_by(ClubPin.id).all()
    return ClubConfigBundle(
        club_name=club.name if club else None,
        exported_at=datetime.now(timezone.utc).isoformat(),
        settings=ConfigSettings(
            home_venue=s.home_venue if s else None,
            primary_color=s.primary_color if s else None,
            secondary_color=s.secondary_color if s else None,
            bg_color=extra.get("bg_color"),
            map_style=extra.get("map_style", DEFAULT_MAP_STYLE),
            guest_penalty_cap=extra.get("guest_penalty_cap"),
            no_cancel_fee=extra.get("no_cancel_fee"),
            pin_penalty=extra.get("pin_penalty"),
            default_evening_time=extra.get("default_evening_time"),
            throw_tracking_enabled=extra.get("throw_tracking_enabled", True),
            audio_callouts_enabled=extra.get("audio_callouts_enabled", True),
            capture_hold_seconds=extra.get("capture_hold_seconds", DEFAULT_CAPTURE_HOLD_SECONDS),
        ),
        penalty_types=[
            ConfigPenaltyType(icon=pt.icon, name=pt.name, default_amount=pt.default_amount,
                               sound_key=pt.sound_key)
            for pt in penalty_types
        ],
        game_templates=[
            ConfigGameTemplate(
                name=gt.name, description=gt.description, winner_type=gt.winner_type,
                turn_mode=gt.turn_mode, is_opener=gt.is_opener, is_president_game=gt.is_president_game,
                default_loser_penalty=gt.default_loser_penalty, per_point_penalty=gt.per_point_penalty,
                manual_penalties=gt.manual_penalties, sort_order=gt.sort_order,
            )
            for gt in game_templates
        ],
        teams=[ConfigTeam(name=t.name, sort_order=t.sort_order) for t in teams],
        pins=[ConfigPin(name=p.name, icon=p.icon) for p in pins],
    )


@router.post("/config/import")
def import_club_config(data: ClubConfigBundle, db: Session = Depends(get_db),
                       user: User = Depends(require_it_admin)):
    """Admin only: replace the club's setup configuration with an imported bundle.

    Destructive by design — meant for seeding a fresh/test club from another club's exported
    config, not for merging into a live one. Existing penalty types/game templates/teams are
    soft-deleted (same semantics as their normal delete endpoints) and pins are replaced outright
    (they carry no history worth keeping). Evenings/games/payments/members are untouched.
    """
    if data.version > _CONFIG_VERSION:
        raise HTTPException(400, "Unsupported config version")

    settings_payload = data.settings.model_dump(exclude_none=True)
    if "capture_hold_seconds" in settings_payload:
        _validate_capture_hold_seconds(settings_payload["capture_hold_seconds"])

    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    for field, value in settings_payload.items():
        if field in _SETTINGS_COLUMNS:
            setattr(s, field, value)
        elif field in _SETTINGS_EXTRA:
            extra = dict(s.extra or {})
            extra[field] = value
            s.extra = extra

    db.query(PenaltyType).filter(
        PenaltyType.club_id == user.club_id, PenaltyType.is_active == True
    ).update({"is_active": False}, synchronize_session=False)
    db.query(GameTemplate).filter(
        GameTemplate.club_id == user.club_id, GameTemplate.is_active == True
    ).update({"is_active": False}, synchronize_session=False)
    db.query(ClubTeam).filter(
        ClubTeam.club_id == user.club_id, ClubTeam.is_active == True
    ).update({"is_active": False}, synchronize_session=False)
    db.query(ClubPin).filter(ClubPin.club_id == user.club_id).delete(synchronize_session=False)

    for pt in data.penalty_types:
        db.add(PenaltyType(
            club_id=user.club_id, icon=pt.icon, name=pt.name, default_amount=pt.default_amount,
            sound_key=_clean_sound_key(pt.sound_key),
        ))
    for gt in data.game_templates:
        wt = gt.winner_type if gt.winner_type in ("team", "individual") else "individual"
        db.add(GameTemplate(
            club_id=user.club_id, name=gt.name, description=gt.description,
            winner_type=WinnerType(wt), turn_mode=gt.turn_mode if wt == "team" else None,
            is_opener=gt.is_opener, is_president_game=gt.is_president_game,
            default_loser_penalty=gt.default_loser_penalty, per_point_penalty=gt.per_point_penalty,
            manual_penalties=gt.manual_penalties, sort_order=gt.sort_order,
        ))
    for t in data.teams:
        db.add(ClubTeam(club_id=user.club_id, name=t.name, sort_order=t.sort_order))
    for p in data.pins:
        db.add(ClubPin(club_id=user.club_id, name=p.name, icon=p.icon or "📌"))

    db.commit()
    return {
        "ok": True,
        "penalty_types": len(data.penalty_types),
        "game_templates": len(data.game_templates),
        "teams": len(data.teams),
        "pins": len(data.pins),
    }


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
    member = toggle_regular_member_role(db, user.club_id, mid, UserRole.committee, data.is_committee)
    return {"id": member.id, "is_committee": data.is_committee}
