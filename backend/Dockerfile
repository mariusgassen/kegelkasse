# Stage 1: Build frontend
FROM node:24-slim AS frontend-builder
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci
COPY frontend/ .
RUN npm run build

# Stage 2: Build docs
FROM node:24-slim AS docs-builder
WORKDIR /docs
COPY docs/package.json docs/package-lock.json ./
RUN npm ci
COPY docs/ .
RUN npm run build

# Stage 3: Backend
FROM python:3.14-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl build-essential postgresql-client fonts-liberation && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir poetry==2.5.2 && \
    poetry config virtualenvs.create false
# Claude Code, for the operator's own AI requests (app/core/claude_code.py). Update it by hand.
RUN curl -fsSL https://claude.ai/install.sh | bash -s 2.1.358 && \
    cp -L /root/.local/bin/claude /usr/local/bin/claude && \
    rm -rf /root/.local/bin/claude /root/.local/share/claude /root/.claude /root/.claude.json && \
    claude --version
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
