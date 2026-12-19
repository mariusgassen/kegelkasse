"""Browser error logging (Grafana Faro), proxied to a Grafana Alloy ``faro.receiver``.

The PWA posts its Faro payloads to this app rather than to Alloy directly: same origin (no CORS,
works on every club domain and PR preview), the collector API key stays server-side and Alloy
never sees member IP addresses. Both routes are public on purpose — errors on the login screen
and the TV scoreboard matter too — so the proxy is rate- and size-limited per client IP.
Disabled (and invisible to the frontend) unless ``FARO_COLLECTOR_URL`` is set.
"""
import json
import logging

from fastapi import APIRouter, HTTPException, Request, Response

from core.config import settings
from core.ratelimit import SlidingWindowLimiter, client_ip

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/telemetry", tags=["telemetry"])

MAX_PAYLOAD_BYTES = 512 * 1024
_MAX_REQUESTS_PER_IP = 120  # per minute; Faro batches events, a busy session sends a few per minute
_limiter = SlidingWindowLimiter(window_seconds=60)


def telemetry_enabled() -> bool:
    return bool(settings.FARO_COLLECTOR_URL)


@router.get("/config")
def get_telemetry_config():
    """Tell the frontend whether to load the Faro SDK at all."""
    return {"enabled": telemetry_enabled()}


async def _forward_to_collector(body: bytes, user_agent: str | None) -> int:
    import httpx
    headers = {"Content-Type": "application/json"}
    if settings.FARO_API_KEY:
        headers["x-api-key"] = settings.FARO_API_KEY
    if user_agent:
        headers["User-Agent"] = user_agent
    async with httpx.AsyncClient(timeout=5) as client:
        resp = await client.post(settings.FARO_COLLECTOR_URL, content=body, headers=headers)
    return resp.status_code


@router.post("/faro", status_code=202, include_in_schema=False)
async def collect(request: Request):
    """Forward one Faro batch (logs, exceptions, measurements, events) to the collector."""
    if not telemetry_enabled():
        raise HTTPException(404, "Telemetry is disabled")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_PAYLOAD_BYTES:
        raise HTTPException(413, "Payload too large")
    if _limiter.hit(client_ip(request), _MAX_REQUESTS_PER_IP):
        raise HTTPException(429, "Too many telemetry requests")
    body = await request.body()
    if len(body) > MAX_PAYLOAD_BYTES:
        raise HTTPException(413, "Payload too large")
    try:
        payload = json.loads(body)
    except ValueError:
        raise HTTPException(400, "Invalid telemetry payload")
    if not isinstance(payload, dict):
        raise HTTPException(400, "Invalid telemetry payload")
    try:
        status = await _forward_to_collector(body, request.headers.get("user-agent"))
    except Exception as exc:
        logger.warning("Faro collector unreachable: %s", exc)
        raise HTTPException(502, "Telemetry collector unavailable")
    if status == 429:
        raise HTTPException(429, "Telemetry collector is rate limiting")
    if status >= 300:
        logger.warning("Faro collector rejected a batch with HTTP %s", status)
        raise HTTPException(502, "Telemetry collector rejected the payload")
    return Response(status_code=202)
