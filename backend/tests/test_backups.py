"""
Tests for the backup management endpoints (superadmin only):
  GET    /backups             — list backup info
  POST   /backups             — trigger manual backup
  GET    /backups/dump        — stream a pg_dump of the database
  DELETE /backups/{label}    — delete backup

All pgbackrest service calls are mocked so no real Docker/pgbackrest needed.
"""
import base64
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from sqlalchemy.orm import Session

from core.config import settings
from core.security import create_access_token, get_password_hash
from models.club import Club
from models.user import User, UserRole


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def superadmin(db: Session, club: Club) -> User:
    u = User(
        email="superadmin_backup@test.de",
        name="Backup Superadmin",
        hashed_password=get_password_hash("pass"),
        role=UserRole.superadmin,
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


@pytest.fixture()
def superadmin_headers(superadmin: User) -> dict:
    token = create_access_token({"sub": str(superadmin.id)})
    return {"Authorization": f"Bearer {token}"}


FAKE_BACKUP_INFO = {
    "status": "ok",
    "stanza": [{"name": "kegelkasse", "status": {"code": 0, "message": "ok"}}],
}

FAKE_BACKUP_CONFIG = {"retention": "2", "type": "posix"}


# ---------------------------------------------------------------------------
# GET /backups
# ---------------------------------------------------------------------------

class TestGetBackups:
    def test_returns_backup_info(self, client, superadmin_headers):
        with (
            patch("api.v1.backups.get_backup_info", new=AsyncMock(return_value=FAKE_BACKUP_INFO)),
            patch("api.v1.backups.get_backup_config", new=AsyncMock(return_value=FAKE_BACKUP_CONFIG)),
        ):
            r = client.get("/api/v1/backups", headers=superadmin_headers)
        assert r.status_code == 200
        data = r.json()
        assert "info" in data
        assert "config" in data
        assert data["config"]["retain_full"] == settings.BACKUP_RETAIN_FULL
        assert data["config"]["retain_days"] == settings.BACKUP_RETAIN_DAYS

    def test_502_when_pgbackrest_unavailable(self, client, superadmin_headers):
        with patch("api.v1.backups.get_backup_info", new=AsyncMock(side_effect=Exception("connection refused"))):
            r = client.get("/api/v1/backups", headers=superadmin_headers)
        assert r.status_code == 502

    def test_member_forbidden(self, client, auth_headers):
        r = client.get("/api/v1/backups", headers=auth_headers)
        assert r.status_code == 403

    def test_401_without_auth(self, client):
        r = client.get("/api/v1/backups")
        assert r.status_code == 401


# ---------------------------------------------------------------------------
# POST /backups  — trigger manual backup
# ---------------------------------------------------------------------------

class TestCreateBackup:
    def test_triggers_backup_and_returns_result(self, client, superadmin_headers):
        result = {"type": "full", "label": "20250101-120000F", "status": "ok"}
        with patch("api.v1.backups.run_backup", new=AsyncMock(return_value=result)):
            r = client.post("/api/v1/backups", headers=superadmin_headers)
        assert r.status_code == 200
        assert r.json()["type"] == "full"

    def test_500_on_backup_failure(self, client, superadmin_headers):
        with patch("api.v1.backups.run_backup", new=AsyncMock(side_effect=Exception("disk full"))):
            r = client.post("/api/v1/backups", headers=superadmin_headers)
        assert r.status_code == 500

    def test_member_forbidden(self, client, auth_headers):
        r = client.post("/api/v1/backups", headers=auth_headers)
        assert r.status_code == 403

    def test_401_without_auth(self, client):
        r = client.post("/api/v1/backups")
        assert r.status_code == 401


# ---------------------------------------------------------------------------
# GET /backups/dump
# ---------------------------------------------------------------------------

class TestDownloadDatabaseDump:
    @pytest.fixture()
    def mgmt(self, monkeypatch):
        """Answer the mgmt server's requests with `mgmt.response`, recording them."""
        state = SimpleNamespace(response=httpx.Response(200, content=b"PGDMP-data"), requests=[])

        def handle(request: httpx.Request) -> httpx.Response:
            state.requests.append(request)
            return state.response

        real_client = httpx.AsyncClient
        monkeypatch.setattr(
            "services.backup.httpx.AsyncClient",
            lambda **kw: real_client(transport=httpx.MockTransport(handle), **kw),
        )
        monkeypatch.setattr("core.config.settings.DATABASE_URL", "postgresql://kk:p%40ss@db:5432/kegelkasse")
        return state

    def test_streams_dump(self, client, superadmin_headers, mgmt):
        r = client.get("/api/v1/backups/dump", headers=superadmin_headers)
        assert r.status_code == 200
        assert r.content == b"PGDMP-data"
        assert r.headers["content-length"] == "10"
        assert ".dump" in r.headers["content-disposition"]
        request = mgmt.requests[0]
        assert request.url.path == "/dump"
        # The database password, decoded from the URL
        assert request.headers["authorization"] == "Basic " + base64.b64encode(b"kk:p@ss").decode()

    def test_failed_dump_is_an_error_not_an_empty_file(self, client, superadmin_headers, mgmt):
        mgmt.response = httpx.Response(500, json={"error": "connection refused"})
        r = client.get("/api/v1/backups/dump", headers=superadmin_headers)
        assert r.status_code == 502
        assert "connection refused" in r.json()["detail"]

    def test_member_forbidden(self, client, auth_headers, mgmt):
        r = client.get("/api/v1/backups/dump", headers=auth_headers)
        assert r.status_code == 403
        assert mgmt.requests == []

    def test_401_without_auth(self, client, mgmt):
        r = client.get("/api/v1/backups/dump")
        assert r.status_code == 401
        assert mgmt.requests == []


# ---------------------------------------------------------------------------
# DELETE /backups/{label}
# ---------------------------------------------------------------------------

class TestDeleteBackup:
    VALID_LABEL = "20250101-120000F"

    def test_deletes_backup(self, client, superadmin_headers):
        with patch("api.v1.backups.delete_backup", new=AsyncMock(return_value=None)):
            r = client.delete(f"/api/v1/backups/{self.VALID_LABEL}", headers=superadmin_headers)
        assert r.status_code == 200
        assert r.json()["ok"] is True

    def test_404_when_backup_not_found(self, client, superadmin_headers):
        with patch("api.v1.backups.delete_backup", new=AsyncMock(side_effect=FileNotFoundError("not found"))):
            r = client.delete(f"/api/v1/backups/{self.VALID_LABEL}", headers=superadmin_headers)
        assert r.status_code == 404

    def test_500_on_error(self, client, superadmin_headers):
        with patch("api.v1.backups.delete_backup", new=AsyncMock(side_effect=Exception("pgbackrest error"))):
            r = client.delete(f"/api/v1/backups/{self.VALID_LABEL}", headers=superadmin_headers)
        assert r.status_code == 500

    def test_invalid_label_returns_400(self, client, superadmin_headers):
        r = client.delete("/api/v1/backups/../../etc/shadow", headers=superadmin_headers)
        assert r.status_code in (400, 404, 405)

    def test_member_forbidden(self, client, auth_headers):
        r = client.delete(f"/api/v1/backups/{self.VALID_LABEL}", headers=auth_headers)
        assert r.status_code == 403

    def test_401_without_auth(self, client):
        r = client.delete(f"/api/v1/backups/{self.VALID_LABEL}")
        assert r.status_code == 401
