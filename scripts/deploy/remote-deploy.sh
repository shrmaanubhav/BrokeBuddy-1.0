#!/usr/bin/env bash
# Runs ON the production EC2 box (sent by .github/workflows/deploy.yml over SSM).
#
#   1. Checks the new compose files, then puts them in place (old ones kept).
#   2. Pulls the images built for this commit.
#   3. Applies database migrations with the new image, before anything is
#      swapped. If they fail, nothing changes and the old version keeps running.
#   4. Starts the new containers and waits for both health checks.
#   5. If that fails, restores the previous compose files and images.
#
# A rollback restores code, not the database: migrations must keep the old
# code working (add, don't rename or drop; see the release workflow notes).
#
# Inputs (environment): REGISTRY, IMAGE_TAG, AWS_REGION, and the new compose
# files as COMPOSE_B64 / COMPOSE_PROD_B64. APP_DIR defaults to the checkout
# used by the server; KEEP_ROOT is where previous compose files are kept;
# PRUNE_IMAGES=false skips removing unused images. MIGRATION_DATABASE_URL, if set in server/.env.docker,
# is used for migrations; otherwise DATABASE_URL is (Supabase's direct
# address is IPv6-only, which this box can't reach; its session pooler on
# port 5432 supports migrations).
set -euo pipefail

: "${REGISTRY:?}" "${IMAGE_TAG:?}" "${AWS_REGION:?}" "${COMPOSE_B64:?}" "${COMPOSE_PROD_B64:?}"
APP_DIR="${APP_DIR:-/home/ssm-user/BrokeBuddy-1.0}"
SERVER_CONTAINER="brokebuddy-server"
PYTHON_CONTAINER="brokebuddy-python"
KEEP_ROOT="${KEEP_ROOT:-/root/bb-deploys}"
KEEP_DIR="$KEEP_ROOT/$(date -u +%Y%m%dT%H%M%SZ)-before-${IMAGE_TAG:0:7}"

cd "$APP_DIR"

compose() {
  docker compose -f docker-compose.yml -f docker-compose.prod.yml "$@"
}

health_check() {
  local i server python
  for i in $(seq 1 36); do
    server=$(docker inspect -f '{{.State.Health.Status}}' "$SERVER_CONTAINER" 2>/dev/null || true)
    python=$(docker inspect -f '{{.State.Health.Status}}' "$PYTHON_CONTAINER" 2>/dev/null || true)
    echo "Health check $i/36: server=$server, python=$python"
    if [ "$server" = "healthy" ] && [ "$python" = "healthy" ]; then
      echo "Both backend containers are healthy."
      return 0
    fi
    sleep 5
  done
  return 1
}

restore_compose_files() {
  cp -p "$KEEP_DIR/docker-compose.yml" "$KEEP_DIR/docker-compose.prod.yml" .
}

show_logs() {
  docker ps -a || true
  docker logs --tail 80 "$SERVER_CONTAINER" || true
  docker logs --tail 80 "$PYTHON_CONTAINER" || true
}

rollback() {
  echo "ROLLBACK_STARTED: restoring the previous compose files and images"
  restore_compose_files
  export SERVER_IMAGE="$PREVIOUS_SERVER_IMAGE" PYTHON_IMAGE="$PREVIOUS_PYTHON_IMAGE"
  if compose pull && compose up -d --no-build --remove-orphans && health_check; then
    echo "ROLLBACK_RESULT=SUCCESS"
    return 0
  fi
  echo "ROLLBACK_RESULT=FAILED"
  show_logs
  return 1
}

# What runs now, for rollback.
PREVIOUS_SERVER_IMAGE=$(docker inspect -f '{{.Config.Image}}' "$SERVER_CONTAINER")
PREVIOUS_PYTHON_IMAGE=$(docker inspect -f '{{.Config.Image}}' "$PYTHON_CONTAINER")
echo "Previous server image: $PREVIOUS_SERVER_IMAGE"
echo "Previous Python image: $PREVIOUS_PYTHON_IMAGE"

export SERVER_IMAGE="${REGISTRY}/brokebuddy-server:${IMAGE_TAG}"
export PYTHON_IMAGE="${REGISTRY}/brokebuddy-python:${IMAGE_TAG}"

# 1. Compose files from the repo: check them before putting them in place.
mkdir -p "$KEEP_DIR"
chmod 700 "$KEEP_ROOT"
cp -p docker-compose.yml docker-compose.prod.yml "$KEEP_DIR/"
NEW_DIR=$(mktemp -d)
trap 'rm -rf "$NEW_DIR"' EXIT
echo "$COMPOSE_B64" | base64 -d > "$NEW_DIR/docker-compose.yml"
echo "$COMPOSE_PROD_B64" | base64 -d > "$NEW_DIR/docker-compose.prod.yml"
# Relative env_file paths resolve against the first file's folder, so check from the app folder.
if ! docker compose --project-directory "$APP_DIR" -f "$NEW_DIR/docker-compose.yml" -f "$NEW_DIR/docker-compose.prod.yml" config -q; then
  echo "DEPLOYMENT_RESULT=FAILED_COMPOSE_CONFIG"
  exit 1
fi
if cmp -s "$NEW_DIR/docker-compose.yml" docker-compose.yml && cmp -s "$NEW_DIR/docker-compose.prod.yml" docker-compose.prod.yml; then
  echo "Compose files unchanged."
else
  echo "Compose files changed (previous ones kept in $KEEP_DIR):"
  diff -u docker-compose.yml "$NEW_DIR/docker-compose.yml" || true
  diff -u docker-compose.prod.yml "$NEW_DIR/docker-compose.prod.yml" || true
  cp "$NEW_DIR/docker-compose.yml" "$NEW_DIR/docker-compose.prod.yml" .
fi

# 2. Images.
aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "$REGISTRY"
echo "Pulling new images..."
if ! compose pull; then
  restore_compose_files
  echo "DEPLOYMENT_RESULT=FAILED_PULL"
  exit 1
fi

# 3. Migrations, with the new image, before the swap. The image has the
# migrations and the pinned Prisma version; the CLI is fetched for this run.
echo "Applying database migrations..."
# shellcheck disable=SC2016 # expanded inside the container, not here
MIGRATE='set -eo pipefail
V=$(node -p "require(\"./package.json\").devDependencies.prisma")
export DIRECT_URL="${MIGRATION_DATABASE_URL:-$DATABASE_URL}"
npx -y "prisma@$V" migrate deploy 2>&1 | sed "/npm notice/d"'
if ! compose run --rm --no-deps -T --entrypoint sh server -c "$MIGRATE" | sed -E 's/ at "[^"]*"/ at "<database>"/'; then
  restore_compose_files
  echo "DEPLOYMENT_RESULT=FAILED_MIGRATIONS"
  echo "Nothing was swapped: the previous version is still running."
  exit 1
fi

# 4. Swap.
echo "Starting new deployment..."
if ! compose up -d --no-build --remove-orphans; then
  echo "DEPLOYMENT_RESULT=FAILED_START"
  rollback || echo "CRITICAL: deployment and rollback both failed."
  exit 1
fi

echo "Waiting for both containers to become healthy..."
if health_check; then
  echo "DEPLOYMENT_RESULT=SUCCESS"
  # Remove unused images only after a successful deploy (PRUNE_IMAGES=false skips it, e.g. in a test).
  if [ "${PRUNE_IMAGES:-true}" = "true" ]; then docker image prune -af; fi
  df -h /
  exit 0
fi

echo "DEPLOYMENT_RESULT=FAILED_HEALTH_CHECK"
show_logs
rollback || echo "CRITICAL: deployment and rollback both failed."
# Keep unused images for diagnosis and recovery after failure.
exit 1
