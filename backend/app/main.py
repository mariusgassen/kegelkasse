"""
Kegelkasse API — FastAPI application entry point.
Serves the React PWA from /static and exposes REST API under /api/v1.
"""
import logging
import os
import re
import tomllib
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request

with open(Path(__file__).parent.parent / "pyproject.toml", "rb") as _f:
    __version__ = tomllib.load(_f)["tool"]["poetry"]["version"]
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from starlette.routing import Route

from api.v1 import ai, ai_search, app_icon, audit, audit_log, auth, backups, bowling, club, club_members, club_treasury, comments, committee, corrections, documents, evenings, guest_requests, inventory, passkeys, public, push, receipts, reports, roadmap, schedule, scoreboard, season, stats, stickers, sync, superadmin, telegram, telemetry, uploads, wrapped_prep
from core.config import check_secret_key, settings
from core.events import event_bus
from core.metrics import MetricsMiddleware, start_metrics_server
from core.scheduler import start_scheduler, stop_scheduler
from mcp_roadmap import RoadmapMcpASGI, mcp_session_lifespan

logging.basicConfig(
    level=settings.LOG_LEVEL.upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
for _uvicorn_logger in ("uvicorn", "uvicorn.error", "uvicorn.access"):
    logging.getLogger(_uvicorn_logger).setLevel(settings.LOG_LEVEL.upper())
logger = logging.getLogger(__name__)
check_secret_key(settings.SECRET_KEY)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    metrics_server = start_metrics_server(settings.METRICS_PORT)
    start_scheduler()
    try:
        async with mcp_session_lifespan():
            yield
    finally:
        stop_scheduler()
        if metrics_server:
            metrics_server[0].shutdown()


app = FastAPI(
    title="Kegelkasse API",
    version=__version__,
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

_EVENING_PATH_RE = re.compile(r"^/api/v1/evening/(\d+)/.+")


@app.middleware("http")
async def notify_evening_on_mutate(request: Request, call_next):
    response = await call_next(request)
    if response.status_code >= 500:
        logger.error("%s %s → %s", request.method, request.url.path, response.status_code)
    if request.method in ("POST", "PATCH", "DELETE") and response.status_code < 300:
        m = _EVENING_PATH_RE.match(request.url.path)
        if m:
            await event_bus.publish(int(m.group(1)))
    return response


# CORS — wide open in development, locked down in production
cors_origins = ["*"] if os.getenv("ENVIRONMENT") == "development" else []
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
# Outermost, so it also counts requests that other middleware answers or fails.
app.add_middleware(MetricsMiddleware)

# API routes
app.include_router(ai.router, prefix="/api/v1")
app.include_router(ai_search.router, prefix="/api/v1")
app.include_router(wrapped_prep.router, prefix="/api/v1")
app.include_router(corrections.router, prefix="/api/v1")
app.include_router(auth.router, prefix="/api/v1")
app.include_router(passkeys.router, prefix="/api/v1")
app.include_router(club.router, prefix="/api/v1")
app.include_router(club_members.router, prefix="/api/v1")
app.include_router(club_treasury.router, prefix="/api/v1")
app.include_router(documents.router, prefix="/api/v1")
app.include_router(receipts.router, prefix="/api/v1")
app.include_router(evenings.router, prefix="/api/v1")
app.include_router(stats.router, prefix="/api/v1")
app.include_router(sync.router, prefix="/api/v1")
app.include_router(superadmin.router, prefix="/api/v1")
app.include_router(push.router, prefix="/api/v1")
app.include_router(schedule.router, prefix="/api/v1")
app.include_router(committee.router, prefix="/api/v1")
app.include_router(comments.router, prefix="/api/v1")
app.include_router(uploads.router, prefix="/api/v1")
app.include_router(backups.router, prefix="/api/v1")
app.include_router(reports.router, prefix="/api/v1")
app.include_router(season.router, prefix="/api/v1")
app.include_router(bowling.router, prefix="/api/v1")
app.include_router(scoreboard.router, prefix="/api/v1")
app.include_router(telegram.router, prefix="/api/v1")
app.include_router(public.router, prefix="/api/v1")
app.include_router(guest_requests.router, prefix="/api/v1")
app.include_router(audit.router, prefix="/api/v1")
app.include_router(audit_log.router, prefix="/api/v1")
app.include_router(app_icon.router, prefix="/api/v1")
app.include_router(stickers.router, prefix="/api/v1")
app.include_router(inventory.router, prefix="/api/v1")
app.include_router(roadmap.router, prefix="/api/v1")
app.include_router(telemetry.router, prefix="/api/v1")


@app.get("/api/health")
def health_check():
    return {"status": "ok", "version": __version__}


# Roadmap MCP server (Streamable HTTP over Bearer auth)
_mcp_asgi = RoadmapMcpASGI(app)
app.router.routes.append(
    Route("/mcp", endpoint=_mcp_asgi, methods=["GET", "POST", "DELETE"], include_in_schema=False)
)
app.router.routes.append(
    Route("/mcp/", endpoint=_mcp_asgi, methods=["GET", "POST", "DELETE"], include_in_schema=False)
)


# Serve Docusaurus docs at /docs
docs_static_dir = os.path.join(os.path.dirname(__file__), "..", "docs_static")
if os.path.exists(docs_static_dir):
    app.mount("/docs", StaticFiles(directory=docs_static_dir, html=True), name="docs")

# Serve uploaded files (photos, club logos, avatars) from the local volume or the S3 bucket
app.include_router(uploads.serve_router)

# Serve React PWA
static_dir = os.path.join(os.path.dirname(__file__), "..", "static")
if os.path.exists(static_dir):
    app.mount("/assets", StaticFiles(directory=os.path.join(static_dir, "assets")), name="assets")


    @app.get("/{full_path:path}")
    def serve_frontend(full_path: str):
        file_path = os.path.join(static_dir, full_path)
        if full_path and os.path.isfile(file_path):
            resp = FileResponse(file_path)
            # Service worker must never be stale — browser checks on every load
            if full_path == "sw.js":
                resp.headers["Cache-Control"] = "no-cache"
            return resp
        resp = FileResponse(os.path.join(static_dir, "index.html"))
        resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        return resp
