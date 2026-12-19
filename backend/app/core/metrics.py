"""Prometheus metrics for the API, served on a separate internal port.

``METRICS_PORT`` (0 = off) opens a small HTTP server next to uvicorn. Coolify only routes port
8000 through Traefik, so the metrics are reachable from the Docker network (Grafana Alloy) but
not from the internet.
"""
import logging
import time
from threading import Thread
from wsgiref.simple_server import WSGIServer

from prometheus_client import Counter, Histogram, start_http_server
from starlette.routing import Mount
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger(__name__)

HTTP_REQUESTS = Counter(
    "http_requests_total",
    "HTTP requests handled by the API.",
    ["method", "route", "status"],
)
HTTP_LATENCY = Histogram(
    "http_request_duration_seconds",
    "Time until the response headers were sent (streaming responses count until their start).",
    ["method", "route"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)


def _route_label(scope: Scope) -> str:
    """The matched route template (e.g. ``/api/v1/evening/{eid}``), never the raw path.

    FastAPI keeps included routers nested, so ``route.path`` is relative to the router
    (``/evening/{eid}``). The router prefix is static, so it is the leading part of the request
    path minus the segments the relative template consumes (a ``{x:path}`` parameter may span
    several).

    Mounted apps (static ``/assets``, ``/docs``) are labelled by their mount path, e.g.
    ``/assets/*``. FastAPI sets no route for plain Starlette routes (``/mcp``); without path
    parameters their path is their template.
    """
    route = scope.get("route")
    params = scope.get("path_params") or {}
    mount = scope.get("root_path", "")[len(scope.get("app_root_path") or ""):]
    if mount and (route is None or isinstance(route, Mount)):
        return f"{mount}/*"
    template = getattr(route, "path", None)
    if not template:
        return scope["path"] if "endpoint" in scope and not params else "unmatched"
    consumed = 0
    for segment in template.split("/")[1:]:
        name = segment[1:-1].split(":")[0] if segment.startswith("{") and segment.endswith(":path}") else None
        consumed += len(str(params.get(name, "")).split("/")) if name else 1
    segments = scope["path"].split("/")
    prefix = "/".join(segments[: max(len(segments) - consumed, 1)])
    return prefix + template


class MetricsMiddleware:
    """Counts requests and their latency per route template and status code."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        start = time.perf_counter()
        status = 500
        recorded = False

        def record() -> None:
            nonlocal recorded
            if recorded:
                return
            recorded = True
            method = scope["method"]
            route = _route_label(scope)
            HTTP_REQUESTS.labels(method, route, str(status)).inc()
            HTTP_LATENCY.labels(method, route).observe(time.perf_counter() - start)

        async def send_wrapper(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                record()
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            record()


def start_metrics_server(port: int) -> tuple[WSGIServer, Thread] | None:
    """Serve ``/metrics`` on ``port`` in a background thread; ``None`` when disabled (port 0)."""
    if not port:
        return None
    server, thread = start_http_server(port)
    logger.info("Prometheus metrics on :%d/metrics", port)
    return server, thread
