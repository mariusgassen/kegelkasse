"""Authentication endpoints — login, invite, register."""
import logging
import secrets
import time
from datetime import date, datetime, timedelta, UTC
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status, BackgroundTasks
from pydantic import Field
from core.schemas import TrimmedModel
from sqlalchemy.orm import Session

from api.deps import ensure_club_retains_admin, get_current_user
from core.database import get_db
from core.email import set_person_email
from core.push import push_to_club_admins
from core.refresh import (
    get_family_auth_time,
    issue_session,
    revoke_all_for_user,
    revoke_refresh_token,
    rotate_refresh_session,
)
from core.security import (
    PASSWORD_MAX_LENGTH,
    create_access_token,
    get_password_hash,
    password_needs_rehash,
    verify_password,
)
from core.avatars import InvalidAvatar, is_data_uri, store_avatar
from core.storage import get_storage, key_from_url
from models.user import User, UserPasskey, UserRole, InviteToken, PasswordResetToken

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(TrimmedModel):
    email: str
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)


class RegisterRequest(TrimmedModel):
    token: str
    name: Optional[str] = None
    username: str
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)


class UpdateLocaleRequest(TrimmedModel):
    locale: str  # "de" | "en"


UI_DESIGNS = ("classic", "new")


class UpdateDesignRequest(TrimmedModel):
    design: str  # one of UI_DESIGNS


def _user_dict(u: User, db: Optional[Session] = None) -> dict:
    birth_date = None
    birthday_opt_out = False
    if db is not None and u.regular_member_id is not None:
        from models.evening import RegularMember
        rm = db.query(RegularMember).filter(RegularMember.id == u.regular_member_id).first()
        if rm is not None:
            birth_date = rm.birth_date.isoformat() if rm.birth_date else None
            birthday_opt_out = bool(rm.birthday_opt_out)
    return {
        "id": u.id,
        "email": u.email,
        "username": u.username,
        "name": u.name,
        "role": u.primary_role.value,
        "roles": sorted(list(u.all_roles)),
        "club_id": u.club_id,
        "preferred_locale": u.preferred_locale,
        "ui_design": u.ui_design or "new",
        "avatar": u.avatar,
        "regular_member_id": u.regular_member_id,
        "birth_date": birth_date,
        "birthday_opt_out": birthday_opt_out,
    }


@router.post("/login")
def login(req: LoginRequest, request: Request, db: Session = Depends(get_db)):
    # Accept email or username in the email field; compare case-insensitively
    identifier = req.email.strip().lower()
    user = (db.query(User).filter(User.email == identifier).first()
            or db.query(User).filter(User.username == identifier).first())
    if not user or not verify_password(req.password, user.hashed_password):
        logger.warning("Failed login attempt for identifier: %s", identifier)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if not user.is_active:
        logger.warning("Login attempt for deactivated account: %s (user_id=%s)", identifier, user.id)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account deactivated")
    if password_needs_rehash(user.hashed_password):
        # Upgrade an old (bcrypt or weaker Argon2) hash while the plain password is at hand;
        # issue_session commits it together with the new session.
        user.hashed_password = get_password_hash(req.password)
        logger.info("Password hash upgraded for user_id=%s", user.id)
    token, refresh, _ = issue_session(db, user, user_agent=request.headers.get("user-agent"))
    logger.info("User logged in: %s (user_id=%s)", user.email, user.id)
    return {"access_token": token, "refresh_token": refresh, "user": _user_dict(user, db)}


class RefreshRequest(TrimmedModel):
    refresh_token: str


@router.post("/refresh")
def refresh_session(req: RefreshRequest, request: Request, db: Session = Depends(get_db)):
    """Exchange a refresh token for a fresh access token and its successor.

    Public by design — the refresh token *is* the credential, and the caller
    reaches here precisely because its access token is no longer accepted.
    """
    result = rotate_refresh_session(db, req.refresh_token,
                                    user_agent=request.headers.get("user-agent"))
    if not result:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Invalid or expired refresh token")
    user, new_refresh, family_id = result
    return {
        "access_token": create_access_token({
            "sub": str(user.id),
            "sid": family_id,
            "auth_time": get_family_auth_time(db, family_id),
        }),
        "refresh_token": new_refresh,
        "user": _user_dict(user, db),
    }


class LogoutRequest(TrimmedModel):
    refresh_token: Optional[str] = None
    all_devices: bool = False


@router.post("/logout")
def logout(req: LogoutRequest, db: Session = Depends(get_db)):
    """Revoke the caller's refresh token, ending the session server-side.

    Deliberately unauthenticated and always ``{"ok": true}``: logging out is
    exactly the moment an access token may already have expired, and a logout
    that can fail is a logout users learn to distrust. Only the bearer of the
    token can revoke anything, so there is nothing to enumerate.
    """
    if not req.refresh_token:
        return {"ok": True}
    if req.all_devices:
        from core.refresh import hash_refresh_token
        from models.user import RefreshToken as _RT
        row = db.query(_RT).filter(_RT.token_hash == hash_refresh_token(req.refresh_token)).first()
        if row:
            revoke_all_for_user(db, row.user_id)
        return {"ok": True}
    revoke_refresh_token(db, req.refresh_token)
    return {"ok": True}


@router.get("/me")
def get_me(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return _user_dict(current_user, db)


@router.patch("/locale")
def update_locale(req: UpdateLocaleRequest, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    current_user.preferred_locale = req.locale
    db.commit()
    return {"ok": True}


@router.patch("/design")
def update_design(req: UpdateDesignRequest, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    """Each member picks the classic or the new look for themselves; it follows them across devices."""
    if req.design not in UI_DESIGNS:
        raise HTTPException(400, "Unknown design")
    current_user.ui_design = req.design
    db.commit()
    return {"ok": True}


class UpdateAvatarRequest(TrimmedModel):
    avatar: Optional[str] = None  # base64 data URI (stored as a file) or null to remove


@router.patch("/avatar")
def update_avatar(req: UpdateAvatarRequest, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    new_avatar = req.avatar or None
    if is_data_uri(new_avatar):
        try:
            new_avatar = store_avatar(current_user.id, new_avatar)
        except InvalidAvatar as exc:
            raise HTTPException(400, str(exc))
    elif new_avatar is not None and new_avatar != current_user.avatar:
        raise HTTPException(400, "Unsupported avatar format")
    old_key = key_from_url(current_user.avatar)
    if old_key and not old_key.startswith(f"avatars/avatar_{current_user.id}_"):
        old_key = None  # only ever delete this user's own avatar objects
    current_user.avatar = new_avatar
    current_user.avatar_legacy = None  # a fresh choice supersedes any pre-migration copy
    db.commit()
    if old_key and old_key != key_from_url(new_avatar):
        get_storage().delete(old_key)
    return _user_dict(current_user, db)


class UpdateProfileRequest(TrimmedModel):
    name: Optional[str] = None
    username: Optional[str] = None
    email: Optional[str] = None
    current_password: Optional[str] = Field(default=None, max_length=PASSWORD_MAX_LENGTH)
    new_password: Optional[str] = Field(default=None, max_length=PASSWORD_MAX_LENGTH)
    birth_date: Optional[str] = None  # YYYY-MM-DD or "" to clear
    birthday_opt_out: Optional[bool] = None


@router.patch("/profile")
def update_profile(req: UpdateProfileRequest, request: Request, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    """Update display name, username, login email, and/or password."""
    if req.name is not None:
        current_user.name = req.name.strip()

    if req.username is not None:
        uname = req.username.strip().lower()
        if uname:
            existing = db.query(User).filter(User.username == uname, User.id != current_user.id).first()
            if existing:
                raise HTTPException(status_code=400, detail="Username wird bereits verwendet")
        current_user.username = uname or None

    if req.email is not None:
        email = req.email.strip().lower()
        if email:
            from models.evening import RegularMember
            member = (db.query(RegularMember).filter(RegularMember.id == current_user.regular_member_id).first()
                      if current_user.regular_member_id else None)
            try:
                set_person_email(db, email, member=member, user=current_user)
            except ValueError:
                raise HTTPException(status_code=400, detail="E-Mail wird bereits verwendet")

    if req.new_password:
        has_email = bool(current_user.email)
        if has_email:
            if not req.current_password or not verify_password(req.current_password, current_user.hashed_password):
                raise HTTPException(status_code=400, detail="Aktuelles Passwort falsch")
        current_user.hashed_password = get_password_hash(req.new_password)

    if "birth_date" in req.model_fields_set or "birthday_opt_out" in req.model_fields_set:
        if not current_user.regular_member_id:
            raise HTTPException(status_code=400, detail="Kein Stammspieler-Profil verknüpft")
        from core.clubtime import wall_now
        from models.evening import RegularMember
        member = db.query(RegularMember).filter(RegularMember.id == current_user.regular_member_id).first()
        if not member:
            raise HTTPException(status_code=404, detail="Mitglied nicht gefunden")
        if "birth_date" in req.model_fields_set:
            if req.birth_date:
                try:
                    parsed_bday = date.fromisoformat(req.birth_date)
                except ValueError:
                    raise HTTPException(status_code=400, detail="Ungültiges Geburtsdatum")
                if parsed_bday < date(1900, 1, 1) or parsed_bday > wall_now().date():
                    raise HTTPException(status_code=400, detail="Ungültiges Geburtsdatum")
                member.birth_date = parsed_bday
            else:
                member.birth_date = None
        if "birthday_opt_out" in req.model_fields_set and req.birthday_opt_out is not None:
            member.birthday_opt_out = bool(req.birthday_opt_out)

    db.commit()
    result = _user_dict(current_user, db)
    if req.new_password:
        # A password change is how you throw someone out who got in. Every
        # existing session dies with it — including this device's, which is
        # immediately handed a replacement so changing your password doesn't
        # log you out of the tab you changed it in.
        revoke_all_for_user(db, current_user.id)
        access, refresh, _ = issue_session(
            db, current_user, user_agent=request.headers.get("user-agent"))
        result["access_token"] = access
        result["refresh_token"] = refresh
        logger.info("Password changed for user_id=%s — all sessions revoked", current_user.id)
    return result


@router.delete("/me")
def delete_own_account(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Self-service account deactivation (soft delete)."""
    ensure_club_retains_admin(db, current_user, will_be_active=False)
    current_user.is_active = False
    current_user.set_roles([UserRole.member])
    db.query(UserPasskey).filter(UserPasskey.user_id == current_user.id).delete(synchronize_session=False)
    db.commit()
    revoke_all_for_user(db, current_user.id)
    return {"ok": True}


class CreateResetTokenRequest(TrimmedModel):
    user_id: int


@router.post("/create-reset-token")
def create_reset_token(req: CreateResetTokenRequest, db: Session = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    """Admin creates a one-time password-reset link for another user."""
    if not current_user.has_role(UserRole.admin):
        raise HTTPException(status_code=403, detail="Admin required")
    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    token_val = secrets.token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=7)
    reset = PasswordResetToken(token=token_val, user_id=user.id,
                               created_by=current_user.id, expires_at=expires)
    db.add(reset)
    db.commit()
    return {"token": token_val, "reset_url": f"/reset?reset={token_val}", "username": user.username}


class ResetPasswordRequest(TrimmedModel):
    token: str
    new_password: str = Field(max_length=PASSWORD_MAX_LENGTH)


@router.post("/reset-password")
def reset_password(req: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Public endpoint — validates reset token and sets new password."""
    reset = db.query(PasswordResetToken).filter(
        PasswordResetToken.token == req.token,
        PasswordResetToken.used_at == None,
        PasswordResetToken.expires_at > datetime.now(UTC),
    ).first()
    if not reset:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    user = db.query(User).filter(User.id == reset.user_id).first()
    if not user:
        raise HTTPException(status_code=400, detail="User not found")
    user.hashed_password = get_password_hash(req.new_password)
    reset.used_at = datetime.now(UTC)
    db.commit()
    # Whoever reset the password now owns the account — cut every session that
    # was open before, including one an attacker may have been sitting on.
    revoke_all_for_user(db, user.id)
    logger.info("Password reset completed for user_id=%s — all sessions revoked", user.id)
    return {"ok": True}


# --- Self-service password reset request -----------------------------------

# In-memory sliding-window rate limiter. Coolify runs a single app container,
# so per-process state is sufficient; it caps abuse (enumeration probes, mail
# floods) without needing shared storage.
_RESET_WINDOW_SECONDS = 3600
_RESET_MAX_PER_EMAIL = 3
_RESET_MAX_PER_IP = 10
_reset_hits: dict[str, list[float]] = {}


def _rate_limited(key: str, max_hits: int, window_seconds: int = _RESET_WINDOW_SECONDS) -> bool:
    """Record a hit for ``key``; return True if it exceeds ``max_hits`` per window."""
    now = time.monotonic()
    cutoff = now - window_seconds
    if len(_reset_hits) > 2000:
        stale = [k for k, v in _reset_hits.items() if not v or v[-1] <= cutoff]
        for k in stale:
            _reset_hits.pop(k, None)
    hits = [ts for ts in _reset_hits.get(key, []) if ts > cutoff]
    if len(hits) >= max_hits:
        _reset_hits[key] = hits
        return True
    hits.append(now)
    _reset_hits[key] = hits
    return False


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


class RequestPasswordResetRequest(TrimmedModel):
    email: str


@router.post("/request-password-reset")
def request_password_reset(req: RequestPasswordResetRequest, request: Request,
                           background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """Public self-service password reset request.

    Always returns a generic response so it never reveals whether an account or
    email exists (no enumeration). When the address matches an active account
    with a real email and a club that has SMTP configured, a one-time,
    time-limited reset link is emailed via the club's own mail server.
    """
    generic = {"ok": True}
    email = (req.email or "").strip().lower()
    if not email:
        return generic
    ip = _client_ip(request)
    # Rate-limit both dimensions; check IP first so a flood can't sidestep it by
    # varying the email. Silently drop when over the limit — same generic reply.
    if _rate_limited(f"ip:{ip}", _RESET_MAX_PER_IP):
        logger.warning("Password reset rate-limited for ip=%s", ip)
        return generic
    if _rate_limited(f"email:{email}", _RESET_MAX_PER_EMAIL):
        logger.warning("Password reset rate-limited for email")
        return generic

    user = db.query(User).filter(User.email == email).first()
    if not user or not user.is_active or not user.email:
        return generic

    from core.email import get_club_email_config, email_theme, send_password_reset_email
    cfg = get_club_email_config(user.club) if user.club else None
    if not cfg:
        # No mail server configured for the club — nothing we can deliver.
        return generic

    token_val = secrets.token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(hours=1)
    reset = PasswordResetToken(token=token_val, user_id=user.id, expires_at=expires)
    db.add(reset)
    db.commit()

    reset_url = f"/?reset={token_val}"
    background_tasks.add_task(
        send_password_reset_email, cfg, user.email, reset_url,
        email_theme(user.club), user.preferred_locale,
    )
    logger.info("Self-service password reset requested for user_id=%s", user.id)
    return generic


@router.post("/invite")
def create_invite(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    # Club admin or superadmin can create invites
    if not current_user.has_role(UserRole.admin):
        raise HTTPException(status_code=403, detail="Admin required to create invites")
    token_val = secrets.token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=7)
    invite = InviteToken(token=token_val, club_id=current_user.club_id,
                         created_by=current_user.id, expires_at=expires)
    db.add(invite)
    db.commit()
    return {"token": token_val, "expires_at": expires.isoformat(),
            "invite_url": f"/join?token={token_val}"}


@router.get("/invite-info")
def get_invite_info(token: str, db: Session = Depends(get_db)):
    """Return public info about an invite token — used to pre-fill the registration form."""
    invite = db.query(InviteToken).filter(
        InviteToken.token == token,
        InviteToken.used_at == None,
        InviteToken.expires_at > datetime.now(UTC)
    ).first()
    if not invite:
        raise HTTPException(status_code=400, detail="Invalid or expired invite token")
    result: dict = {"valid": True, "member_name": None}
    if invite.regular_member_id:
        from models.evening import RegularMember
        member = db.query(RegularMember).filter(RegularMember.id == invite.regular_member_id).first()
        if member:
            result["member_name"] = member.name
    return result


@router.post("/register")
def register_with_invite(req: RegisterRequest,
                         request: Request,
                         background_tasks: BackgroundTasks,
                         db: Session = Depends(get_db)):
    invite = db.query(InviteToken).filter(
        InviteToken.token == req.token,
        InviteToken.used_at == None,
        InviteToken.expires_at > datetime.now(UTC)
    ).first()
    if not invite:
        raise HTTPException(status_code=400, detail="Invalid or expired invite token")
    # For member invites, use the RegularMember's name
    name = req.name
    if invite.regular_member_id and not name:
        from models.evening import RegularMember
        member = db.query(RegularMember).filter(RegularMember.id == invite.regular_member_id).first()
        if member:
            name = member.name
    if not name:
        raise HTTPException(status_code=400, detail="Name required")
    uname = req.username.strip().lower()
    if db.query(User).filter(User.username == uname).first():
        raise HTTPException(status_code=400, detail="Username wird bereits verwendet")
    user = User(
        name=name,
        username=uname,
        hashed_password=get_password_hash(req.password),
        roles=[UserRole.member.value],
        club_id=invite.club_id,
        regular_member_id=invite.regular_member_id,
    )
    db.add(user)
    db.flush()
    if invite.regular_member_id:
        # An address the club stored for the person becomes the account's (unless taken elsewhere)
        from models.evening import RegularMember
        known = db.query(RegularMember).filter(RegularMember.id == invite.regular_member_id).first()
        if known and known.email:
            try:
                set_person_email(db, known.email, user=user)
            except ValueError:
                pass
    # If this is a generic invite (not member-specific), auto-create a roster entry
    if not invite.regular_member_id and user.club_id:
        from models.evening import RegularMember
        member = RegularMember(club_id=user.club_id, name=user.name)
        db.add(member)
        db.flush()
        user.regular_member_id = member.id
    invite.used_at = datetime.now(UTC)
    invite.used_by = user.id
    db.commit()
    if user.club_id:
        background_tasks.add_task(
            push_to_club_admins,
            db,
            user.club_id,
            "👋 Neues Mitglied",
            f"{user.name} ist dem Verein beigetreten.",
            f"/#club:members?member={user.regular_member_id}&memberName={member.nickname or member.name}",
            category="members",
        )
    token, refresh, _ = issue_session(db, user, user_agent=request.headers.get("user-agent"))
    return {"access_token": token, "refresh_token": refresh, "user": _user_dict(user, db)}
