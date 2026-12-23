#!/usr/bin/env sh
# BUD evaluation: 52 questions with known answers, asked to the real agent.
#
#   scripts/run-evals.sh --truth        check the answer key only (no Groq calls)
#   scripts/run-evals.sh                full run: calls Groq with python/.env's key
#   scripts/run-evals.sh --only payees  one group (or comma-separated case ids)
#
# Starts a throwaway PostgreSQL container with made-up data
# (python/evals/fixture.json) and the real internal tool API, runs
# python/evals/run.py, then removes everything. Needs Docker, Node and
# Python with python/requirements.txt (set PYTHON to choose the interpreter).
# A full run takes about 50 minutes on Groq's free plan.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PYTHON="${PYTHON:-python3}"
NAME="brokebuddy-eval-db-$$"
PORT="${EVAL_DB_PORT:-55435}"
URL="postgresql://postgres:eval@127.0.0.1:${PORT}/brokebuddy_eval"
SERVER_PID=""

cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=eval -e POSTGRES_DB=brokebuddy_eval \
  -p "127.0.0.1:${PORT}:5432" postgres:16-alpine >/dev/null

i=0
until docker exec "$NAME" pg_isready -U postgres -d brokebuddy_eval >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -gt 60 ] && { echo "PostgreSQL did not start" >&2; exit 1; }
  sleep 1
done
sleep 1

# Throwaway secrets for this run only; they never leave this machine.
INTERNAL_API_TOKEN="$(openssl rand -hex 32)"
JWT_SECRET="$(openssl rand -hex 32)"
export INTERNAL_API_TOKEN JWT_SECRET

cd "$ROOT/server"
DATABASE_URL="$URL" DIRECT_URL="$URL" npx prisma migrate deploy >/dev/null

LOG="$(mktemp)"
DATABASE_URL="$URL" NODE_ENV=test node scripts/eval-server.mjs >"$LOG" 2>&1 &
SERVER_PID=$!

i=0
until grep -q "EVAL SERVER READY" "$LOG"; do
  i=$((i + 1))
  if [ "$i" -gt 60 ] || ! kill -0 "$SERVER_PID" 2>/dev/null; then
    cat "$LOG" >&2
    exit 1
  fi
  sleep 1
done

cd "$ROOT/python"
# -u: print each result as it happens, even when output goes to a file.
EXPRESS_INTERNAL_URL="http://127.0.0.1:4201" EVAL_MINT_URL="http://127.0.0.1:4202" "$PYTHON" -u evals/run.py "$@"
