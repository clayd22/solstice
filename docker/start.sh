#!/bin/sh
set -eu

# Wait for dependencies before starting the app processes.
until nc -z postgres 5432; do
  sleep 1
done

until nc -z chroma 8000; do
  sleep 1
done

cd /app/backend
pnpm exec prisma migrate deploy
node dist/main.js &
BACKEND_PID=$!

cd /app/frontend
pnpm exec next start -H 0.0.0.0 -p 3000 &
FRONTEND_PID=$!

cleanup() {
  kill "$BACKEND_PID" "$FRONTEND_PID" 2>/dev/null || true
}

trap cleanup INT TERM
wait -n "$BACKEND_PID" "$FRONTEND_PID"
