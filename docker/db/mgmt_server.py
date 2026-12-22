#!/usr/bin/env python3
"""
Minimal pgbackrest management HTTP server.
Listens on :8089 (internal Docker network only).
Runs pgbackrest commands as the 'postgres' user via gosu.
"""
import base64
import binascii
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.parse

STANZA = "main"
PORT = 8089

# PGBACKREST_* env vars that are valid to pass through to pgbackrest.
# Everything else (MGMT_URL etc.) is stripped to avoid "invalid option" warnings.
# RETENTION_* must pass: backup and expire decide from it what to delete.
# CIPHER_* must pass: without the passphrase, every command fails on an
# encrypted repo. Empty values are dropped by the pgbackrest wrapper.
_PGB_ENV_KEEP_PREFIXES = (
    "PGBACKREST_REPO1_TYPE",
    "PGBACKREST_REPO1_PATH",
    "PGBACKREST_REPO1_S3_",
    "PGBACKREST_REPO1_AZURE_",
    "PGBACKREST_REPO1_GCS_",
    "PGBACKREST_REPO1_CIPHER_",
    "PGBACKREST_REPO1_RETENTION_",
)


def _pgb_env() -> dict:
    """Build a clean environment for pgbackrest subprocesses."""
    result = {}
    for k, v in os.environ.items():
        if k.startswith("PGBACKREST_"):
            if any(k.startswith(p) for p in _PGB_ENV_KEEP_PREFIXES):
                result[k] = v
            # else: strip — not a pgbackrest option
        else:
            result[k] = v
    return result


def pgb(*args: str) -> subprocess.CompletedProcess:
    """Run a pgbackrest command as the postgres user."""
    return subprocess.run(
        ["gosu", "postgres", "pgbackrest", f"--stanza={STANZA}", *args],
        capture_output=True,
        text=True,
        env=_pgb_env(),
    )


def _basic_auth(header: str | None) -> tuple[str, str] | None:
    """Return (user, password) from a Basic Authorization header, else None."""
    if not header or not header.startswith("Basic "):
        return None
    try:
        user, sep, password = base64.b64decode(header[6:], validate=True).decode().partition(":")
    except (binascii.Error, UnicodeDecodeError):
        return None
    return (user, password) if sep and user else None


def _pg_dump(user: str, password: str, out) -> subprocess.CompletedProcess:
    """
    Write a custom-format dump of the database to `out`.

    Connects through the container's own network address on purpose: the postgres
    image trusts the socket and loopback without a password, but not this address,
    so PostgreSQL itself checks the caller's credentials.
    """
    return subprocess.run(
        [
            "pg_dump",
            "--format=custom",
            "--no-password",
            f"--host={socket.gethostbyname(socket.gethostname())}",
            f"--username={user}",
            f"--dbname={os.environ.get('POSTGRES_DB') or 'kegelkasse'}",
        ],
        stdout=out,
        stderr=subprocess.PIPE,
        text=True,
        env={"PATH": os.environ.get("PATH", ""), "PGPASSWORD": password},
    )


def _extract_json(output: str) -> list:
    """
    Extract the JSON array from pgbackrest output.
    pgbackrest may emit log/warning lines before the JSON when env vars like
    PGBACKREST_MGMT_URL are present — we skip those and find the first '['.
    """
    idx = output.find("[")
    if idx >= 0:
        return json.loads(output[idx:])
    return []


def _ensure_stanza() -> bool:
    """Run stanza-create; return True on success."""
    r = pgb("stanza-create", "--log-level-stderr=info")
    if r.returncode != 0:
        print(f"pgbackrest stanza-create failed:\n{r.stderr.strip()}", flush=True)
    return r.returncode == 0


def _startup_stanza_init() -> None:
    """
    Background thread: retry stanza-create until it succeeds.
    Needed for existing volumes where initdb.d scripts never ran.
    """
    print("pgbackrest startup: waiting for PostgreSQL to accept stanza-create...", flush=True)
    for attempt in range(60):
        if _ensure_stanza():
            print(f"pgbackrest stanza initialised (attempt {attempt + 1}).", flush=True)
            return
        time.sleep(5)
    print("WARNING: pgbackrest stanza-create did not succeed after 60 attempts.", flush=True)


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass  # suppress access log noise

    def _json(self, data: object, status: int = 200) -> None:
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/info":
            r = pgb("info", "--output=json")
            if r.returncode == 0:
                self._json(_extract_json(r.stdout))
            else:
                self._json({"error": r.stderr.strip()}, 500)
        elif parsed.path == "/health":
            self._json({"ok": True})
        elif parsed.path == "/config":
            # Only non-secret settings: never the S3 keys or the cipher passphrase.
            repo_type = os.environ.get("PGBACKREST_REPO1_TYPE") or "posix"
            info: dict = {"repo_type": repo_type}
            if repo_type == "s3":
                info["s3_bucket"] = os.environ.get("PGBACKREST_REPO1_S3_BUCKET", "")
                info["s3_region"] = os.environ.get("PGBACKREST_REPO1_S3_REGION", "")
                info["s3_endpoint"] = os.environ.get("PGBACKREST_REPO1_S3_ENDPOINT", "")
            self._json(info)
        elif parsed.path == "/dump":
            credentials = _basic_auth(self.headers.get("Authorization"))
            if credentials is None:
                self._json({"error": "database credentials required"}, 401)
                return
            # Dump to a file first: a failure can then still be reported as an error
            # instead of ending in a truncated download.
            with tempfile.TemporaryFile() as dump:
                r = _pg_dump(*credentials, dump)
                if r.returncode != 0:
                    self._json({"error": r.stderr.strip()}, 500)
                    return
                size = dump.seek(0, os.SEEK_END)
                dump.seek(0)
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(size))
                self.end_headers()
                shutil.copyfileobj(dump, self.wfile)
        else:
            self._json({"error": "not found"}, 404)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/stanza-create":
            r = pgb("stanza-create", "--log-level-stderr=info")
            if r.returncode == 0:
                self._json({"ok": True})
            else:
                self._json({"error": r.stderr.strip()}, 500)
        elif parsed.path == "/backup":
            params = urllib.parse.parse_qs(parsed.query)
            btype = params.get("type", ["full"])[0]
            if btype not in ("full", "diff", "incr"):
                btype = "full"
            # Auto-create stanza if it has not been initialised yet (idempotent).
            sc = pgb("stanza-create", "--log-level-stderr=info")
            if sc.returncode != 0:
                self._json({"error": f"stanza-create failed: {sc.stderr.strip()}"}, 500)
                return
            r = pgb("backup", f"--type={btype}")
            if r.returncode == 0:
                info_r = pgb("info", "--output=json")
                info = _extract_json(info_r.stdout) if info_r.returncode == 0 else []
                self._json({"ok": True, "info": info})
            else:
                self._json({"error": r.stderr.strip()}, 500)
        elif parsed.path == "/expire":
            r = pgb("expire")
            if r.returncode == 0:
                self._json({"ok": True})
            else:
                self._json({"error": r.stderr.strip()}, 500)
        else:
            self._json({"error": "not found"}, 404)

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if re.match(r"^/backup/[\w-]+$", parsed.path):
            label = parsed.path.split("/")[2]
            r = pgb("expire", f"--set={label}")
            if r.returncode == 0:
                self._json({"ok": True})
                return
            err_detail = (r.stderr or r.stdout or "no output").strip()
            print(f"[mgmt] expire --set={label} failed (rc={r.returncode}): {err_detail}", flush=True)
            self._json({"error": err_detail}, 500)
        else:
            self._json({"error": "not found"}, 404)


if __name__ == "__main__":
    # Try to initialise the pgbackrest stanza in the background so WAL
    # archiving works as soon as PostgreSQL is ready, even on existing volumes.
    threading.Thread(target=_startup_stanza_init, daemon=True).start()

    server = http.server.HTTPServer(("0.0.0.0", PORT), Handler)
    print(f"pgbackrest management server listening on :{PORT}", flush=True)
    server.serve_forever()
