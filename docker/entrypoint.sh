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
set -- uvicorn main:app --host 0.0.0.0 --port 8000 --timeout-graceful-shutdown 5

rm -f /tmp/draining
if [ "${DRAIN_SECONDS:-0}" -eq 0 ]; then
  exec "$@"
fi

# Rolling updates: on stop, first fail the health check (see backend/Dockerfile) so that Traefik sends
# new requests only to the new container, and keep answering until it has done so. Otherwise requests
# would still reach this container after uvicorn has closed its port (502).
"$@" &
pid=$!
trap 'echo "[Kegelkasse] Draining for ${DRAIN_SECONDS}s..."; touch /tmp/draining; sleep "$DRAIN_SECONDS"; kill -TERM "$pid" 2>/dev/null || true' TERM INT
status=0
wait "$pid" || status=$?
# The signal interrupts the first wait; the second one returns when uvicorn has shut down.
if [ -e /tmp/draining ]; then
  status=0
  wait "$pid" || status=$?
fi
exit "$status"
