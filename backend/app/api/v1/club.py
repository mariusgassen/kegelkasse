"""
Club management — settings, regular members, penalty types, game templates.
All write operations require club_admin role.
Read operations available to all club members.
"""
import logging
import uuid
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, UploadFile, File
from core.schemas import TrimmedModel
from pydantic import ConfigDict, Field
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from api.deps import (
    require_club_member,
    require_club_admin,
    require_it_admin,
    require_treasurer,
)
from api.v1.app_icon import serialize_app_icon
from api.v1.stickers import CARTO_STYLES, DEFAULT_MAP_STYLE
from core.clubtime import wall_now
from core.database import get_db
from core.iban import is_valid_iban, normalize_iban
from core.reminders import DEFAULT_REMINDER_SETTINGS, merge_reminder_settings
from core.storage import get_storage, key_from_url, url_for_key
from models.club import Club, ClubPin, ClubPinHolder, ClubSettings
from models.evening import RegularMember, ClubTeam
from models.game import GameTemplate, WinnerType
from models.penalty import PenaltyType, SOUND_PRESET_KEYS
from models.user import User, UserRole
from services.celebrations import club_celebrations_summary
from services.audit_log import (
    eur,
    record_audit,
    snapshot_club_pin,
    snapshot_club_settings,
    snapshot_club_team,
    snapshot_game_template,
    snapshot_penalty_type,
)
from services.pins import correct_holder, hand_over, past_holders

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/club", tags=["club"])

DEFAULT_CAPTURE_HOLD_SECONDS = 4
MIN_CAPTURE_HOLD_SECONDS = 2
MAX_CAPTURE_HOLD_SECONDS = 15
MAX_ACCOUNT_HOLDER = 70  # limit of the EPC QR code


def _validate_capture_hold_seconds(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not (
        MIN_CAPTURE_HOLD_SECONDS <= value <= MAX_CAPTURE_HOLD_SECONDS
    ):
        raise HTTPException(
            400,
            f"capture_hold_seconds must be between {MIN_CAPTURE_HOLD_SECONDS} and {MAX_CAPTURE_HOLD_SECONDS}",
        )
    return value


def _validate_bank_account(iban: str, holder: str) -> None:
    """The GiroCode needs both parts, so an account is stored completely or not at all."""
    if not iban and not holder:
        return
    if not iban or not holder:
        raise HTTPException(400, "IBAN und Kontoinhaber gehören zusammen")
    if not is_valid_iban(iban):
        raise HTTPException(400, "Ungültige IBAN")
    if len(holder) > MAX_ACCOUNT_HOLDER:
        raise HTTPException(400, f"Kontoinhaber darf höchstens {MAX_ACCOUNT_HOLDER} Zeichen lang sein")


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
        "bank_iban": extra.get("bank_iban"),
        "bank_account_holder": extra.get("bank_account_holder"),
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
        # Königs-Tippspiel: members guess the king before the opening game. Opt-in per club.
        "king_tips_enabled": extra.get("king_tips_enabled", False),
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
    bank_iban: Optional[str] = None  # club account for GiroCode transfers; null or "" removes it
    bank_account_holder: Optional[str] = None
    no_cancel_fee: Optional[float] = None  # extra penalty for members who did not cancel
    pin_penalty: Optional[float] = None   # penalty for not bringing pins to an evening
    default_evening_time: Optional[str] = None  # default start time for scheduled evenings (HH:MM)
    throw_tracking_enabled: Optional[bool] = None  # camera-based pin/throw tracking on/off (#33)
    king_tips_enabled: Optional[bool] = None  # Königs-Tippspiel on/off
    audio_callouts_enabled: Optional[bool] = None  # 0-pin buzzer + per-PenaltyType sounds on/off
    capture_hold_seconds: Optional[int] = None  # quick-capture hold timer duration in seconds (2–15)
    public_schedule_enabled: Optional[bool] = None  # unauthenticated /public schedule endpoint on/off
    name: Optional[str] = None  # club name rename


_SETTINGS_COLUMNS = {"home_venue", "primary_color", "secondary_color"}
_SETTINGS_EXTRA = {"bg_color", "map_style", "guest_penalty_cap", "paypal_me", "no_cancel_fee", "pin_penalty",
                   "default_evening_time", "throw_tracking_enabled", "king_tips_enabled", "audio_callouts_enabled",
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
    club = db.query(Club).filter(Club.id == user.club_id).first()
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    bank = {key: ((s.extra or {}) if s else {}).get(key) or "" for key in ("bank_iban", "bank_account_holder")}
    # Unlike the other fields, sent-but-empty means "remove": a closed account must not stay payable.
    bank_sent = data.model_fields_set & bank.keys()
    if bank_sent:
        if "bank_iban" in bank_sent:
            bank["bank_iban"] = normalize_iban(data.bank_iban or "")
        if "bank_account_holder" in bank_sent:
            bank["bank_account_holder"] = " ".join((data.bank_account_holder or "").split())
        _validate_bank_account(bank["bank_iban"], bank["bank_account_holder"])
    before_settings = snapshot_club_settings(club, s)
    if "name" in payload and club:
        club.name = payload["name"]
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
    if bank_sent:
        extra.update({key: value or None for key, value in bank.items()})
        extra_changed = True
    if extra_changed:
        s.extra = extra
        flag_modified(s, "extra")
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="settings.update",
        entity_type="club_settings",
        entity_id=s.id,
        summary="Vereinseinstellungen aktualisiert",
        before=before_settings,
        after=snapshot_club_settings(club, s),
    )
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
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="settings.ical_token_rotated",
        entity_type="club_settings",
        entity_id=s.id,
        summary="Vereins-iCal-Token erneuert",
    )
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
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="settings.scoreboard_token_rotated",
        entity_type="club_settings",
        entity_id=s.id,
        summary="TV-Scoreboard-Token erneuert",
    )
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

    old_logo = s.logo_url
    s.logo_url = url_for_key(key)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="settings.logo_update",
        entity_type="club_settings",
        entity_id=s.id,
        summary="Vereinslogo hochgeladen",
        before={"logo_url": old_logo},
        after={"logo_url": s.logo_url},
    )
    db.commit()
    logger.info("Logo uploaded: club=%d key=%s", user.club_id, key)
    return {"logo_url": s.logo_url}


@router.delete("/logo")
def delete_club_logo(db: Session = Depends(get_db), user: User = Depends(require_club_admin)):
    """Admin only: remove the club logo."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        raise HTTPException(404)
    old_logo = s.logo_url
    old_key = key_from_url(s.logo_url)
    if old_key:
        get_storage().delete(old_key)
    s.logo_url = None
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="settings.logo_delete",
        entity_type="club_settings",
        entity_id=s.id,
        summary="Vereinslogo entfernt",
        before={"logo_url": old_logo},
        after={"logo_url": None},
    )
    db.commit()
    logger.info("Logo deleted: club=%d user=%d", user.club_id, user.id)
    return {"ok": True}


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
    is_correction: Optional[bool] = None  # None (older app version) leaves it as it is


def _clean_sound_key(value: Optional[str]) -> Optional[str]:
    """Silently drop an unknown preset key rather than 422 — same tolerance as digest_frequency."""
    return value if value in SOUND_PRESET_KEYS else None


@router.post("/penalty-types")
def create_penalty_type(data: PenaltyTypeCreate, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    payload = data.model_dump()
    if payload["is_correction"] is None:
        del payload["is_correction"]
    payload["sound_key"] = _clean_sound_key(payload.get("sound_key"))
    pt = PenaltyType(club_id=user.club_id, **payload)
    db.add(pt)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="penalty_type.create",
        entity_type="penalty_type",
        entity_id=pt.id,
        summary=f"Strafenart angelegt: {pt.name} ({eur(pt.default_amount)})",
        after=snapshot_penalty_type(pt),
    )
    db.commit()
    db.refresh(pt)
    return pt


@router.put("/penalty-types/{ptid}")
def update_penalty_type(ptid: int, data: PenaltyTypeCreate, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    pt = db.query(PenaltyType).filter(PenaltyType.id == ptid, PenaltyType.club_id == user.club_id).first()
    if not pt: raise HTTPException(404)
    before_pt = snapshot_penalty_type(pt)
    payload = data.model_dump()
    if payload["is_correction"] is None:
        del payload["is_correction"]
    payload["sound_key"] = _clean_sound_key(payload.get("sound_key"))
    for k, v in payload.items(): setattr(pt, k, v)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="penalty_type.update",
        entity_type="penalty_type",
        entity_id=pt.id,
        summary=f"Strafenart geändert: {pt.name} ({eur(pt.default_amount)})",
        before=before_pt,
        after=snapshot_penalty_type(pt),
    )
    db.commit()
    db.refresh(pt)
    return pt


@router.delete("/penalty-types/{ptid}")
def delete_penalty_type(ptid: int, db: Session = Depends(get_db),
                        user: User = Depends(require_club_admin)):
    pt = db.query(PenaltyType).filter(PenaltyType.id == ptid, PenaltyType.club_id == user.club_id).first()
    if not pt: raise HTTPException(404)
    before_pt = snapshot_penalty_type(pt)
    pt.is_active = False
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="penalty_type.delete",
        entity_type="penalty_type",
        entity_id=pt.id,
        summary=f"Strafenart deaktiviert: {pt.name}",
        before=before_pt,
        after=snapshot_penalty_type(pt),
    )
    db.commit()
    return {"ok": True}


# ── Game templates — admin write, all read ──

@router.get("/game-templates")
def list_game_templates(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    return db.query(GameTemplate).filter(
        GameTemplate.club_id == user.club_id, GameTemplate.is_active == True
    ).order_by(GameTemplate.sort_order, GameTemplate.name, GameTemplate.id).all()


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
    winner_from_score: bool = False
    lower_score_wins: bool = False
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
        "winner_from_score": gt.winner_from_score,
        "lower_score_wins": gt.lower_score_wins,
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
        winner_from_score=data.winner_from_score,
        lower_score_wins=data.lower_score_wins,
        sort_order=data.sort_order
    )
    db.add(gt)
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="game_template.create",
        entity_type="game_template",
        entity_id=gt.id,
        summary=f"Spielvorlage angelegt: {gt.name}",
        after=snapshot_game_template(gt),
    )
    db.commit()
    db.refresh(gt)
    return _template_dict(gt)


@router.put("/game-templates/{gtid}")
def update_game_template(gtid: int, data: GameTemplateCreate, db: Session = Depends(get_db),
                         user: User = Depends(require_club_admin)):
    gt = db.query(GameTemplate).filter(GameTemplate.id == gtid, GameTemplate.club_id == user.club_id).first()
    if not gt: raise HTTPException(404)
    before_gt = snapshot_game_template(gt)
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
    gt.winner_from_score = data.winner_from_score
    gt.lower_score_wins = data.lower_score_wins
    gt.sort_order = data.sort_order
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="game_template.update",
        entity_type="game_template",
        entity_id=gt.id,
        summary=f"Spielvorlage geändert: {gt.name}",
        before=before_gt,
        after=snapshot_game_template(gt),
    )
    db.commit()
    return _template_dict(gt)


@router.delete("/game-templates/{gtid}")
def delete_game_template(gtid: int, db: Session = Depends(get_db),
                         user: User = Depends(require_club_admin)):
    gt = db.query(GameTemplate).filter(GameTemplate.id == gtid, GameTemplate.club_id == user.club_id).first()
    if not gt: raise HTTPException(404)
    before_gt = snapshot_game_template(gt)
    gt.is_active = False
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="game_template.delete",
        entity_type="game_template",
        entity_id=gt.id,
        summary=f"Spielvorlage deaktiviert: {gt.name}",
        before=before_gt,
        after=snapshot_game_template(gt),
    )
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
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="club_team.create",
        entity_type="club_team",
        entity_id=team.id,
        summary=f"Vereinsteam angelegt: {team.name}",
        after=snapshot_club_team(team),
    )
    db.commit()
    db.refresh(team)
    return _team_dict(team)


@router.put("/teams/{tid}")
def update_club_team(tid: int, data: ClubTeamUpsert, db: Session = Depends(get_db),
                     user: User = Depends(require_club_admin)):
    team = db.query(ClubTeam).filter(ClubTeam.id == tid, ClubTeam.club_id == user.club_id).first()
    if not team: raise HTTPException(404)
    before_team = snapshot_club_team(team)
    team.name = data.name
    team.sort_order = data.sort_order
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="club_team.update",
        entity_type="club_team",
        entity_id=team.id,
        summary=f"Vereinsteam geändert: {team.name}",
        before=before_team,
        after=snapshot_club_team(team),
    )
    db.commit()
    return _team_dict(team)


@router.delete("/teams/{tid}")
def delete_club_team(tid: int, db: Session = Depends(get_db),
                     user: User = Depends(require_club_admin)):
    team = db.query(ClubTeam).filter(ClubTeam.id == tid, ClubTeam.club_id == user.club_id).first()
    if not team: raise HTTPException(404)
    before_team = snapshot_club_team(team)
    team.is_active = False
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="club_team.delete",
        entity_type="club_team",
        entity_id=team.id,
        summary=f"Vereinsteam deaktiviert: {team.name}",
        before=before_team,
        after=snapshot_club_team(team),
    )
    db.commit()
    return {"ok": True}


@router.get("/celebrations")
def get_club_celebrations(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Return today's and upcoming (14-day) birthdays & club anniversaries for the caller's club."""
    return club_celebrations_summary(db, user.club_id)


@router.get("/reminder-settings")
def get_reminder_settings(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """Get club-level reminder configuration."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    return merge_reminder_settings((s.extra or {}) if s else {})


class ReminderSettingsUpdate(TrimmedModel):
    debt_weekly: Optional[dict] = None
    upcoming_evening: Optional[dict] = None
    rsvp_reminder: Optional[dict] = None
    debt_day_of: Optional[dict] = None
    payment_request_nudge: Optional[dict] = None
    auto_report: Optional[dict] = None
    guest_reminder: Optional[dict] = None
    birthday_reminder: Optional[dict] = None


# What the Kassenwart may set without being an admin
MONEY_REMINDERS = {"debt_weekly", "debt_day_of", "payment_request_nudge"}


@router.patch("/reminder-settings")
def update_reminder_settings(data: ReminderSettingsUpdate, db: Session = Depends(get_db),
                              user: User = Depends(require_treasurer)):
    """Update club-level reminder configuration. The Kassenwart sets the ones about money, admins all of them."""
    payload = data.model_dump(exclude_none=True)
    if not user.has_role(UserRole.admin) and not payload.keys() <= MONEY_REMINDERS:
        raise HTTPException(403, "Club admin role required for this action")
    s = db.query(ClubSettings).filter(ClubSettings.club_id == user.club_id).first()
    if not s:
        s = ClubSettings(club_id=user.club_id)
        db.add(s)
    extra = dict(s.extra or {})
    before_reminders = merge_reminder_settings(extra)
    saved = dict(extra.get("reminders", {}))
    for key, value in payload.items():
        if key in DEFAULT_REMINDER_SETTINGS:
            if key == "birthday_reminder" and "days_before" in value:
                days = value["days_before"]
                if isinstance(days, bool) or not isinstance(days, int) or not (0 <= days <= 30):
                    raise HTTPException(400, "birthday_reminder.days_before must be between 0 and 30")
            existing = dict(DEFAULT_REMINDER_SETTINGS[key])
            existing.update(saved.get(key, {}))
            existing.update(value)
            saved[key] = existing
    extra["reminders"] = saved
    s.extra = extra
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="reminder_settings.update",
        entity_type="club_settings",
        entity_id=s.id,
        summary="Erinnerungs-Einstellungen aktualisiert",
        before=before_reminders,
        after=merge_reminder_settings(extra),
    )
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
    before_email = {
        "enabled": bool(cfg.get("enabled", False)),
        "use_tls": bool(cfg.get("use_tls", True)),
        "use_ssl": bool(cfg.get("use_ssl", False)),
        "port": cfg.get("port", 587),
        "password_set": bool(cfg.get("password")),
        "host_set": bool(cfg.get("host")),
        "username_set": bool(cfg.get("username")),
        "from_address_set": bool(cfg.get("from_address")),
    }
    payload = data.model_dump(exclude_unset=True)
    landing = payload.get("landing_url")
    if landing and not landing.lower().startswith(("http://", "https://")):
        raise HTTPException(400, "Landing-Page-URL muss mit http:// oder https:// beginnen.")
    changed_sensitive: list[str] = []
    for key, value in payload.items():
        if key == "password":
            if value:  # only overwrite when a non-empty password is supplied — encrypted at rest
                cfg["password"] = encrypt_secret(value)
                changed_sensitive.append("password")
            continue
        if key in ("host", "username", "from_address", "from_name", "base_url", "landing_url") and cfg.get(key) != value:
            changed_sensitive.append(key)
        cfg[key] = value
    extra["email"] = cfg
    s.extra = extra
    db.flush()
    result = dict(_EMAIL_DEFAULTS)
    for key in _EMAIL_DEFAULTS:
        if key in cfg:
            result[key] = cfg[key]
    result["password_set"] = bool(cfg.get("password"))
    after_email = {
        "enabled": bool(cfg.get("enabled", False)),
        "use_tls": bool(cfg.get("use_tls", True)),
        "use_ssl": bool(cfg.get("use_ssl", False)),
        "port": cfg.get("port", 587),
        "password_set": bool(cfg.get("password")),
        "host_set": bool(cfg.get("host")),
        "username_set": bool(cfg.get("username")),
        "from_address_set": bool(cfg.get("from_address")),
    }
    if changed_sensitive:
        after_email["updated_fields"] = sorted(changed_sensitive)
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="email_settings.update",
        entity_type="club_settings",
        entity_id=s.id,
        summary="E-Mail-Einstellungen aktualisiert",
        before=before_email,
        after=after_email,
        skip_noop=not changed_sensitive,
    )
    db.commit()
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
    before_tg = {
        "enabled": bool(cfg.get("enabled", False)),
        "bot_token_set": bool(cfg.get("bot_token")),
    }

    if bot_info is not None:
        cfg["bot_token"] = encrypt_secret(data.bot_token)
        cfg["bot_username"] = bot_info.get("username") or ""
        cfg.setdefault("webhook_secret", uuid.uuid4().hex)
    if data.enabled is not None:
        cfg["enabled"] = data.enabled
    extra["telegram"] = cfg
    s.extra = extra
    db.flush()
    after_tg: dict[str, object] = {
        "enabled": bool(cfg.get("enabled", False)),
        "bot_token_set": bool(cfg.get("bot_token")),
    }
    if bot_info is not None:
        after_tg["bot_token_changed"] = True
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="telegram_settings.update",
        entity_type="club_settings",
        entity_id=s.id,
        summary="Telegram-Einstellungen aktualisiert",
        before=before_tg,
        after=after_tg,
        skip_noop=bot_info is None,
    )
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


# ── Club pins ──

def _pin_dict(p: ClubPin) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "icon": p.icon,
        "description": p.description,
        "holder_regular_member_id": p.holder_regular_member_id,
        "holder_name": p.holder_name,
        "holder_nickname": p.holder.nickname if p.holder else None,
        "assigned_at": p.assigned_at.isoformat() if p.assigned_at else None,
        "is_president_pin": p.is_president_pin,
        "past_holders": [{
            "regular_member_id": h.regular_member_id,
            "name": (h.member.nickname or h.member.name) if h.member else h.name,
            "from": h.start.isoformat() if h.start else None,
            "to": h.end.isoformat() if h.end else None,
        } for h in past_holders(p)],
    }


def _make_president_pin(pin: ClubPin, db: Session):
    """A club has one president pin: marking one unmarks the others."""
    db.query(ClubPin).filter(ClubPin.club_id == pin.club_id, ClubPin.id != pin.id).update(
        {"is_president_pin": False}, synchronize_session=False)
    pin.is_president_pin = True


@router.get("/pins")
def list_pins(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """All club pins with current holder."""
    pins = db.query(ClubPin).filter(ClubPin.club_id == user.club_id).order_by(ClubPin.id).all()
    return [_pin_dict(p) for p in pins]


PIN_DESCRIPTION_MAX = 500


class PinCreate(TrimmedModel):
    name: str
    icon: Optional[str] = "📌"
    description: Optional[str] = Field(None, max_length=PIN_DESCRIPTION_MAX)
    is_president_pin: bool = False


@router.post("/pins", status_code=201)
def create_pin(data: PinCreate, db: Session = Depends(get_db),
               user: User = Depends(require_club_admin)):
    pin = ClubPin(
        club_id=user.club_id,
        name=data.name,
        icon=data.icon or "📌",
        description=data.description or None,
    )
    db.add(pin)
    db.flush()
    if data.is_president_pin:
        _make_president_pin(pin, db)
        db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="club_pin.create",
        entity_type="club_pin",
        entity_id=pin.id,
        summary=f"Vereinsnadel angelegt: {pin.name}",
        after=snapshot_club_pin(pin),
    )
    db.commit()
    db.refresh(pin)
    return _pin_dict(pin)


class PastPinHolder(TrimmedModel):
    """Somebody who had the pin before. People who are not in the app only have a name."""
    model_config = ConfigDict(populate_by_name=True)
    regular_member_id: Optional[int] = None
    name: str = Field("", max_length=100)
    start: Optional[date] = Field(None, alias="from")  # None: unknown
    end: Optional[date] = Field(None, alias="to")


class PinUpdate(TrimmedModel):
    name: Optional[str] = None
    icon: Optional[str] = None
    description: Optional[str] = Field(None, max_length=PIN_DESCRIPTION_MAX)  # empty: none
    past_holders: Optional[list[PastPinHolder]] = Field(None, max_length=100)  # replaces all of them
    holder_regular_member_id: Optional[int] = None  # None = clear holder
    assigned_at: Optional[str] = None  # ISO date string to override assignment date
    # A new holder: true = the pin was passed on, false = the entry was wrong and is replaced without
    # a trace in the history. Missing (apps before this field): passed on, unless it was the same day
    handover: Optional[bool] = None
    is_president_pin: Optional[bool] = None


def _set_past_holders(pin: ClubPin, holders: list[PastPinHolder], db: Session) -> None:
    ids = {h.regular_member_id for h in holders if h.regular_member_id is not None}
    members = {m.id: m for m in db.query(RegularMember).filter(
        RegularMember.club_id == pin.club_id, RegularMember.id.in_(ids))}
    if ids - members.keys():
        raise HTTPException(404, "Mitglied nicht gefunden")
    today = wall_now().date()
    for h in holders:
        if h.regular_member_id is None and not h.name:
            raise HTTPException(400, "Bei früheren TrägerInnen fehlt der Name")
        if (h.start and h.end and h.end < h.start) or any(d and d > today for d in (h.start, h.end)):
            raise HTTPException(400, "Die Zeiten früherer TrägerInnen passen nicht")
    pin.past_holders = [ClubPinHolder(
        regular_member_id=h.regular_member_id, start=h.start, end=h.end,
        name=members[h.regular_member_id].name if h.regular_member_id is not None else h.name) for h in holders]


@router.put("/pins/{pid}")
def update_pin(pid: int, data: PinUpdate, db: Session = Depends(get_db),
               user: User = Depends(require_club_admin)):
    pin = db.query(ClubPin).filter(ClubPin.id == pid, ClubPin.club_id == user.club_id).first()
    if not pin:
        raise HTTPException(404)
    before_pin = snapshot_club_pin(pin)
    if data.name is not None:
        pin.name = data.name
    if data.icon is not None:
        pin.icon = data.icon
    if data.description is not None:
        pin.description = data.description or None
    if data.past_holders is not None:
        _set_past_holders(pin, data.past_holders, db)
    if data.is_president_pin is True:
        _make_president_pin(pin, db)
    elif data.is_president_pin is False:
        pin.is_president_pin = False
    given_at = None
    if data.assigned_at is not None:
        try:
            given_at = datetime.fromisoformat(data.assigned_at).replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    # Assign / clear holder (explicit None clears, missing key = no change)
    payload = data.model_dump(exclude_unset=True)
    if "holder_regular_member_id" in payload:
        mid = payload["holder_regular_member_id"]
        member = None
        if mid is not None and mid != pin.holder_regular_member_id:
            member = db.query(RegularMember).filter(
                RegularMember.id == mid, RegularMember.club_id == user.club_id
            ).first()
            if not member:
                raise HTTPException(404, "Mitglied nicht gefunden")
        if mid is None or member:
            if data.handover is False:
                correct_holder(pin, member)
                if member and pin.assigned_at is None:
                    pin.assigned_at = datetime.now(timezone.utc)
            else:
                at = given_at or (datetime.now(timezone.utc) if member else None)
                hand_over(pin, member, at, always_remember=data.handover is True)
    if given_at and pin.holder_regular_member_id is not None:
        pin.assigned_at = given_at
    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="club_pin.update",
        entity_type="club_pin",
        entity_id=pin.id,
        summary=f"Vereinsnadel geändert: {pin.name}",
        before=before_pin,
        after=snapshot_club_pin(pin),
    )
    db.commit()
    return _pin_dict(pin)


@router.delete("/pins/{pid}", status_code=204)
def delete_pin(pid: int, db: Session = Depends(get_db),
               user: User = Depends(require_club_admin)):
    pin = db.query(ClubPin).filter(ClubPin.id == pid, ClubPin.club_id == user.club_id).first()
    if not pin:
        raise HTTPException(404)
    before_pin = snapshot_club_pin(pin)
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="club_pin.delete",
        entity_type="club_pin",
        entity_id=pin.id,
        summary=f"Vereinsnadel gelöscht: {pin.name}",
        before=before_pin,
    )
    db.delete(pin)
    db.commit()


# ── Club configuration export / import ──
# Bundles the club's *setup* config — branding, penalty types, game templates, teams, pins — into
# a portable JSON blob so an admin can seed a second (e.g. test/staging) club with the same setup.
# Deliberately excludes live/personal data: evenings, games, payments, members, the uploaded logo
# file, PayPal link, bank account, and the iCal/scoreboard secret tokens (per-club secrets that must never be
# cloned into another club).

_CONFIG_VERSION = 1


class ConfigPenaltyType(TrimmedModel):
    icon: str = "⚠️"
    name: str
    default_amount: float = 0.5
    sound_key: Optional[str] = None
    is_correction: bool = False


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
    winner_from_score: bool = False
    lower_score_wins: bool = False
    sort_order: int = 0


class ConfigTeam(TrimmedModel):
    name: str
    sort_order: int = 0


class ConfigPin(TrimmedModel):
    name: str
    icon: str = "📌"
    description: Optional[str] = None
    is_president_pin: bool = False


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
    king_tips_enabled: Optional[bool] = None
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
    ).order_by(GameTemplate.sort_order, GameTemplate.name, GameTemplate.id).all()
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
            king_tips_enabled=extra.get("king_tips_enabled", False),
            audio_callouts_enabled=extra.get("audio_callouts_enabled", True),
            capture_hold_seconds=extra.get("capture_hold_seconds", DEFAULT_CAPTURE_HOLD_SECONDS),
        ),
        penalty_types=[
            ConfigPenaltyType(icon=pt.icon, name=pt.name, default_amount=pt.default_amount,
                               sound_key=pt.sound_key, is_correction=pt.is_correction)
            for pt in penalty_types
        ],
        game_templates=[
            ConfigGameTemplate(
                name=gt.name, description=gt.description, winner_type=gt.winner_type,
                turn_mode=gt.turn_mode, is_opener=gt.is_opener, is_president_game=gt.is_president_game,
                default_loser_penalty=gt.default_loser_penalty, per_point_penalty=gt.per_point_penalty,
                manual_penalties=gt.manual_penalties, winner_from_score=gt.winner_from_score,
                lower_score_wins=gt.lower_score_wins, sort_order=gt.sort_order,
            )
            for gt in game_templates
        ],
        teams=[ConfigTeam(name=t.name, sort_order=t.sort_order) for t in teams],
        pins=[ConfigPin(name=p.name, icon=p.icon, description=p.description, is_president_pin=p.is_president_pin) for p in pins],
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
            sound_key=_clean_sound_key(pt.sound_key), is_correction=pt.is_correction,
        ))
    for gt in data.game_templates:
        wt = gt.winner_type if gt.winner_type in ("team", "individual") else "individual"
        db.add(GameTemplate(
            club_id=user.club_id, name=gt.name, description=gt.description,
            winner_type=WinnerType(wt), turn_mode=gt.turn_mode if wt == "team" else None,
            is_opener=gt.is_opener, is_president_game=gt.is_president_game,
            default_loser_penalty=gt.default_loser_penalty, per_point_penalty=gt.per_point_penalty,
            manual_penalties=gt.manual_penalties, winner_from_score=gt.winner_from_score,
            lower_score_wins=gt.lower_score_wins, sort_order=gt.sort_order,
        ))
    for t in data.teams:
        db.add(ClubTeam(club_id=user.club_id, name=t.name, sort_order=t.sort_order))
    president_pin_set = False
    for p in data.pins:
        db.add(ClubPin(club_id=user.club_id, name=p.name, icon=p.icon or "📌", description=p.description or None,
                       is_president_pin=p.is_president_pin and not president_pin_set))
        president_pin_set = president_pin_set or p.is_president_pin

    db.flush()
    record_audit(
        db,
        club_id=user.club_id,
        user=user,
        category="settings",
        action="config.import",
        entity_type="club_settings",
        entity_id=s.id,
        summary=f"Vereinskonfiguration importiert ({len(data.penalty_types)} Strafen, {len(data.game_templates)} Vorlagen)",
        after={
            "penalty_types": len(data.penalty_types),
            "game_templates": len(data.game_templates),
            "teams": len(data.teams),
            "pins": len(data.pins),
        },
    )
    db.commit()
    return {
        "ok": True,
        "penalty_types": len(data.penalty_types),
        "game_templates": len(data.game_templates),
        "teams": len(data.teams),
        "pins": len(data.pins),
    }
