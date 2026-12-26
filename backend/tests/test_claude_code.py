"""Tests for the operator's own Claude subscription (core/claude_code.py).

Neither Claude Code nor the API is ever called: both seams are replaced by fakes.
"""
import json
import subprocess
from types import SimpleNamespace

import pytest

import core.ai as core_ai
import core.claude_code as claude_code
from core.config import settings

SCHEMA = {"type": "object", "properties": {"via": {"type": "string"}}, "required": ["via"],
          "additionalProperties": False}
OWNER = SimpleNamespace(username="kegelchef")
MEMBER = SimpleNamespace(username="tina")


def result_line(**fields) -> str:
    return json.dumps({"type": "system"}) + "\n" + json.dumps({"type": "result", "is_error": False, **fields}) + "\n"


@pytest.fixture(autouse=True)
def configured(monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(settings, "CLAUDE_CODE_OAUTH_TOKEN", "oat-token")
    monkeypatch.setattr(settings, "CLAUDE_CODE_USERNAME", " Kegelchef ")


@pytest.fixture()
def api(monkeypatch):
    calls = []

    def fake(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(stop_reason="end_turn",
                               content=[SimpleNamespace(type="text", text=json.dumps({"via": "api"}))])

    monkeypatch.setattr(core_ai, "_create_message", fake)
    return calls


@pytest.fixture()
def cli(monkeypatch):
    fake = SimpleNamespace(calls=[], out=result_line(structured_output={"via": "subscription"}))

    def run(args, stdin):
        fake.calls.append((args, stdin))
        return fake.out

    monkeypatch.setattr(claude_code, "_run_cli", run)
    return fake


def ask(user, **kwargs):
    return core_ai.generate_json("System", {"a": 1}, SCHEMA, task="Los", user=user, **kwargs)


def test_owner_uses_subscription(cli, api):
    assert ask(OWNER, model="claude-haiku-5-5", effort="low") == {"via": "subscription"}
    assert api == []
    args, _ = cli.calls[0]
    assert args[args.index("--model") + 1] == "claude-haiku-5-5"
    assert args[args.index("--effort") + 1] == "low"
    # Member-written "@/path" must not pull server files into the prompt.
    assert "--restricted" in args
    assert args[args.index("--tools") + 1] == ""


@pytest.mark.parametrize("user", [MEMBER, None, SimpleNamespace(username=None)])
def test_everyone_else_uses_api(cli, api, user):
    assert ask(user) == {"via": "api"}
    assert cli.calls == []


@pytest.mark.parametrize("name", ["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_USERNAME"])
def test_off_unless_both_are_set(cli, api, monkeypatch, name):
    monkeypatch.setattr(settings, name, "")
    assert ask(OWNER) == {"via": "api"}
    assert ask(SimpleNamespace(username="")) == {"via": "api"}
    assert cli.calls == []


@pytest.mark.parametrize("out", [
    result_line(is_error=True, result="You've hit your session limit"),
    result_line(result="Dazu kann ich nichts sagen."),
    "",
    "no json\n",
])
def test_falls_back_to_api(cli, api, out):
    cli.out = out
    assert ask(OWNER) == {"via": "api"}
    assert len(api) == 1


def test_unavailable_without_api_key(cli, api, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    assert ask(OWNER) == {"via": "subscription"}
    cli.out = ""
    with pytest.raises(core_ai.AIUnavailable):
        ask(OWNER)
    with pytest.raises(core_ai.AIUnavailable):
        ask(MEMBER)
    assert api == []


def test_attachments_are_passed_on(cli, api):
    ask(OWNER, pdfs=[b"%PDF"], images=[("image/png", b"png")])
    content = json.loads(cli.calls[0][1])["message"]["content"]
    assert [b["type"] for b in content] == ["document", "image", "text"]


def test_cli_gets_no_app_secrets_and_an_empty_directory(monkeypatch):
    seen = {}

    def run(cmd, **kwargs):
        seen.update(kwargs, files=list(kwargs["cwd"].iterdir()))
        return SimpleNamespace(stdout="out")

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setenv("DATABASE_URL", "secret")
    monkeypatch.setattr(subprocess, "run", run)
    assert claude_code._run_cli(["-p"], "") == "out"
    assert seen["env"]["CLAUDE_CODE_OAUTH_TOKEN"] == "oat-token"
    assert "ANTHROPIC_API_KEY" not in seen["env"] and "DATABASE_URL" not in seen["env"]
    assert seen["files"] == []


@pytest.mark.parametrize("error", [FileNotFoundError("claude"), subprocess.TimeoutExpired("claude", 90)])
def test_missing_binary_or_timeout_falls_back(api, monkeypatch, error):
    def run(*args, **kwargs):
        raise error

    monkeypatch.setattr(subprocess, "run", run)
    assert ask(OWNER) == {"via": "api"}


def test_status_without_key_only_for_the_owner(client, auth_headers, user, db, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    assert client.get("/api/v1/ai/status", headers=auth_headers).json()["enabled"] is False
    user.username = "kegelchef"
    db.commit()
    try:
        assert client.get("/api/v1/ai/status", headers=auth_headers).json()["enabled"] is True
    finally:
        user.username = None
        db.commit()
