#!/usr/bin/env bash
# Phase 0 smoke: Chromium container starts and CDP HTTP is reachable.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

CDP_PORT="${CDP_PORT:-9222}"
COMPOSE=(docker compose)
if ! docker info >/dev/null 2>&1; then
  if command -v sudo >/dev/null 2>&1 && sudo docker info >/dev/null 2>&1; then
    COMPOSE=(sudo docker compose)
  else
    echo "error: cannot talk to Docker daemon (try: sudo usermod -aG docker \$USER && newgrp docker)" >&2
    exit 1
  fi
fi

echo "==> Building and starting pangash Chromium (CDP on host port ${CDP_PORT})"
"${COMPOSE[@]}" up -d --build

echo "==> Waiting for CDP /json/version"
deadline=$((SECONDS + 90))
last_err=""
while (( SECONDS < deadline )); do
  if out="$(curl -fsS "http://127.0.0.1:${CDP_PORT}/json/version" 2>/tmp/pangash-cdp-err)"; then
    echo "OK: CDP reachable on http://127.0.0.1:${CDP_PORT}"
    echo "$out" | head -c 500
    echo
    exit 0
  fi
  last_err="$(cat /tmp/pangash-cdp-err 2>/dev/null || true)"
  sleep 2
done

echo "error: CDP did not become ready within 90s" >&2
echo "last curl error: ${last_err}" >&2
"${COMPOSE[@]}" ps >&2 || true
"${COMPOSE[@]}" logs --tail=80 chromium >&2 || true
exit 1
