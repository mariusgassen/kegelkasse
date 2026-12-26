"""Run one AI request through Claude Code with the operator's own Claude subscription.

Only for the operator's own requests: Anthropic does not allow routing other people's requests
through a personal plan (https://code.claude.com/docs/en/legal-and-compliance), so
``is_subscription_user()`` matches exactly one account. Everyone else uses the API key.

Claude Code runs unmodified, once per request, as a plain text model: no tools, no settings, no
stored session. It expands ``@path`` in a prompt to the file's content, and prompts contain text
written by members. ``--restricted`` limits that to the working directory, which is empty.
"""
import json
import os
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from core.config import settings

TIMEOUT_SECONDS = 90


class ClaudeCodeError(Exception):
    """Claude Code gave no usable answer (not installed, login, usage limit, timeout, refusal)."""


def is_subscription_user(user) -> bool:
    owner = settings.CLAUDE_CODE_USERNAME.strip().lower()
    return bool(settings.CLAUDE_CODE_OAUTH_TOKEN.strip() and owner
                and user is not None and (user.username or "").lower() == owner)


def _run_cli(args: list[str], stdin: str) -> str:
    """Single seam for tests: runs the CLI in an empty directory and returns its output."""
    with tempfile.TemporaryDirectory(prefix="claude-code-") as tmp:
        work, home = Path(tmp, "work"), Path(tmp, "home")
        work.mkdir()
        home.mkdir()
        # Not the app's environment: an ANTHROPIC_API_KEY would win over the subscription, and the
        # other secrets are none of its business.
        env = {
            "PATH": os.environ.get("PATH", os.defpath),
            "HOME": str(home),
            "CLAUDE_CODE_OAUTH_TOKEN": settings.CLAUDE_CODE_OAUTH_TOKEN.strip(),
            "CLAUDE_CODE_MAX_RETRIES": "1",  # the API is the better second try
            "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
        }
        try:
            return subprocess.run(["claude", *args], input=stdin, capture_output=True, text=True,
                                  encoding="utf-8", cwd=work, env=env, timeout=TIMEOUT_SECONDS).stdout
        except subprocess.TimeoutExpired as e:
            raise ClaudeCodeError("timeout") from e
        except OSError as e:
            raise ClaudeCodeError(f"cannot start: {e}") from e


def run_json(system: str, content: str | list[dict], schema: dict, *, model: str, effort: str) -> dict[str, Any]:
    """The answer to one user message (same content blocks as the API) as JSON matching ``schema``."""
    if isinstance(content, str):
        content = [{"type": "text", "text": content}]
    out = _run_cli(
        ["-p", "--model", model, "--effort", effort, "--system-prompt", system,
         "--json-schema", json.dumps(schema),
         "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
         "--restricted", "--tools", "", "--strict-mcp-config", "--setting-sources", "",
         "--disable-slash-commands", "--no-session-persistence"],
        json.dumps({"type": "user", "message": {"role": "user", "content": content}}) + "\n",
    )
    result = None
    for line in out.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(event, dict) and event.get("type") == "result":
            result = event
    if result is None:
        raise ClaudeCodeError("no result")
    if result.get("is_error"):
        raise ClaudeCodeError(str(result.get("result") or result.get("subtype"))[:300])
    answer = result.get("structured_output")
    if not isinstance(answer, dict):
        raise ClaudeCodeError("no structured output")
    return answer
