"""
Tests for the pgbackrest management server in the db image (docker/db/mgmt_server.py).

The module is stdlib-only and lives outside the backend package, so it is loaded
from its path. pgbackrest itself is not called here.
"""
import importlib.util
import json
import os
import threading
import urllib.request
from http.server import HTTPServer
from pathlib import Path

import pytest

MGMT_SERVER = Path(__file__).resolve().parents[2] / "docker" / "db" / "mgmt_server.py"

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


def test_pgb_env_strips_options_pgbackrest_rejects(mgmt, s3_env):
    env = mgmt._pgb_env()
    assert "PGBACKREST_REPO1_RETENTION_FULL" not in env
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
