"""Tests for the Grafana Faro telemetry proxy (/api/v1/telemetry)."""
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from api.v1 import telemetry
from core.config import settings

URL = "/api/v1/telemetry/faro"
BATCH = {"meta": {"app": {"name": "kegelkasse"}}, "exceptions": [{"type": "Error", "value": "boom"}]}


@pytest.fixture(autouse=True)
def cleanup(monkeypatch):
    monkeypatch.setattr(settings, "FARO_COLLECTOR_URL", "")
    monkeypatch.setattr(settings, "FARO_API_KEY", "")
    telemetry._limiter.reset()
    yield
    telemetry._limiter.reset()


@pytest.fixture()
def enabled(monkeypatch):
    monkeypatch.setattr(settings, "FARO_COLLECTOR_URL", "http://alloy:12347/collect")
    monkeypatch.setattr(settings, "FARO_API_KEY", "collector-key")


def test_config_reports_disabled_by_default(client: TestClient):
    r = client.get("/api/v1/telemetry/config")
    assert r.status_code == 200
    assert r.json() == {"enabled": False}


def test_config_reports_enabled(client: TestClient, enabled):
    assert client.get("/api/v1/telemetry/config").json() == {"enabled": True}


def test_collect_is_404_when_disabled(client: TestClient):
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(return_value=200)) as fwd:
        r = client.post(URL, json=BATCH)
    assert r.status_code == 404
    fwd.assert_not_called()


def test_collect_forwards_batch_without_auth(client: TestClient, enabled):
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(return_value=202)) as fwd:
        r = client.post(URL, json=BATCH, headers={"User-Agent": "TestBrowser/1.0"})
    assert r.status_code == 202
    body, user_agent = fwd.call_args[0]
    assert b'"boom"' in body
    assert user_agent == "TestBrowser/1.0"


def test_forward_sends_api_key_to_collector(enabled):
    import asyncio

    import httpx

    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("x-api-key")
        seen["body"] = request.content
        return httpx.Response(202)

    real_client = httpx.AsyncClient
    with patch("httpx.AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw)):
        status = asyncio.run(telemetry._forward_to_collector(b"{}", "UA"))
    assert status == 202
    assert seen == {"url": "http://alloy:12347/collect", "key": "collector-key", "body": b"{}"}


def test_collect_rejects_invalid_payload(client: TestClient, enabled):
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(return_value=202)) as fwd:
        assert client.post(URL, content=b"not json", headers={"Content-Type": "application/json"}).status_code == 400
        assert client.post(URL, json=[1, 2]).status_code == 400
    fwd.assert_not_called()


def test_collect_rejects_oversized_payload(client: TestClient, enabled):
    huge = {"logs": [{"message": "x" * (telemetry.MAX_PAYLOAD_BYTES + 1)}]}
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(return_value=202)) as fwd:
        assert client.post(URL, json=huge).status_code == 413
    fwd.assert_not_called()


def test_collect_rate_limits_per_ip(client: TestClient, enabled, monkeypatch):
    monkeypatch.setattr(telemetry, "_MAX_REQUESTS_PER_IP", 2)
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(return_value=202)):
        codes = [client.post(URL, json=BATCH, headers={"X-Forwarded-For": "203.0.113.7"}).status_code
                 for _ in range(3)]
        other = client.post(URL, json=BATCH, headers={"X-Forwarded-For": "203.0.113.8"}).status_code
    assert codes == [202, 202, 429]
    assert other == 202


def test_collect_reports_collector_failures(client: TestClient, enabled):
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(side_effect=RuntimeError("down"))):
        assert client.post(URL, json=BATCH).status_code == 502
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(return_value=500)):
        assert client.post(URL, json=BATCH).status_code == 502
    with patch("api.v1.telemetry._forward_to_collector", new=AsyncMock(return_value=429)):
        assert client.post(URL, json=BATCH).status_code == 429
