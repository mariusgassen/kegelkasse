# Stage 1: Build frontend
FROM node:26-slim AS frontend-builder
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci
COPY frontend/ .
RUN npm run build

# Stage 2: Build docs
FROM node:26-slim AS docs-builder
WORKDIR /docs
COPY docs/package.json docs/package-lock.json ./
RUN npm ci
COPY docs/ .
RUN npm run build

# Stage 3: Claude Code, for the operator's own AI requests (app/core/claude_code.py)
FROM node:26-slim AS claude-code
WORKDIR /claude-code
COPY docker/claude-code/package.json docker/claude-code/package-lock.json ./
RUN npm ci

# Stage 4: Backend
FROM python:3.14-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl build-essential postgresql-client fonts-liberation && rm -rf /var/lib/apt/lists/*
COPY backend/build-requirements/requirements.txt /tmp/build-requirements.txt
RUN pip install --no-cache-dir -r /tmp/build-requirements.txt && \
    poetry config virtualenvs.create false
COPY --from=claude-code /claude-code/node_modules/@anthropic-ai/claude-code/bin/claude.exe /usr/local/bin/claude
COPY backend/pyproject.toml backend/poetry.lock ./
RUN poetry install --no-root --only main
COPY backend/ .
COPY --from=frontend-builder /frontend/dist ./static
COPY --from=docs-builder /docs/build ./docs_static
# Markdown sources for the AI search's docs index (core/docs_index.py)
COPY docs/docs ./docs_src
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 8000
# One failed probe is enough, so that a draining container leaves the proxy within one interval (see
# entrypoint.sh). A slow answer is forgiven by curl's own retries instead (about 20 s).
HEALTHCHECK --interval=5s --timeout=30s --retries=1 --start-period=60s --start-interval=1s \
    CMD test ! -e /tmp/draining && curl -fsS --max-time 5 --retry 3 --retry-delay 1 --retry-connrefused http://localhost:8000/api/health
ENTRYPOINT ["/entrypoint.sh"]
