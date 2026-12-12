#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Starting DAWsome Backend (FastAPI on :8000)..."
(
  cd "$ROOT_DIR/backend"
  ./.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000 --reload
) &
BACK_PID=$!

echo "Starting DAWsome Frontend (Vite on :5173)..."
(
  cd "$ROOT_DIR/frontend"
  npm run dev
) &
FRONT_PID=$!

trap "kill $BACK_PID $FRONT_PID 2>/dev/null || true" EXIT INT TERM
wait
