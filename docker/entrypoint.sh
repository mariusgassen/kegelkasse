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
exec uvicorn main:app --host 0.0.0.0 --port 8000
