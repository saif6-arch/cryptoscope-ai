#!/usr/bin/env bash
set -euo pipefail

# Enzonic assigns the listening port through SERVER_PORT.
PORT="${SERVER_PORT:-8000}"
exec python -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --workers 1
