#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-start-and-test}"
HOST="${CRYPTOSCOPE_HOST:-127.0.0.1}"
PORT="${PORT:-8000}"
BASE="${CRYPTOSCOPE_BASE_URL:-http://${HOST}:${PORT}}"
mkdir -p logs test-reports
if [[ "$MODE" == "test-only" ]]; then exec python scripts/termux_live_test.py --base-url "$BASE" "${@:2}"; fi
if [[ "$MODE" != "start-and-test" ]]; then echo "Usage: bash scripts/termux.sh [start-and-test|test-only] [tester options]" >&2; exit 2; fi
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
if [[ -f .termux-uvicorn.pid ]] && kill -0 "$(cat .termux-uvicorn.pid)" 2>/dev/null; then
 echo "Reusing FastAPI PID $(cat .termux-uvicorn.pid)"
else
 nohup python -m uvicorn app.main:app --host "$HOST" --port "$PORT" > logs/termux-uvicorn.log 2>&1 &
 echo $! > .termux-uvicorn.pid
fi
READY=0
for _ in $(seq 1 60); do
 if python - "$BASE/api/health" <<'PY'
import sys,urllib.request
try:
 r=urllib.request.urlopen(sys.argv[1],timeout=2);raise SystemExit(0 if r.status==200 else 1)
except Exception:raise SystemExit(1)
PY
 then READY=1;break;fi
 sleep 2
done
if [[ "$READY" != 1 ]]; then echo "FastAPI not ready; inspect logs/termux-uvicorn.log" >&2;exit 1;fi
if python scripts/termux_live_test.py --base-url "$BASE" "${@:2}"; then RC=0;else RC=$?;fi
echo "Server remains running. Stop: kill \$(cat .termux-uvicorn.pid)"
exit "$RC"
