"""Password hashing (Argon2id with bcrypt fallback), password length limits, JWT handling and
the SECRET_KEY strength check."""
import base64
import hashlib
import hmac
import json
import logging
from datetime import datetime, timedelta, UTC

import bcrypt
import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient

from api.v1.auth import _reset_hits
from core.config import SECRET_KEY_MIN_BYTES, check_secret_key, settings
from core.security import (
    PASSWORD_MAX_LENGTH,
    create_access_token,
    decode_token,
    get_password_hash,
    password_needs_rehash,
    verify_password,
)
from models.user import InviteToken, PasswordResetToken, RefreshToken

LOGIN = "/api/v1/auth/login"
TOO_LONG = "x" * (PASSWORD_MAX_LENGTH + 1)


def _bcrypt_hash(password: bytes) -> str:
    """A hash as the app stored it before the switch to Argon2id (low cost to keep tests fast)."""
    return bcrypt.hashpw(password, bcrypt.gensalt(rounds=4)).decode()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _hs256_token(payload: dict, key: str = None, header: dict = None) -> str:
    """Build an HS256 JWT by hand, the way python-jose wrote them before the switch to PyJWT."""
    header = header or {"alg": "HS256", "typ": "JWT"}
    signing_input = (_b64(json.dumps(header, separators=(",", ":")).encode()) + "."
                     + _b64(json.dumps(payload, separators=(",", ":")).encode()))
    sig = hmac.new((key or settings.SECRET_KEY).encode(), signing_input.encode(), hashlib.sha256).digest()
    return signing_input + "." + _b64(sig)


@pytest.fixture(autouse=True)
def cleanup(db, club):
    _reset_hits.clear()
    yield
    _reset_hits.clear()
    db.query(RefreshToken).delete(synchronize_session=False)
    db.query(InviteToken).delete(synchronize_session=False)
    db.query(PasswordResetToken).delete(synchronize_session=False)
    db.commit()


# ---------------------------------------------------------------------------
# core.security — hashing primitives
# ---------------------------------------------------------------------------

class TestPasswordHashing:
    def test_new_hashes_are_argon2id(self):
        hashed = get_password_hash("geheim")
        assert hashed.startswith("$argon2id$")
        assert verify_password("geheim", hashed)
        assert not verify_password("falsch", hashed)
        assert not password_needs_rehash(hashed)

    def test_bcrypt_hashes_still_verify_and_need_rehash(self):
        hashed = _bcrypt_hash(b"altes-passwort")
        assert verify_password("altes-passwort", hashed)
        assert not verify_password("falsch", hashed)
        assert password_needs_rehash(hashed)

    def test_outdated_argon2_parameters_need_rehash(self):
        weak = PasswordHasher(time_cost=1, memory_cost=8192, parallelism=1).hash("geheim")
        assert verify_password("geheim", weak)
        assert password_needs_rehash(weak)

    def test_long_password_against_bcrypt_never_raises(self):
        # bcrypt >= 5 raises ValueError above 72 bytes; verify must just answer.
        long_pw = "ä" * 100  # 200 bytes
        hashed = _bcrypt_hash(long_pw.encode()[:72])
        assert verify_password(long_pw, hashed)  # matches what bcrypt 4 hashed (first 72 bytes)
        assert not verify_password("b" * 500, hashed)

    def test_long_password_hashes_with_argon2(self):
        long_pw = "b" * 500
        hashed = get_password_hash(long_pw)
        assert verify_password(long_pw, hashed)
        assert not verify_password(long_pw[:72], hashed)  # no silent truncation any more

    @pytest.mark.parametrize("stored", ["", "not-a-hash", "$argon2id$broken", "$2b$12$broken"])
    def test_malformed_hash_is_a_mismatch(self, stored):
        assert verify_password("geheim", stored) is False


# ---------------------------------------------------------------------------
# POST /api/v1/auth/login — transparent upgrade of old hashes
# ---------------------------------------------------------------------------

class TestLoginRehash:
    def test_bcrypt_user_logs_in_and_hash_is_upgraded(self, client: TestClient, db, user):
        user.hashed_password = _bcrypt_hash(b"altes-passwort")
        db.commit()
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": "altes-passwort"})
        assert resp.status_code == 200
        assert resp.json()["access_token"]
        db.refresh(user)
        assert user.hashed_password.startswith("$argon2id$")
        assert verify_password("altes-passwort", user.hashed_password)
        # …and the member can keep logging in with the same password.
        again = client.post(LOGIN, json={"email": "member@test.de", "password": "altes-passwort"})
        assert again.status_code == 200

    def test_long_bcrypt_password_keeps_working_and_is_stored_in_full(self, client: TestClient, db, user):
        # Set under bcrypt 4, which only hashed the first 72 bytes.
        long_pw = "k" * 100
        user.hashed_password = _bcrypt_hash(long_pw.encode()[:72])
        db.commit()
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": long_pw})
        assert resp.status_code == 200
        db.refresh(user)
        assert user.hashed_password.startswith("$argon2id$")
        assert verify_password(long_pw, user.hashed_password)

    def test_outdated_argon2_hash_is_upgraded(self, client: TestClient, db, user):
        user.hashed_password = PasswordHasher(time_cost=1, memory_cost=8192, parallelism=1).hash("geheim")
        db.commit()
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": "geheim"})
        assert resp.status_code == 200
        db.refresh(user)
        assert not password_needs_rehash(user.hashed_password)

    def test_current_hash_is_left_alone(self, client: TestClient, db, user):
        before = user.hashed_password
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": "testpass"})
        assert resp.status_code == 200
        db.refresh(user)
        assert user.hashed_password == before

    def test_wrong_password_does_not_touch_bcrypt_hash(self, client: TestClient, db, user):
        old = _bcrypt_hash(b"altes-passwort")
        user.hashed_password = old
        db.commit()
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": "falsch"})
        assert resp.status_code == 401
        db.refresh(user)
        assert user.hashed_password == old

    def test_deactivated_bcrypt_user_is_not_upgraded(self, client: TestClient, db, user):
        old = _bcrypt_hash(b"altes-passwort")
        user.hashed_password = old
        user.is_active = False
        db.commit()
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": "altes-passwort"})
        assert resp.status_code == 401
        db.refresh(user)
        assert user.hashed_password == old
        user.is_active = True
        db.commit()


# ---------------------------------------------------------------------------
# Password length limit — every password field answers 422, never 500
# ---------------------------------------------------------------------------

class TestPasswordMaxLength:
    def test_login_rejects_too_long_password(self, client: TestClient, user):
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": TOO_LONG})
        assert resp.status_code == 422

    def test_login_accepts_password_at_the_limit(self, client: TestClient, db, user):
        at_limit = "y" * PASSWORD_MAX_LENGTH
        user.hashed_password = get_password_hash(at_limit)
        db.commit()
        resp = client.post(LOGIN, json={"email": "member@test.de", "password": at_limit})
        assert resp.status_code == 200

    def test_register_rejects_too_long_password(self, client: TestClient, db, club, user):
        invite = InviteToken(token="long-pw-invite", club_id=club.id, created_by=user.id,
                             expires_at=datetime.now(UTC) + timedelta(days=1))
        db.add(invite)
        db.commit()
        resp = client.post("/api/v1/auth/register", json={
            "token": "long-pw-invite", "name": "Neu", "username": "neu", "password": TOO_LONG,
        })
        assert resp.status_code == 422
        db.refresh(invite)
        assert invite.used_at is None

    def test_reset_rejects_too_long_password(self, client: TestClient, db, user):
        db.add(PasswordResetToken(token="long-pw-reset", user_id=user.id, created_by=user.id,
                                  expires_at=datetime.now(UTC) + timedelta(days=1)))
        db.commit()
        resp = client.post("/api/v1/auth/reset-password",
                           json={"token": "long-pw-reset", "new_password": TOO_LONG})
        assert resp.status_code == 422

    def test_reset_with_unknown_token_still_400(self, client: TestClient):
        resp = client.post("/api/v1/auth/reset-password", json={"token": "nope", "new_password": "geheim123"})
        assert resp.status_code == 400

    @pytest.mark.parametrize("field", ["new_password", "current_password"])
    def test_profile_rejects_too_long_password(self, client: TestClient, db, user, auth_headers, field):
        before = user.hashed_password
        body = {"current_password": "testpass", "new_password": "neues-passwort", field: TOO_LONG}
        resp = client.patch("/api/v1/auth/profile", json=body, headers=auth_headers)
        assert resp.status_code == 422
        db.refresh(user)
        assert user.hashed_password == before

    def test_profile_requires_auth(self, client: TestClient):
        resp = client.patch("/api/v1/auth/profile", json={"new_password": "neues-passwort"})
        assert resp.status_code == 401

    def test_passkey_reauth_rejects_too_long_password(self, client: TestClient, user, auth_headers):
        resp = client.post("/api/v1/auth/passkeys/register/begin",
                           json={"current_password": TOO_LONG}, headers=auth_headers)
        assert resp.status_code == 422

    def test_passkey_reauth_header_with_long_password_is_403_not_500(self, client: TestClient, db, user,
                                                                       auth_headers):
        user.hashed_password = _bcrypt_hash(b"testpass")
        db.commit()
        resp = client.post("/api/v1/auth/passkeys/register/begin",
                           headers={**auth_headers, "X-Current-Password": "z" * 300})
        assert resp.status_code == 403
        assert resp.json()["detail"] == "invalid_password"


# ---------------------------------------------------------------------------
# JWTs (PyJWT) — tokens from before the switch stay valid, bad ones are 401
# ---------------------------------------------------------------------------

class TestJwt:
    def test_token_round_trip_keeps_claims(self):
        token = create_access_token({"sub": "7", "sid": "fam", "auth_time": 1700000000})
        payload = decode_token(token)
        assert payload["sub"] == "7"
        assert payload["sid"] == "fam"
        assert payload["auth_time"] == 1700000000
        assert isinstance(payload["iat"], int) and isinstance(payload["exp"], int)
        assert payload["exp"] - payload["iat"] == settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60

    def test_token_in_previous_format_is_accepted(self, client: TestClient, user):
        now = int(datetime.now(UTC).timestamp())
        legacy = _hs256_token({"sub": str(user.id), "iat": now, "exp": now + 600})
        assert decode_token(legacy)["sub"] == str(user.id)
        resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {legacy}"})
        assert resp.status_code == 200

    def test_expired_token_is_401(self, client: TestClient, user):
        token = create_access_token({"sub": str(user.id)}, expires_delta=timedelta(seconds=-1))
        assert decode_token(token) is None
        resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 401

    def test_wrong_signature_is_401(self, client: TestClient, user):
        now = int(datetime.now(UTC).timestamp())
        forged = _hs256_token({"sub": str(user.id), "iat": now, "exp": now + 600},
                              key="some-other-key-that-is-long-enough-1234")
        assert decode_token(forged) is None
        resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {forged}"})
        assert resp.status_code == 401

    def test_unsigned_token_is_401(self, client: TestClient, user):
        now = int(datetime.now(UTC).timestamp())
        payload = {"sub": str(user.id), "iat": now, "exp": now + 600}
        unsigned = (_b64(json.dumps({"alg": "none", "typ": "JWT"}).encode()) + "."
                    + _b64(json.dumps(payload).encode()) + ".")
        assert decode_token(unsigned) is None
        resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {unsigned}"})
        assert resp.status_code == 401

    @pytest.mark.parametrize("token", ["", "garbage", "a.b.c", "x" * 2000])
    def test_malformed_token_decodes_to_none(self, token):
        assert decode_token(token) is None

    def test_malformed_token_is_401(self, client: TestClient):
        resp = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer not.a.jwt"})
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# SECRET_KEY strength check
# ---------------------------------------------------------------------------

class TestSecretKeyCheck:
    def test_short_key_logs_critical(self, caplog):
        with caplog.at_level(logging.CRITICAL, logger="core.config"):
            assert check_secret_key("too-short") is False
        assert any(r.levelno == logging.CRITICAL and "SECRET_KEY" in r.getMessage() for r in caplog.records)
        assert "too-short" not in caplog.text  # never log the key itself

    def test_key_length_counts_bytes(self, caplog):
        # 16 two-byte characters = 32 bytes
        with caplog.at_level(logging.CRITICAL, logger="core.config"):
            assert check_secret_key("ä" * 16) is True
            assert check_secret_key("a" * (SECRET_KEY_MIN_BYTES - 1)) is False

    def test_long_key_is_accepted_quietly(self, caplog):
        with caplog.at_level(logging.WARNING, logger="core.config"):
            assert check_secret_key("k" * SECRET_KEY_MIN_BYTES) is True
        assert caplog.records == []

    def test_test_environment_key_is_strong_enough(self):
        assert check_secret_key(settings.SECRET_KEY) is True
