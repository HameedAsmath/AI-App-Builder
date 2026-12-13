#!/usr/bin/env bash
# Rebuild and restart the Loveable backend with the code that's checked out.
# GitHub Actions runs this on the server (after `git reset --hard origin/main`), or run it by hand:
#   cd ~/apps/loveable && git pull && bash deploy/loveable/deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

echo "==> Deploying $(git log -1 --format='%h %s')"

# Builds first; containers are only replaced if the build succeeds. migrate runs before api/worker.
# The worker gets 40s to save work in progress (stop_grace_period) and its runs resume on the new one.
docker compose up -d --build --remove-orphans

# Caddy picks up any change to deploy/infra/sites/*.caddy (no downtime)
docker compose -f ../infra/compose.yaml exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true

echo "==> Waiting for the API"
for _ in $(seq 1 30); do
  if docker compose exec -T api python -c \
      "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health/ready')" 2>/dev/null; then
    docker image prune -f >/dev/null   # drop old images so the disk doesn't fill up
    echo "==> Deployed. API is healthy."
    exit 0
  fi
  sleep 2
done

echo "==> API did not become healthy" >&2
docker compose ps >&2
docker compose logs --tail 50 api worker migrate >&2
exit 1
