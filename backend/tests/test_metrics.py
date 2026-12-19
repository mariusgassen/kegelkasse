"""Tests for the Prometheus request metrics (core/metrics.py)."""
import socket
import urllib.request

import pytest
from fastapi.testclient import TestClient
from prometheus_client import REGISTRY
from starlette.applications import Starlette
from starlette.responses import PlainTextResponse
from starlette.routing import Mount

from core.metrics import MetricsMiddleware, _route_label, start_metrics_server


def _requests(method: str, route: str, status: str) -> float:
    return REGISTRY.get_sample_value(
        "http_requests_total", {"method": method, "route": route, "status": status}
    ) or 0.0


def _latency_count(method: str, route: str) -> float:
    return REGISTRY.get_sample_value(
        "http_request_duration_seconds_count", {"method": method, "route": route}
    ) or 0.0


@pytest.fixture(autouse=True)
def cleanup():
    # Metrics live in the process-wide registry; tests compare deltas instead of resetting it.
    yield


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_counts_request_by_route_and_status(client: TestClient):
    before = _requests("GET", "/api/health", "200")
    latency_before = _latency_count("GET", "/api/health")

    assert client.get("/api/health").status_code == 200

    assert _requests("GET", "/api/health", "200") == before + 1
    assert _latency_count("GET", "/api/health") == latency_before + 1


def test_uses_route_template_not_raw_path(client: TestClient):
    route = "/api/v1/evening/{eid}"
    before = _requests("GET", route, "401")

    assert client.get("/api/v1/evening/12345").status_code == 401

    assert _requests("GET", route, "401") == before + 1
    labels = {s.labels.get("route") for m in REGISTRY.collect() for s in m.samples}
    assert "/api/v1/evening/12345" not in labels


def test_counts_not_found_with_status(client: TestClient, auth_headers):
    route = "/api/v1/evening/{eid}"
    before = _requests("GET", route, "404")

    assert client.get("/api/v1/evening/999999", headers=auth_headers).status_code == 404

    assert _requests("GET", route, "404") == before + 1


def test_path_parameter_spanning_segments(client: TestClient):
    route = "/uploads/{key:path}"
    statuses = {"200", "404"}
    before = sum(_requests("GET", route, s) for s in statuses)

    assert client.get("/uploads/clubs/1/missing.jpg").status_code in {200, 404}

    assert sum(_requests("GET", route, s) for s in statuses) == before + 1


@pytest.mark.parametrize(
    ("path", "template", "params", "expected"),
    [
        ("/api/v1/evening/7/game/9", "/evening/{eid}/game/{gid}", {"eid": "7", "gid": "9"},
         "/api/v1/evening/{eid}/game/{gid}"),
        ("/api/health", "/api/health", {}, "/api/health"),
        ("/assets/js/app.js", "/{full_path:path}", {"full_path": "assets/js/app.js"}, "/{full_path:path}"),
        ("/api/v1/files/a/b", "/files/{key:path}", {"key": "a/b"}, "/api/v1/files/{key:path}"),
    ],
)
def test_route_label_rebuilds_router_prefix(path, template, params, expected):
    class Route:
        pass

    route = Route()
    route.path = template
    assert _route_label({"path": path, "route": route, "path_params": params}) == expected


def test_route_label_without_match():
    assert _route_label({"path": "/nope"}) == "unmatched"


def test_plain_starlette_route_labelled_by_path(client: TestClient):
    before = _requests("GET", "/mcp", "401")

    assert client.get("/mcp").status_code == 401

    assert _requests("GET", "/mcp", "401") == before + 1


def test_mounted_app_labelled_by_mount_path():
    async def static(scope, receive, send):
        await PlainTextResponse("ok")(scope, receive, send)

    mounted = Starlette(routes=[Mount("/assets", app=static)])
    mounted.add_middleware(MetricsMiddleware)
    before = _requests("GET", "/assets/*", "200")
    unmatched_before = _requests("GET", "unmatched", "404")

    with TestClient(mounted) as c:
        assert c.get("/assets/js/app.js").status_code == 200
        assert c.get("/nope").status_code == 404

    assert _requests("GET", "/assets/*", "200") == before + 1
    assert _requests("GET", "unmatched", "404") == unmatched_before + 1


def test_metrics_server_disabled_with_port_zero():
    assert start_metrics_server(0) is None


def test_metrics_server_serves_exposition():
    port = _free_port()
    started = start_metrics_server(port)
    assert started is not None
    server, _thread = started
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/metrics", timeout=5) as r:
            body = r.read().decode()
        assert r.status == 200
        assert "http_requests_total" in body
    finally:
        server.shutdown()
        server.server_close()
