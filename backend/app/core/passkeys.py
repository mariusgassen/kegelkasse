"""WebAuthn / FIDO2 passkey registration and authentication helpers."""
import json
import logging
import secrets
import uuid
from datetime import datetime, timedelta, UTC
from typing import Any, Optional
from urllib.parse import urlparse

from fastapi import HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
import webauthn
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.exceptions import (
    InvalidAuthenticationResponse,
    InvalidJSONStructure,
    InvalidRegistrationResponse,
    WebAuthnException,
)
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from core.config import settings
from core.refresh import parse_user_agent
from models.user import User, UserPasskey, WebAuthnChallenge

logger = logging.getLogger(__name__)

CHALLENGE_TTL_MINUTES = 5
RP_NAME = "Kegelkasse"

_TRANSPORT_MAP = {t.value: t for t in AuthenticatorTransport}


def resolve_rp_and_origin(request: Request) -> tuple[str, str, str]:
    """Resolve and validate ``(rp_id, rp_name, origin)`` for WebAuthn.

    In production, strictly pin to ``settings.APP_BASE_URL`` (fail closed if
    unconfigured) so neither client-controlled ``Host`` headers nor per-club
    settings can widen the trusted Relying Party origin.
    """
    base_url = (settings.APP_BASE_URL or "").strip().rstrip("/")
    origin_hdr = (request.headers.get("origin") or "").strip().rstrip("/")

    if settings.ENVIRONMENT == "production":
        if not base_url:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Passkeys require APP_BASE_URL to be configured",
            )
        parsed_base = urlparse(base_url)
        if parsed_base.scheme != "https" or not parsed_base.netloc or not parsed_base.hostname:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Invalid APP_BASE_URL configuration",
            )
        expected_origin = f"{parsed_base.scheme}://{parsed_base.netloc}"
        if origin_hdr and origin_hdr != expected_origin:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Untrusted origin")
        return parsed_base.hostname.lower(), RP_NAME, expected_origin

    # Non-production (development / test)
    if base_url:
        parsed_base = urlparse(base_url)
        if parsed_base.scheme and parsed_base.netloc and parsed_base.hostname:
            expected_origin = f"{parsed_base.scheme}://{parsed_base.netloc}"
            if not origin_hdr or origin_hdr == expected_origin:
                return parsed_base.hostname.lower(), RP_NAME, expected_origin

    if origin_hdr:
        parsed = urlparse(origin_hdr)
        hostname = (parsed.hostname or "").lower()
        # Browsers forbid IP literals (like 127.0.0.1) as WebAuthn rp_id.
        if parsed.scheme not in ("http", "https") or not parsed.netloc or hostname != "localhost":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Untrusted origin")
        return hostname, RP_NAME, f"{parsed.scheme}://{parsed.netloc}"

    # Headless unit tests without an Origin header fall back to request host or localhost
    raw_host = (request.headers.get("host") or request.url.netloc or "localhost").split(":")[0].lower()
    rp_id = raw_host if raw_host in ("localhost", "testserver") else "localhost"
    proto = request.url.scheme or "http"
    netloc = request.headers.get("host") or request.url.netloc or rp_id
    return rp_id, RP_NAME, f"{proto}://{netloc}"


def _default_passkey_name(user_agent: Optional[str]) -> str:
    ua = parse_user_agent(user_agent)
    os_name = ua["os"]
    browser = ua["browser"]
    if os_name != "unknown" and browser not in ("unknown", "browser", "api_client"):
        return f"{os_name} ({browser})"[:100]
    if os_name != "unknown":
        return os_name[:100]
    return "Passkey"


def _parse_transports(raw: Optional[str]) -> list[AuthenticatorTransport]:
    if not raw:
        return []
    out: list[AuthenticatorTransport] = []
    for item in raw.split(","):
        t = _TRANSPORT_MAP.get(item.strip())
        if t is not None:
            out.append(t)
    return out


def _consume_challenge(
    db: Session,
    *,
    challenge_id: str,
    flow: str,
    origin: str,
    user_id: Optional[int] = None,
) -> WebAuthnChallenge:
    """Atomically claim a single-use challenge row; rejects concurrent/replayed calls."""
    now = datetime.now(UTC)
    query = db.query(WebAuthnChallenge).filter(
        WebAuthnChallenge.id == challenge_id,
        WebAuthnChallenge.flow == flow,
        WebAuthnChallenge.origin == origin,
        WebAuthnChallenge.used_at.is_(None),
        WebAuthnChallenge.expires_at > now,
    )
    if user_id is not None:
        query = query.filter(WebAuthnChallenge.user_id == user_id)
    updated = query.update({WebAuthnChallenge.used_at: now}, synchronize_session=False)
    db.commit()
    if updated != 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired challenge")
    row = db.query(WebAuthnChallenge).filter(WebAuthnChallenge.id == challenge_id).one()
    return row


def begin_registration(db: Session, user: User, request: Request) -> dict[str, Any]:
    rp_id, rp_name, origin = resolve_rp_and_origin(request)
    challenge = secrets.token_bytes(32)
    challenge_b64 = bytes_to_base64url(challenge)
    existing = db.query(UserPasskey).filter(UserPasskey.user_id == user.id).all()
    exclude = [
        PublicKeyCredentialDescriptor(
            id=base64url_to_bytes(pk.credential_id),
            transports=_parse_transports(pk.transports) or None,
        )
        for pk in existing
    ]
    user_label = user.email or user.username or f"user-{user.id}"
    options = webauthn.generate_registration_options(
        rp_id=rp_id,
        rp_name=rp_name,
        user_id=str(user.id).encode("utf-8"),
        user_name=user_label,
        user_display_name=user.name or user_label,
        challenge=challenge,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.PREFERRED,
        ),
        exclude_credentials=exclude or None,
    )
    row = WebAuthnChallenge(
        id=str(uuid.uuid4()),
        challenge=challenge_b64,
        user_id=user.id,
        flow="register",
        rp_id=rp_id,
        origin=origin,
        expires_at=datetime.now(UTC) + timedelta(minutes=CHALLENGE_TTL_MINUTES),
    )
    db.add(row)
    db.commit()
    return {
        "challenge_id": row.id,
        "options": json.loads(webauthn.options_to_json(options)),
    }


def finish_registration(
    db: Session,
    user: User,
    request: Request,
    *,
    challenge_id: str,
    credential: Any,
    name: Optional[str] = None,
) -> UserPasskey:
    if not isinstance(credential, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Malformed passkey credential")
    _rp_id, _rp_name, origin = resolve_rp_and_origin(request)
    challenge_row = _consume_challenge(
        db, challenge_id=challenge_id, flow="register", origin=origin, user_id=user.id
    )
    try:
        verified = webauthn.verify_registration_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(challenge_row.challenge),
            expected_rp_id=challenge_row.rp_id,
            expected_origin=challenge_row.origin,
            require_user_verification=False,
        )
    except (InvalidJSONStructure, InvalidRegistrationResponse, WebAuthnException) as exc:
        logger.warning("Passkey registration failed for user_id=%s: %s", user.id, exc)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Passkey verification failed")

    cred_id_b64 = bytes_to_base64url(verified.credential_id)
    if db.query(UserPasskey).filter(UserPasskey.credential_id == cred_id_b64).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Passkey already registered")

    raw_transports = (credential.get("response") or {}).get("transports") if isinstance(credential.get("response"), dict) else None
    transports_str = (
        ",".join(str(t) for t in raw_transports if t in _TRANSPORT_MAP)
        if isinstance(raw_transports, list) else None
    )
    label = (name or "").strip()[:100] or _default_passkey_name(request.headers.get("user-agent"))
    pk = UserPasskey(
        user_id=user.id,
        credential_id=cred_id_b64,
        public_key=verified.credential_public_key,
        sign_count=verified.sign_count,
        rp_id=challenge_row.rp_id,
        name=label,
        transports=transports_str or None,
        aaguid=verified.aaguid,
        backup_eligible=bool(verified.credential_device_type.value == "multi_device"),
        backup_state=bool(verified.credential_backed_up),
    )
    db.add(pk)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Passkey already registered")
    db.refresh(pk)
    logger.info("Passkey registered for user_id=%s (passkey_id=%s)", user.id, pk.id)
    return pk


def begin_authentication(db: Session, request: Request) -> dict[str, Any]:
    rp_id, _rp_name, origin = resolve_rp_and_origin(request)
    challenge = secrets.token_bytes(32)
    challenge_b64 = bytes_to_base64url(challenge)
    options = webauthn.generate_authentication_options(
        rp_id=rp_id,
        challenge=challenge,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    row = WebAuthnChallenge(
        id=str(uuid.uuid4()),
        challenge=challenge_b64,
        user_id=None,
        flow="login",
        rp_id=rp_id,
        origin=origin,
        expires_at=datetime.now(UTC) + timedelta(minutes=CHALLENGE_TTL_MINUTES),
    )
    db.add(row)
    db.commit()
    return {
        "challenge_id": row.id,
        "options": json.loads(webauthn.options_to_json(options)),
    }


def finish_authentication(
    db: Session,
    request: Request,
    *,
    challenge_id: str,
    credential: Any,
) -> tuple[User, UserPasskey]:
    if not isinstance(credential, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Malformed passkey credential")
    _rp_id, _rp_name, origin = resolve_rp_and_origin(request)
    challenge_row = _consume_challenge(
        db, challenge_id=challenge_id, flow="login", origin=origin
    )
    cred_id = credential.get("id") or credential.get("rawId")
    if not isinstance(cred_id, str) or not cred_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing credential id")

    pk = (db.query(UserPasskey)
          .filter(UserPasskey.credential_id == cred_id, UserPasskey.rp_id == challenge_row.rp_id)
          .first())
    if not pk:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Passkey not recognized")

    try:
        verified = webauthn.verify_authentication_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(challenge_row.challenge),
            expected_rp_id=challenge_row.rp_id,
            expected_origin=challenge_row.origin,
            credential_public_key=pk.public_key,
            credential_current_sign_count=pk.sign_count,
            require_user_verification=True,
        )
    except InvalidJSONStructure as exc:
        logger.warning("Malformed passkey assertion for passkey_id=%s: %s", pk.id, exc)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Malformed passkey credential")
    except (InvalidAuthenticationResponse, WebAuthnException) as exc:
        logger.warning("Passkey authentication failed for passkey_id=%s: %s", pk.id, exc)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Passkey verification failed")

    # Check account active status only after cryptographic signature verification succeeds
    # so unauthenticated probes cannot enumerate deactivated accounts by credential ID.
    user = db.query(User).filter(User.id == pk.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account deactivated")

    pk.sign_count = verified.new_sign_count
    pk.last_used_at = datetime.now(UTC)
    pk.backup_state = bool(verified.credential_backed_up)
    db.commit()
    return user, pk
