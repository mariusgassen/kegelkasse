"""
Tests for the pgbackrest management server in the db image (docker/db/mgmt_server.py).

The module is stdlib-only and lives outside the backend package, so it is loaded
from its path. pgbackrest itself is not called here.
"""
import base64
import importlib.util
import json
import os
import subprocess
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer
from pathlib import Path

import pytest

MGMT_SERVER = Path(__file__).resolve().parents[2] / "docker" / "db" / "mgmt_server.py"
WRAPPER = MGMT_SERVER.with_name("pgbackrest-wrapper.sh")

SECRETS = {
    "PGBACKREST_REPO1_S3_KEY": "AKIA-TEST-KEY-ID",
    "PGBACKREST_REPO1_S3_KEY_SECRET": "s3-secret-value",
    "PGBACKREST_REPO1_CIPHER_PASS": "cipher-passphrase-value",
}


@pytest.fixture(scope="module")
def mgmt():
    spec = importlib.util.spec_from_file_location("pgb_mgmt_server", MGMT_SERVER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def s3_env(monkeypatch):
    for key in list(os.environ):
        if key.startswith("PGBACKREST_"):
            monkeypatch.delenv(key)
    env = {
        "PGBACKREST_REPO1_TYPE": "s3",
        "PGBACKREST_REPO1_PATH": "/pgbackrest",
        "PGBACKREST_REPO1_S3_BUCKET": "kegelkasse-backups",
        "PGBACKREST_REPO1_S3_ENDPOINT": "s3.eu-central-1.amazonaws.com",
        "PGBACKREST_REPO1_S3_REGION": "eu-central-1",
        "PGBACKREST_REPO1_S3_URI_STYLE": "host",
        "PGBACKREST_REPO1_CIPHER_TYPE": "aes-256-cbc",
        "PGBACKREST_REPO1_RETENTION_FULL": "7",
        "PGBACKREST_MGMT_URL": "http://db:8089",
        **SECRETS,
    }
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    return env


def _get(server: HTTPServer, path: str) -> tuple[int, dict]:
    host, port = server.server_address[:2]
    with urllib.request.urlopen(f"http://{host}:{port}{path}") as r:
        return r.status, json.loads(r.read())


@pytest.fixture
def server(mgmt):
    srv = HTTPServer(("127.0.0.1", 0), mgmt.Handler)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    yield srv
    srv.shutdown()
    srv.server_close()


def test_pgb_env_passes_repo_and_cipher_options(mgmt, s3_env):
    env = mgmt._pgb_env()
    for key in (
        "PGBACKREST_REPO1_TYPE",
        "PGBACKREST_REPO1_PATH",
        "PGBACKREST_REPO1_S3_BUCKET",
        "PGBACKREST_REPO1_S3_ENDPOINT",
        "PGBACKREST_REPO1_S3_REGION",
        "PGBACKREST_REPO1_S3_URI_STYLE",
        "PGBACKREST_REPO1_S3_KEY",
        "PGBACKREST_REPO1_S3_KEY_SECRET",
        "PGBACKREST_REPO1_CIPHER_TYPE",
        "PGBACKREST_REPO1_CIPHER_PASS",
    ):
        assert env[key] == s3_env[key]


def test_pgb_env_passes_retention(mgmt, s3_env):
    assert mgmt._pgb_env()["PGBACKREST_REPO1_RETENTION_FULL"] == "7"


@pytest.mark.parametrize(
    ("days", "expected"),
    [("35", ("time", "35")), ("0", (None, "7")), ("", (None, "7")), (None, (None, "7"))],
)
def test_wrapper_retention_by_days_overrides_count(tmp_path, days, expected):
    """BACKUP_RETAIN_DAYS switches to time-based retention; empty or 0 keeps the count."""
    script = WRAPPER.read_text()
    assert "exec /usr/bin/pgbackrest" in script
    wrapper = tmp_path / "wrapper.sh"
    wrapper.write_text(script.replace("exec /usr/bin/pgbackrest", "exec env"))
    env = {"PATH": os.environ["PATH"], "PGBACKREST_REPO1_RETENTION_FULL": "7"}
    if days is not None:
        env["BACKUP_RETAIN_DAYS"] = days
    out = subprocess.run(["sh", str(wrapper)], env=env, capture_output=True, text=True, check=True).stdout
    result = dict(line.split("=", 1) for line in out.splitlines())
    assert (
        result.get("PGBACKREST_REPO1_RETENTION_FULL_TYPE"),
        result["PGBACKREST_REPO1_RETENTION_FULL"],
    ) == expected


def test_pgb_env_strips_options_pgbackrest_rejects(mgmt, s3_env):
    env = mgmt._pgb_env()
    assert "PGBACKREST_MGMT_URL" not in env


def test_pgb_env_keeps_non_pgbackrest_vars(mgmt, s3_env, monkeypatch):
    monkeypatch.setenv("PATH", "/usr/local/bin:/usr/bin")
    assert mgmt._pgb_env()["PATH"] == "/usr/local/bin:/usr/bin"


def test_config_reports_s3_repo_without_secrets(server, s3_env):
    status, body = _get(server, "/config")
    assert status == 200
    assert body == {
        "repo_type": "s3",
        "s3_bucket": "kegelkasse-backups",
        "s3_region": "eu-central-1",
        "s3_endpoint": "s3.eu-central-1.amazonaws.com",
    }
    raw = json.dumps(body)
    for secret in SECRETS.values():
        assert secret not in raw


@pytest.mark.parametrize("repo_type", [None, ""])
def test_config_defaults_to_local_repo(server, s3_env, monkeypatch, repo_type):
    if repo_type is None:
        monkeypatch.delenv("PGBACKREST_REPO1_TYPE")
    else:
        monkeypatch.setenv("PGBACKREST_REPO1_TYPE", repo_type)
    status, body = _get(server, "/config")
    assert status == 200
    assert body == {"repo_type": "posix"}


def _get_dump(server: HTTPServer, authorization: str | None) -> tuple[int, bytes]:
    host, port = server.server_address[:2]
    headers = {"Authorization": authorization} if authorization else {}
    try:
        with urllib.request.urlopen(urllib.request.Request(f"http://{host}:{port}/dump", headers=headers)) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def _basic(credentials: str) -> str:
    return "Basic " + base64.b64encode(credentials.encode()).decode()


@pytest.fixture
def pg_dump(mgmt, monkeypatch):
    """Replace the pg_dump process; `returncode` decides whether it succeeds."""
    calls: list[tuple[list[str], dict]] = []
    state = {"returncode": 0, "calls": calls}

    def run(cmd, *, stdout, env, **_):
        calls.append((cmd, env))
        stdout.write(b"PGDMP-data")
        stdout.flush()
        return subprocess.CompletedProcess(cmd, state["returncode"], stderr="password authentication failed")

    monkeypatch.setattr(mgmt.subprocess, "run", run)
    return state


def test_dump_uses_the_callers_credentials(server, pg_dump):
    status, body = _get_dump(server, _basic("kegelkasse:pa:ss"))
    assert (status, body) == (200, b"PGDMP-data")
    cmd, env = pg_dump["calls"][0]
    assert "--username=kegelkasse" in cmd
    assert env["PGPASSWORD"] == "pa:ss"
    # Not in the process list, and no other secrets handed to pg_dump
    assert not any("pa:ss" in arg for arg in cmd)
    assert set(env) == {"PATH", "PGPASSWORD"}


def test_failed_dump_returns_an_error(server, pg_dump):
    pg_dump["returncode"] = 1
    status, body = _get_dump(server, _basic("kegelkasse:wrong"))
    assert status == 500
    assert json.loads(body) == {"error": "password authentication failed"}


@pytest.mark.parametrize("authorization", [None, "Bearer x", "Basic ***", _basic("no-separator")])
def test_dump_requires_credentials(server, pg_dump, authorization):
    status, _ = _get_dump(server, authorization)
    assert status == 401
    assert pg_dump["calls"] == []
