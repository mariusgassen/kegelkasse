from datetime import datetime, timedelta, UTC
from typing import Optional

import bcrypt
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from core.config import settings

ALGORITHM = "HS256"

# Upper bound for every password field the API accepts. Argon2 itself has no practical
# limit; this only keeps a client from making the server hash megabytes of input.
PASSWORD_MAX_LENGTH = 128

# New hashes are Argon2id with argon2-cffi's defaults (the RFC 9106 low-memory profile).
# When those defaults change in a future release, `password_needs_rehash` reports the
# old hashes so they are upgraded at the member's next login.
_argon2 = PasswordHasher()

# Hashes written before the switch to Argon2id. They are still verified, and replaced
# with an Argon2id hash on the member's next successful login.
_BCRYPT_PREFIXES = ("$2a$", "$2b$", "$2y$")
# bcrypt only ever looked at the first 72 bytes. Up to 4.x it cut longer input silently;
# 5.x raises instead, so cut it here to keep verifying exactly what was hashed.
_BCRYPT_MAX_BYTES = 72


def _is_bcrypt(hashed: str) -> bool:
    return hashed.startswith(_BCRYPT_PREFIXES)


def verify_password(plain: str, hashed: str) -> bool:
    """Check a password against a stored hash. Never raises; anything unexpected is a mismatch."""
    if not hashed:
        return False
    if _is_bcrypt(hashed):
        try:
            return bcrypt.checkpw(plain.encode()[:_BCRYPT_MAX_BYTES], hashed.encode())
        except ValueError:
            return False
    try:
        return _argon2.verify(hashed, plain)
    except (VerificationError, InvalidHashError):
        return False


def get_password_hash(password: str) -> str:
    return _argon2.hash(password)


def password_needs_rehash(hashed: str) -> bool:
    """True for bcrypt hashes and for Argon2 hashes made with weaker than current parameters."""
    if _is_bcrypt(hashed):
        return True
    try:
        return _argon2.check_needs_rehash(hashed)
    except InvalidHashError:
        return False


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now = datetime.now(UTC)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.setdefault("iat", now)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> Optional[dict]:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
