# 🎳 Kegelkasse — Kegelclub Manager

[![Backend Tests](https://github.com/mariusgassen/kegelkasse/actions/workflows/backend-tests.yml/badge.svg)](https://github.com/mariusgassen/kegelkasse/actions/workflows/backend-tests.yml)
[![Frontend Tests](https://github.com/mariusgassen/kegelkasse/actions/workflows/frontend-tests.yml/badge.svg)](https://github.com/mariusgassen/kegelkasse/actions/workflows/frontend-tests.yml)

Full-stack 9-pin bowling club management PWA: evenings, games, penalties, drinks, treasury, schedule/RSVP,
statistics, push/email notifications, offline sync, DE/EN, role-based access (superadmin / admin / member).

**Stack:** FastAPI + PostgreSQL + Alembic · React + TypeScript + Vite + Tailwind · PWA (service worker + IndexedDB) ·
JWT auth · Docker Compose → Coolify.

## Development

```bash
cp .env.example .env          # set DATABASE_URL, SECRET_KEY, FIRST_SUPERADMIN_EMAIL/PASSWORD
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml exec app alembic upgrade head
docker compose -f docker-compose.dev.yml exec app python -m app.scripts.create_admin
# API docs: http://localhost:8000/api/docs
cd frontend && npm install && npm run dev   # → http://localhost:5173
```

Docs (German, Docusaurus): `cd docs && npm install && npm start` → http://localhost:3000

## Roadmap MCP

The backend exposes a Streamable-HTTP MCP server at `/mcp` for managing the in-app roadmap (`list_roadmap_items`, `create_roadmap_item`, `move_roadmap_status`, `update_roadmap_item`, `delete_roadmap_item`, comments, votes, summary).

- **Remote HTTP (`.mcp.json`):** Point to `https://<host>/mcp` with `Authorization: Bearer <MCP_API_TOKEN or user JWT>` (set `MCP_API_TOKEN` on the server to act as platform superadmin).
- **Local `stdio` wrapper:** `uv run backend/app/mcp_roadmap_stdio.py` (supports `KEGELKASSE_URL` + `KEGELKASSE_MCP_TOKEN` / `KEGELKASSE_TOKEN`, or `KEGELKASSE_EMAIL` + `KEGELKASSE_PASSWORD` with automatic JWT refresh). See `.mcp.json.example`.

## Deployment

Migrations and admin seed run on container start. Configure via env vars (see `backend/.env.example`).
`docker-compose.yml` holds `db` and `garage`, both reachable in the Docker network `kegelkasse`. It has to exist
before the stack starts: create a Coolify destination with that name, or run `docker network create kegelkasse`.

**Coolify:** push to Git. The Compose stack is one app, `backend/Dockerfile` (build context `/`) a second one in
the destination `kegelkasse`. That way Coolify does rolling updates, which it does not support for Compose apps:
leave its own health check off (the image has one) and set `DRAIN_SECONDS=8`, so the old container leaves the
proxy before it stops. The stop grace period must be longer than `DRAIN_SECONDS` + 5 s. The defaults in
`docker-compose.app.yml` do not apply there, so set `MEDIA_STORAGE`, `MEDIA_S3_ENDPOINT_URL`, `MEDIA_S3_REGION`
and `METRICS_PORT` yourself.

**Everything in one stack:** `docker-compose.app.yml` adds the app.

```bash
docker compose -f docker-compose.yml -f docker-compose.app.yml up -d
```

Optional browser error logging via Grafana Faro → Alloy: set `FARO_COLLECTOR_URL` / `FARO_API_KEY`
(see the operator docs, `docs/docs/rollen/superadmin.md`). Prometheus metrics are served on the internal
port `METRICS_PORT` (default `9464` in `docker-compose.app.yml`, `0` = off).

## Releases

[release-please](https://github.com/googleapis/release-please) manages versions and `CHANGELOG.md`. PRs are
squash-merged, so the **PR title must be a [Conventional Commit](https://www.conventionalcommits.org/)**:

| Type | Effect |
|---|---|
| `feat` | minor release |
| `fix`, `perf`, `deps`, `revert` | patch release |
| `docs`, `refactor`, `test`, `ci`, `build`, `chore` | no release |
| `feat!:` / `BREAKING CHANGE:` footer | major release |
