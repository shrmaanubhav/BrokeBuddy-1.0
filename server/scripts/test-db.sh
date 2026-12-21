#!/usr/bin/env sh
# Runs the database tests (test/db) against a throwaway PostgreSQL container:
# starts it, applies the real migrations, runs the tests, then removes it.
# Needs Docker. Never touches the database in .env.
set -eu

NAME="brokebuddy-test-db-$$"
PORT="${TEST_DB_PORT:-55433}"
URL="postgresql://postgres:test@127.0.0.1:${PORT}/brokebuddy_test"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM

docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=test -e POSTGRES_DB=brokebuddy_test \
  -p "127.0.0.1:${PORT}:5432" postgres:16-alpine >/dev/null

i=0
until docker exec "$NAME" pg_isready -U postgres -d brokebuddy_test >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -gt 60 ] && { echo "PostgreSQL did not start" >&2; exit 1; }
  sleep 1
done
sleep 1

DATABASE_URL="$URL" DIRECT_URL="$URL" npx prisma migrate deploy >/dev/null

# One file at a time: the files share the database, and some clear it first.
TEST_DATABASE_URL="$URL" node --import ./test/db/setup-db-env.js --test --test-concurrency=1 test/db/*.test.js
