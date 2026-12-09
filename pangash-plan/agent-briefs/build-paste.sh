#!/usr/bin/env bash
# Same as `node build-paste.mjs` (kept for bash users).
set -euo pipefail
cd "$(dirname "$0")"
node build-paste.mjs
