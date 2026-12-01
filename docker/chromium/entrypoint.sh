#!/usr/bin/env bash
# Start Chromium with CDP on loopback, then proxy it to 0.0.0.0 for Docker port publish.
# Newer Chromium builds bind DevTools to localhost only; socat exposes the port for compose.
set -euo pipefail

CDP_PORT="${CDP_PORT:-9222}"
INTERNAL_CDP_PORT="${INTERNAL_CDP_PORT:-9223}"
USER_DATA_DIR="${USER_DATA_DIR:-/tmp/pangash-chromium-profile}"

mkdir -p "${USER_DATA_DIR}"
# Stale Singleton locks from a previous container reuse of the same volume break startup.
rm -f "${USER_DATA_DIR}/SingletonLock" \
  "${USER_DATA_DIR}/SingletonCookie" \
  "${USER_DATA_DIR}/SingletonSocket"

socat \
  "TCP-LISTEN:${CDP_PORT},bind=0.0.0.0,fork,reuseaddr" \
  "TCP:127.0.0.1:${INTERNAL_CDP_PORT}" &
SOCAT_PID=$!

cleanup() {
  kill "$SOCAT_PID" >/dev/null 2>&1 || true
  if [[ -n "${CHROMIUM_PID:-}" ]]; then
    kill "$CHROMIUM_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

# Run Chromium in the background so the entrypoint can supervise both processes.
chromium \
  --headless=new \
  --no-sandbox \
  --disable-gpu \
  --disable-dev-shm-usage \
  --disable-software-rasterizer \
  --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port="${INTERNAL_CDP_PORT}" \
  --remote-allow-origins="*" \
  --user-data-dir="${USER_DATA_DIR}" \
  "$@" &
CHROMIUM_PID=$!

# Prefer Chromium staying up; if it exits, surface its status.
wait "$CHROMIUM_PID"
exit $?
