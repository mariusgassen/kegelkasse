"""Tests for active session management and WebAuthn passkeys."""
import hashlib
import json
import struct
from datetime import datetime, timedelta, UTC

import cbor2
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from webauthn.helpers import bytes_to_base64url

from api.v1.auth import _reset_hits
from core.config import settings
from core.refresh import hash_refresh_token, parse_user_agent, purge_expired
from core.security import create_access_token
from models.user import RefreshToken, UserPasskey, WebAuthnChallenge


@pytest.fixture()
def user_token(user):
    return create_access_token({"sub": str(user.id), "auth_time": int(datetime.now(UTC).timestamp())})


@pytest.fixture()
def second_user_token(second_user):
    return create_access_token({"sub": str(second_user.id), "auth_time": int(datetime.now(UTC).timestamp())})


@pytest.fixture(autouse=True)
def cleanup_passkeys_and_sessions(db, club):
    _reset_hits.clear()
    yield
    _reset_hits.clear()
    db.query(WebAuthnChallenge).delete(synchronize_session=False)
    db.query(UserPasskey).delete(synchronize_session=False)
    db.query(RefreshToken).delete(synchronize_session=False)
    db.commit()


def _login(client: TestClient, email: str = "member@test.de", password: str = "testpass",
           ua: str = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15") -> dict:
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
        headers={"User-Agent": ua},
    )
    assert resp.status_code == 200
    return resp.json()


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _build_authenticator_key():
    """Create a real P-256 EC keypair + COSE public key + WebAuthn credential helper."""
    private_key = ec.generate_private_key(ec.SECP256R1())
    pub = private_key.public_key().public_numbers()
    x_bytes = pub.x.to_bytes(32, "big")
    y_bytes = pub.y.to_bytes(32, "big")
    cose_key = cbor2.dumps({
        1: 2,     # kty: EC2
        3: -7,    # alg: ES256
        -1: 1,    # crv: P-256
        -2: x_bytes,
        -3: y_bytes,
    })
    cred_id = b"test-cred-id-1234567890"
    aaguid = b"\x00" * 16
    return private_key, cose_key, cred_id, aaguid


def _make_registration_credential(options: dict, origin: str, private_key, cose_key: bytes,
                                  cred_id: bytes, aaguid: bytes) -> dict:
    rp_id = options["rp"]["id"]
    rp_id_hash = hashlib.sha256(rp_id.encode("utf-8")).digest()
    # flags: UP (0x01) | UV (0x04) | AT (0x40) | BE (0x08) | BS (0x10) = 0x5d
    flags = bytes([0x5D])
    sign_count = struct.pack(">I", 0)
    attested_cred_data = aaguid + struct.pack(">H", len(cred_id)) + cred_id + cose_key
    auth_data = rp_id_hash + flags + sign_count + attested_cred_data
    attestation_obj = cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": auth_data})
    client_data = json.dumps({
        "type": "webauthn.create",
        "challenge": options["challenge"],
        "origin": origin,
        "crossOrigin": False,
    }).encode("utf-8")
    cred_id_b64 = bytes_to_base64url(cred_id)
    return {
        "id": cred_id_b64,
        "rawId": cred_id_b64,
        "type": "public-key",
        "response": {
            "clientDataJSON": bytes_to_base64url(client_data),
            "attestationObject": bytes_to_base64url(attestation_obj),
            "transports": ["internal", "hybrid"],
        },
    }


def _make_assertion_credential(options: dict, origin: str, private_key, cred_id: bytes,
                               user_id: int, sign_count: int = 1) -> dict:
    rp_id = options["rpId"]
    rp_id_hash = hashlib.sha256(rp_id.encode("utf-8")).digest()
    flags = bytes([0x1D])  # UP | UV | BE | BS
    auth_data = rp_id_hash + flags + struct.pack(">I", sign_count)
    client_data = json.dumps({
        "type": "webauthn.get",
        "challenge": options["challenge"],
        "origin": origin,
        "crossOrigin": False,
    }).encode("utf-8")
    client_data_hash = hashlib.sha256(client_data).digest()
    sig = private_key.sign(auth_data + client_data_hash, ec.ECDSA(hashes.SHA256()))
    cred_id_b64 = bytes_to_base64url(cred_id)
    return {
        "id": cred_id_b64,
        "rawId": cred_id_b64,
        "type": "public-key",
        "response": {
            "clientDataJSON": bytes_to_base64url(client_data),
            "authenticatorData": bytes_to_base64url(auth_data),
            "signature": bytes_to_base64url(sig),
            "userHandle": bytes_to_base64url(str(user_id).encode("utf-8")),
        },
    }


# ---------------------------------------------------------------------------
# User-Agent parser
# ---------------------------------------------------------------------------

class TestUserAgentParser:
    def test_parses_common_clients(self):
        assert parse_user_agent(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"
        ) == {"browser": "Safari", "os": "iPhone", "device_type": "mobile"}
        assert parse_user_agent(
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
        ) == {"browser": "Chrome", "os": "Linux", "device_type": "desktop"}
        assert parse_user_agent(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0.0.0"
        ) == {"browser": "Edge", "os": "Windows", "device_type": "desktop"}
        assert parse_user_agent(None) == {"browser": "unknown", "os": "unknown", "device_type": "unknown"}


# ---------------------------------------------------------------------------
# Active sessions
# ---------------------------------------------------------------------------

class TestActiveSessions:
    def test_requires_auth(self, client: TestClient):
        assert client.get("/api/v1/auth/sessions").status_code == 401
        assert client.delete("/api/v1/auth/sessions/abc").status_code == 401
        assert client.post("/api/v1/auth/sessions/revoke-others").status_code == 401

    def test_lists_sessions_with_current_first(self, client: TestClient, user):
        s1 = _login(client, ua="Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0 Safari/537.36")
        s2 = _login(client, ua="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15")

        resp = client.get("/api/v1/auth/sessions", headers=_headers(s2["access_token"]))
        assert resp.status_code == 200
        items = resp.json()
        assert len(items) == 2
        assert items[0]["is_current"] is True
        assert items[0]["os"] == "iPhone"
        assert items[0]["browser"] == "Safari"
        assert items[1]["is_current"] is False
        assert items[1]["os"] == "Linux"
        assert items[1]["browser"] == "Chrome"
        assert s1["refresh_token"] != s2["refresh_token"]

    def test_revoke_single_session_invalidates_refresh(self, client: TestClient, user):
        s1 = _login(client, ua="Mozilla/5.0 (X11; Linux x86_64) Firefox/132.0")
        s2 = _login(client, ua="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15")

        sessions = client.get("/api/v1/auth/sessions", headers=_headers(s2["access_token"])).json()
        other_id = next(s["id"] for s in sessions if not s["is_current"])

        del_resp = client.delete(f"/api/v1/auth/sessions/{other_id}", headers=_headers(s2["access_token"]))
        assert del_resp.status_code == 200
        assert del_resp.json()["ok"] is True

        # Revoked session cannot refresh anymore AND its access token is immediately rejected
        assert client.get("/api/v1/auth/me", headers=_headers(s1["access_token"])).status_code == 401
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s1["refresh_token"]}).status_code == 401
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s2["refresh_token"]}).status_code == 200

        # Deleting again or deleting unknown returns 404
        assert client.delete(f"/api/v1/auth/sessions/{other_id}", headers=_headers(s2["access_token"])).status_code == 404

    def test_cannot_revoke_another_users_session(self, client: TestClient, user, second_user, second_user_token):
        s1 = _login(client)
        sessions = client.get("/api/v1/auth/sessions", headers=_headers(s1["access_token"])).json()
        target_id = sessions[0]["id"]

        resp = client.delete(f"/api/v1/auth/sessions/{target_id}", headers=_headers(second_user_token))
        assert resp.status_code == 404
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s1["refresh_token"]}).status_code == 200

    def test_revoke_other_sessions_keeps_current_alive(self, client: TestClient, user):
        s1 = _login(client)
        s2 = _login(client)
        s3 = _login(client)

        resp = client.post("/api/v1/auth/sessions/revoke-others", headers=_headers(s2["access_token"]))
        assert resp.status_code == 200
        assert resp.json()["revoked"] == 2

        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s1["refresh_token"]}).status_code == 401
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s3["refresh_token"]}).status_code == 401
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s2["refresh_token"]}).status_code == 200

    def test_sid_preserved_across_refresh_and_password_change(self, client: TestClient, user):
        s1 = _login(client)
        s2 = _login(client)
        refreshed = client.post("/api/v1/auth/refresh", json={"refresh_token": s2["refresh_token"]}).json()
        sessions = client.get("/api/v1/auth/sessions", headers=_headers(refreshed["access_token"])).json()
        assert len(sessions) == 2
        assert sessions[0]["is_current"] is True

        # Password change revokes s1 and issues new session + access_token with sid
        pw_res = client.patch(
            "/api/v1/auth/profile",
            headers=_headers(refreshed["access_token"]),
            json={"current_password": "testpass", "new_password": "newpass123"},
        ).json()
        assert pw_res["access_token"]
        assert client.get("/api/v1/auth/me", headers=_headers(s1["access_token"])).status_code == 401
        pw_sessions = client.get("/api/v1/auth/sessions", headers=_headers(pw_res["access_token"])).json()
        assert len(pw_sessions) == 1
        assert pw_sessions[0]["is_current"] is True

    def test_revoke_others_fallback_without_sid(self, client: TestClient, user, user_token):
        s1 = _login(client)
        s2 = _login(client)
        resp = client.post(
            "/api/v1/auth/sessions/revoke-others",
            headers=_headers(user_token),
            json={"refresh_token": s2["refresh_token"]},
        )
        assert resp.status_code == 200
        assert resp.json()["revoked"] == 1
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s1["refresh_token"]}).status_code == 401
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": s2["refresh_token"]}).status_code == 200

    def test_logout_after_refresh_revokes_session_immediately(self, client: TestClient, user):
        s1 = _login(client)
        refreshed = client.post("/api/v1/auth/refresh", json={"refresh_token": s1["refresh_token"]}).json()
        assert client.post("/api/v1/auth/logout", json={"refresh_token": refreshed["refresh_token"]}).status_code == 200
        assert client.get("/api/v1/auth/me", headers=_headers(refreshed["access_token"])).status_code == 401


# ---------------------------------------------------------------------------
# Passkeys (WebAuthn)
# ---------------------------------------------------------------------------

class TestPasskeys:
    def test_passkey_management_requires_auth(self, client: TestClient):
        assert client.get("/api/v1/auth/passkeys").status_code == 401
        assert client.post("/api/v1/auth/passkeys/register/begin").status_code == 401
        assert client.post("/api/v1/auth/passkeys/register/finish",
                           json={"challenge_id": "x", "credential": {}}).status_code == 401
        assert client.patch("/api/v1/auth/passkeys/1", json={"name": "New"}).status_code == 401
        assert client.delete("/api/v1/auth/passkeys/1").status_code == 401

    def test_register_rename_login_and_delete_passkey(self, client: TestClient, db, user, user_token,
                                                      second_user, second_user_token):
        origin = "http://localhost:5173"
        headers = {**_headers(user_token), "Origin": origin,
                   "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15"}
        priv, cose_key, cred_id, aaguid = _build_authenticator_key()

        # 1. Begin registration
        begin = client.post("/api/v1/auth/passkeys/register/begin", headers=headers)
        assert begin.status_code == 200
        begin_data = begin.json()
        assert begin_data["challenge_id"]
        assert begin_data["options"]["rp"]["id"] == "localhost"

        # 2. Finish registration with real cryptographic attestation
        cred = _make_registration_credential(begin_data["options"], origin, priv, cose_key, cred_id, aaguid)
        finish = client.post(
            "/api/v1/auth/passkeys/register/finish",
            headers=headers,
            json={"challenge_id": begin_data["challenge_id"], "credential": cred, "name": "Mein iPhone"},
        )
        assert finish.status_code == 200
        created = finish.json()
        assert created["name"] == "Mein iPhone"
        assert created["backup_eligible"] is True
        assert created["backup_state"] is True
        assert created["last_used_at"] is None

        # Replaying the same challenge fails
        replay = client.post(
            "/api/v1/auth/passkeys/register/finish",
            headers=headers,
            json={"challenge_id": begin_data["challenge_id"], "credential": cred},
        )
        assert replay.status_code == 400

        # Duplicate credential_id with a fresh challenge returns 409
        begin2 = client.post("/api/v1/auth/passkeys/register/begin", headers=headers).json()
        assert any(c["id"] == bytes_to_base64url(cred_id) for c in begin2["options"]["excludeCredentials"])
        cred_dup = _make_registration_credential(begin2["options"], origin, priv, cose_key, cred_id, aaguid)
        dup_resp = client.post(
            "/api/v1/auth/passkeys/register/finish",
            headers=headers,
            json={"challenge_id": begin2["challenge_id"], "credential": cred_dup},
        )
        assert dup_resp.status_code == 409

        # 3. List & rename passkey (and prevent cross-user modification)
        listed = client.get("/api/v1/auth/passkeys", headers=_headers(user_token)).json()
        assert len(listed) == 1
        pk_id = listed[0]["id"]

        assert client.patch(
            f"/api/v1/auth/passkeys/{pk_id}",
            headers=_headers(second_user_token),
            json={"name": "Hacked"},
        ).status_code == 404
        assert client.patch(
            f"/api/v1/auth/passkeys/{pk_id}",
            headers=_headers(user_token),
            json={"name": "   "},
        ).status_code == 400
        renamed = client.patch(
            f"/api/v1/auth/passkeys/{pk_id}",
            headers=_headers(user_token),
            json={"name": "Arbeit-MacBook"},
        )
        assert renamed.status_code == 200
        assert renamed.json()["name"] == "Arbeit-MacBook"

        # 4. Passwordless passkey login
        login_begin = client.post("/api/v1/auth/passkeys/login/begin", headers={"Origin": origin})
        assert login_begin.status_code == 200
        login_begin_data = login_begin.json()
        assert login_begin_data["options"]["rpId"] == "localhost"

        assertion = _make_assertion_credential(login_begin_data["options"], origin, priv, cred_id, user.id, sign_count=1)
        login_finish = client.post(
            "/api/v1/auth/passkeys/login/finish",
            headers={"Origin": origin, "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1.15"},
            json={"challenge_id": login_begin_data["challenge_id"], "credential": assertion},
        )
        assert login_finish.status_code == 200
        auth_data = login_finish.json()
        assert auth_data["access_token"]
        assert auth_data["refresh_token"]
        assert auth_data["user"]["id"] == user.id

        # Session issued by passkey login shows up in /sessions as current
        sessions = client.get("/api/v1/auth/sessions", headers=_headers(auth_data["access_token"])).json()
        assert any(s["is_current"] and s["os"] == "macOS" for s in sessions)

        # Passkey last_used_at and sign_count updated
        updated_pk = client.get("/api/v1/auth/passkeys", headers=_headers(user_token)).json()[0]
        assert updated_pk["last_used_at"] is not None
        assert db.query(UserPasskey).filter(UserPasskey.id == pk_id).one().sign_count == 1

        # Replaying login challenge fails
        assert client.post(
            "/api/v1/auth/passkeys/login/finish",
            headers={"Origin": origin},
            json={"challenge_id": login_begin_data["challenge_id"], "credential": assertion},
        ).status_code == 400

        # Invalid signature is rejected
        login_begin2 = client.post("/api/v1/auth/passkeys/login/begin", headers={"Origin": origin}).json()
        other_priv, _, _, _ = _build_authenticator_key()
        bad_assertion = _make_assertion_credential(login_begin2["options"], origin, other_priv, cred_id, user.id, sign_count=2)
        assert client.post(
            "/api/v1/auth/passkeys/login/finish",
            headers={"Origin": origin},
            json={"challenge_id": login_begin2["challenge_id"], "credential": bad_assertion},
        ).status_code == 401

        # 5. Delete passkey (another user cannot delete, owner can)
        assert client.delete(f"/api/v1/auth/passkeys/{pk_id}", headers=_headers(second_user_token)).status_code == 404
        assert client.delete(f"/api/v1/auth/passkeys/{pk_id}", headers=_headers(user_token)).status_code == 200
        assert client.get("/api/v1/auth/passkeys", headers=_headers(user_token)).json() == []

    def test_untrusted_origin_is_rejected(self, client: TestClient, user_token):
        resp = client.post(
            "/api/v1/auth/passkeys/register/begin",
            headers={**_headers(user_token), "Origin": "https://evil.example.com"},
        )
        assert resp.status_code == 400

    def test_expired_challenge_is_rejected_and_purged(self, client: TestClient, db, user, user_token):
        origin = "http://localhost:5173"
        headers = {**_headers(user_token), "Origin": origin}
        begin = client.post("/api/v1/auth/passkeys/register/begin", headers=headers).json()
        row = db.query(WebAuthnChallenge).filter(WebAuthnChallenge.id == begin["challenge_id"]).one()
        row.expires_at = datetime.now(UTC) - timedelta(minutes=1)
        db.commit()

        priv, cose_key, cred_id, aaguid = _build_authenticator_key()
        cred = _make_registration_credential(begin["options"], origin, priv, cose_key, cred_id, aaguid)
        resp = client.post(
            "/api/v1/auth/passkeys/register/finish",
            headers=headers,
            json={"challenge_id": begin["challenge_id"], "credential": cred},
        )
        assert resp.status_code == 400

        purge_expired(db)
        assert db.query(WebAuthnChallenge).filter(WebAuthnChallenge.id == begin["challenge_id"]).first() is None

    def test_malformed_credential_returns_400_not_500(self, client: TestClient, user_token):
        origin = "http://localhost:5173"
        reg_begin = client.post(
            "/api/v1/auth/passkeys/register/begin",
            headers={**_headers(user_token), "Origin": origin},
        ).json()
        reg_bad = client.post(
            "/api/v1/auth/passkeys/register/finish",
            headers={**_headers(user_token), "Origin": origin},
            json={"challenge_id": reg_begin["challenge_id"], "credential": {"id": "x"}},
        )
        assert reg_bad.status_code == 400

        login_begin = client.post("/api/v1/auth/passkeys/login/begin", headers={"Origin": origin}).json()
        login_bad = client.post(
            "/api/v1/auth/passkeys/login/finish",
            headers={"Origin": origin},
            json={"challenge_id": login_begin["challenge_id"], "credential": {"id": "x"}},
        )
        assert login_bad.status_code == 401

    def test_stale_token_requires_reauth_for_passkey_management(self, client: TestClient, db, user):
        origin = "http://localhost:5173"
        stale_auth_time = int((datetime.now(UTC) - timedelta(minutes=10)).timestamp())
        stale_tok = create_access_token({"sub": str(user.id), "auth_time": stale_auth_time})
        stale_hdrs = {**_headers(stale_tok), "Origin": origin}

        r1 = client.post("/api/v1/auth/passkeys/register/begin", headers=stale_hdrs)
        assert r1.status_code == 403
        assert r1.json()["detail"] == "reauth_required"

        # Refreshing an aged session mints a new access token with fresh iat,
        # but auth_time stays pinned to the original login -> still requires re-auth!
        login_res = _login(client)
        rt_row = db.query(RefreshToken).filter(
            RefreshToken.token_hash == hash_refresh_token(login_res["refresh_token"])
        ).one()
        rt_row.created_at = datetime.now(UTC) - timedelta(minutes=10)
        db.commit()
        refreshed = client.post("/api/v1/auth/refresh", json={"refresh_token": login_res["refresh_token"]}).json()
        r_refreshed = client.post(
            "/api/v1/auth/passkeys/register/begin",
            headers={**_headers(refreshed["access_token"]), "Origin": origin},
        )
        assert r_refreshed.status_code == 403
        assert r_refreshed.json()["detail"] == "reauth_required"

        r_wrong = client.post(
            "/api/v1/auth/passkeys/register/begin",
            headers=stale_hdrs,
            json={"current_password": "wrong"},
        )
        assert r_wrong.status_code == 403
        assert r_wrong.json()["detail"] == "invalid_password"

        r_ok = client.post(
            "/api/v1/auth/passkeys/register/begin",
            headers=stale_hdrs,
            json={"current_password": "testpass"},
        )
        assert r_ok.status_code == 200

        priv, cose_key, cred_id, aaguid = _build_authenticator_key()
        cred = _make_registration_credential(r_ok.json()["options"], origin, priv, cose_key, cred_id, aaguid)
        fin = client.post(
            "/api/v1/auth/passkeys/register/finish",
            headers=stale_hdrs,
            json={"challenge_id": r_ok.json()["challenge_id"], "credential": cred, "current_password": "testpass"},
        )
        assert fin.status_code == 200
        pk_id = fin.json()["id"]

        assert client.patch(
            f"/api/v1/auth/passkeys/{pk_id}",
            headers=stale_hdrs,
            json={"name": "Nope"},
        ).status_code == 403
        assert client.delete(f"/api/v1/auth/passkeys/{pk_id}", headers=stale_hdrs).status_code == 403
        assert client.delete(
            f"/api/v1/auth/passkeys/{pk_id}",
            headers={**stale_hdrs, "X-Current-Password": "testpass"},
        ).status_code == 200

    def test_deactivated_user_cannot_login_and_passkey_survives_password_change(
        self, client: TestClient, db, user, user_token
    ):
        origin = "http://localhost:5173"
        priv, cose_key, cred_id, aaguid = _build_authenticator_key()
        begin = client.post(
            "/api/v1/auth/passkeys/register/begin",
            headers={**_headers(user_token), "Origin": origin},
        ).json()
        cred = _make_registration_credential(begin["options"], origin, priv, cose_key, cred_id, aaguid)
        assert client.post(
            "/api/v1/auth/passkeys/register/finish",
            headers={**_headers(user_token), "Origin": origin},
            json={"challenge_id": begin["challenge_id"], "credential": cred},
        ).status_code == 200

        # Password change keeps registered passkeys intact
        assert client.patch(
            "/api/v1/auth/profile",
            headers=_headers(user_token),
            json={"current_password": "testpass", "new_password": "newpass123"},
        ).status_code == 200

        lb1 = client.post("/api/v1/auth/passkeys/login/begin", headers={"Origin": origin}).json()
        a1 = _make_assertion_credential(lb1["options"], origin, priv, cred_id, user.id, sign_count=1)
        assert client.post(
            "/api/v1/auth/passkeys/login/finish",
            headers={"Origin": origin},
            json={"challenge_id": lb1["challenge_id"], "credential": a1},
        ).status_code == 200

        # Deactivated user cannot log in with passkey
        user.is_active = False
        db.commit()
        lb2 = client.post("/api/v1/auth/passkeys/login/begin", headers={"Origin": origin}).json()
        a2 = _make_assertion_credential(lb2["options"], origin, priv, cred_id, user.id, sign_count=2)
        assert client.post(
            "/api/v1/auth/passkeys/login/finish",
            headers={"Origin": origin},
            json={"challenge_id": lb2["challenge_id"], "credential": a2},
        ).status_code == 401
        user.is_active = True
        db.commit()

    def test_passkey_login_begin_rate_limited_and_production_origin_pinned(
        self, client: TestClient, monkeypatch
    ):
        monkeypatch.setattr(settings, "ENVIRONMENT", "production")
        monkeypatch.setattr(settings, "APP_BASE_URL", "")
        assert client.post("/api/v1/auth/passkeys/login/begin").status_code == 503

        monkeypatch.setattr(settings, "APP_BASE_URL", "https://kegelkasse.example.com")
        assert client.post(
            "/api/v1/auth/passkeys/login/begin",
            headers={"Origin": "https://evil.example.com"},
        ).status_code == 400
        assert client.post(
            "/api/v1/auth/passkeys/login/begin",
            headers={"Origin": "https://kegelkasse.example.com"},
        ).status_code == 200

        # Hit rate limit (30 calls per 600s; 3 requests already hit _rate_limited above)
        for _ in range(27):
            assert client.post(
                "/api/v1/auth/passkeys/login/begin",
                headers={"Origin": "https://kegelkasse.example.com"},
            ).status_code == 200
        assert client.post(
            "/api/v1/auth/passkeys/login/begin",
            headers={"Origin": "https://kegelkasse.example.com"},
        ).status_code == 429
