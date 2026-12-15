"""Active session management and WebAuthn passkey endpoints."""
from datetime import datetime, UTC
from typing import Any, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import Field
from sqlalchemy.orm import Session

from api.deps import get_current_user, security
from api.v1.auth import _client_ip, _rate_limited, _user_dict
from core import passkeys as passkey_service
from core.database import get_db
from core.push import push_to_user
from core.refresh import (
    hash_refresh_token,
    issue_session,
    list_active_sessions,
    revoke_other_sessions,
    revoke_user_session,
)
from core.schemas import TrimmedModel
from core.security import PASSWORD_MAX_LENGTH, decode_token, verify_password
from models.user import RefreshToken, User, UserPasskey

router = APIRouter(prefix="/auth", tags=["auth"])

_PASSKEY_LOGIN_WINDOW = 600
_PASSKEY_LOGIN_MAX_PER_IP = 30
_REAUTH_MAX_AGE_SECONDS = 300


def _current_sid(credentials: HTTPAuthorizationCredentials) -> Optional[str]:
    payload = decode_token(credentials.credentials)
    if not payload:
        return None
    sid = payload.get("sid")
    return str(sid) if sid else None


def _require_recent_auth(
    current_user: User,
    credentials: HTTPAuthorizationCredentials,
    current_password: Optional[str],
) -> None:
    """Require either a fresh interactive login (``auth_time`` <= 5m) or valid ``current_password``."""
    if current_password is not None:
        if not verify_password(current_password, current_user.hashed_password):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="invalid_password")
        return
    payload = decode_token(credentials.credentials) or {}
    auth_time = payload.get("auth_time")
    if isinstance(auth_time, (int, float)):
        age = datetime.now(UTC).timestamp() - float(auth_time)
        if 0 <= age <= _REAUTH_MAX_AGE_SECONDS:
            return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="reauth_required")


def _passkey_dict(pk: UserPasskey) -> dict[str, Any]:
    return {
        "id": pk.id,
        "name": pk.name,
        "transports": pk.transports.split(",") if pk.transports else [],
        "backup_eligible": pk.backup_eligible,
        "backup_state": pk.backup_state,
        "created_at": pk.created_at.isoformat() if pk.created_at else None,
        "last_used_at": pk.last_used_at.isoformat() if pk.last_used_at else None,
    }


# ── Active sessions ──────────────────────────────────────────────────────────

@router.get("/sessions")
def get_active_sessions(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all active refresh-token login sessions for the signed-in user."""
    return list_active_sessions(db, current_user.id, current_family_id=_current_sid(credentials))


class RevokeOtherSessionsRequest(TrimmedModel):
    refresh_token: Optional[str] = None


@router.post("/sessions/revoke-others")
def revoke_other_user_sessions(
    req: Optional[RevokeOtherSessionsRequest] = None,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Sign out every other device while keeping the current session alive."""
    sid = _current_sid(credentials)
    if not sid and req and req.refresh_token:
        row = db.query(RefreshToken).filter(
            RefreshToken.user_id == current_user.id,
            RefreshToken.token_hash == hash_refresh_token(req.refresh_token),
            RefreshToken.revoked_at.is_(None),
        ).first()
        if row:
            sid = row.family_id
    if not sid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current session cannot be identified — please re-login",
        )
    revoked = revoke_other_sessions(db, current_user.id, sid)
    return {"ok": True, "revoked": revoked}


@router.delete("/sessions/{family_id}")
def revoke_single_session(
    family_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Sign out one specific session belonging to the signed-in user."""
    revoked = revoke_user_session(db, current_user.id, family_id)
    if not revoked:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    return {"ok": True, "revoked": revoked}


# ── Passkeys (WebAuthn) ──────────────────────────────────────────────────────

@router.get("/passkeys")
def list_passkeys(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (db.query(UserPasskey)
            .filter(UserPasskey.user_id == current_user.id)
            .order_by(UserPasskey.created_at.desc(), UserPasskey.id.desc())
            .all())
    return [_passkey_dict(pk) for pk in rows]


class PasskeyReauthRequest(TrimmedModel):
    current_password: Optional[str] = Field(default=None, max_length=PASSWORD_MAX_LENGTH)


@router.post("/passkeys/register/begin")
def passkey_register_begin(
    request: Request,
    req: Optional[PasskeyReauthRequest] = None,
    x_current_password: Optional[str] = Header(default=None),
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pwd = (req.current_password if req and req.current_password is not None else x_current_password)
    _require_recent_auth(current_user, credentials, pwd)
    return passkey_service.begin_registration(db, current_user, request)


class PasskeyRegisterFinishRequest(TrimmedModel):
    challenge_id: str
    credential: Any
    name: Optional[str] = None
    current_password: Optional[str] = Field(default=None, max_length=PASSWORD_MAX_LENGTH)


@router.post("/passkeys/register/finish")
def passkey_register_finish(
    req: PasskeyRegisterFinishRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    x_current_password: Optional[str] = Header(default=None),
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pwd = req.current_password if req.current_password is not None else x_current_password
    _require_recent_auth(current_user, credentials, pwd)
    pk = passkey_service.finish_registration(
        db,
        current_user,
        request,
        challenge_id=req.challenge_id,
        credential=req.credential,
        name=req.name,
    )
    background_tasks.add_task(
        push_to_user,
        db,
        current_user.id,
        "🔑 Neuer Passkey hinzugefügt",
        f"Für dein Konto wurde der Passkey „{pk.name}“ eingerichtet.",
        "/profile?tab=account",
        category="security",
    )
    return _passkey_dict(pk)


class UpdatePasskeyRequest(TrimmedModel):
    name: str
    current_password: Optional[str] = Field(default=None, max_length=PASSWORD_MAX_LENGTH)


@router.patch("/passkeys/{passkey_id}")
def update_passkey(
    passkey_id: int,
    req: UpdatePasskeyRequest,
    x_current_password: Optional[str] = Header(default=None),
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pwd = req.current_password if req.current_password is not None else x_current_password
    _require_recent_auth(current_user, credentials, pwd)
    pk = db.query(UserPasskey).filter(
        UserPasskey.id == passkey_id,
        UserPasskey.user_id == current_user.id,
    ).first()
    if not pk:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Passkey not found")
    name = req.name.strip()[:100]
    if not name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Name required")
    pk.name = name
    db.commit()
    db.refresh(pk)
    return _passkey_dict(pk)


@router.delete("/passkeys/{passkey_id}")
def delete_passkey(
    passkey_id: int,
    x_current_password: Optional[str] = Header(default=None),
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_recent_auth(current_user, credentials, x_current_password)
    pk = db.query(UserPasskey).filter(
        UserPasskey.id == passkey_id,
        UserPasskey.user_id == current_user.id,
    ).first()
    if not pk:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Passkey not found")
    db.delete(pk)
    db.commit()
    return {"ok": True}


@router.post("/passkeys/login/begin")
def passkey_login_begin(request: Request, db: Session = Depends(get_db)):
    if _rate_limited(f"passkey-begin:{_client_ip(request)}", _PASSKEY_LOGIN_MAX_PER_IP, _PASSKEY_LOGIN_WINDOW):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many requests")
    return passkey_service.begin_authentication(db, request)


class PasskeyLoginFinishRequest(TrimmedModel):
    challenge_id: str
    credential: Any


@router.post("/passkeys/login/finish")
def passkey_login_finish(
    req: PasskeyLoginFinishRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    user, _pk = passkey_service.finish_authentication(
        db,
        request,
        challenge_id=req.challenge_id,
        credential=req.credential,
    )
    token, refresh, _ = issue_session(db, user, user_agent=request.headers.get("user-agent"))
    return {"access_token": token, "refresh_token": refresh, "user": _user_dict(user, db)}
