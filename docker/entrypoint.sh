#!/bin/sh
set -e
export PYTHONPATH=/app/app
echo "[Kegelkasse] Running database migrations..."
# "heads": if two merged PRs ever leave parallel migrations, the app still starts.
# tests/test_migrations.py reports that case so the chain gets joined afterwards.
cd /app && alembic upgrade heads
echo "[Kegelkasse] Seeding initial data..."
python -m app.scripts.create_admin
echo "[Kegelkasse] Starting server..."
# Live streams (evening, TV scoreboard) never end on their own. Without a limit they hold up the
# shutdown until Docker kills the container, so every deploy would take 30 s longer.
exec uvicorn main:app --host 0.0.0.0 --port 8000 --timeout-graceful-shutdown 5
