# Pangash

Sandboxed browser debug agent with team replay + Cursor MCP.

Reproduce bugs inside **Dockerized Chromium**, capture DevTools telemetry, share sessions with teammates, and let Cursor agents inspect the same evidence over MCP—without host filesystem access.

> **Phase 0 (this branch):** repo layout, Chromium + CDP Docker smoke, env/docs. Capture UI, MCP tools, and replay ship in later phases.
>
> **Crikket policy:** UX inspiration only. Pangash code is original; do not fork or copy AGPL Crikket sources into this repo.

## Repo layout

```
apps/web/              Next.js + TypeScript control app (stub UI in Phase 0)
packages/mcp/          Cursor MCP server package (stub until Phase 3)
docker/chromium/       Chromium image with Chrome DevTools Protocol (CDP)
docker-compose.yml     Local Chromium sandbox
scripts/smoke-cdp.sh   Phase 0 smoke: container up + CDP reachable
.env.example           Ports, storage path, share secret
```

## Prerequisites

- Node.js 20+
- Docker Engine + Docker Compose v2
- Ability to bind a local port (default CDP `9222`)

## Quick start

```bash
# 1. Install workspace deps
cp .env.example .env
npm install

# 2. Start Chromium sandbox and verify CDP
npm run docker:smoke
# equivalent: docker compose up -d --build && curl -fsS http://127.0.0.1:9222/json/version

# 3. (optional) Run the web stub
npm run dev
# opens on WEB_PORT from .env (default 3847) — configure in apps/web if needed
```

### Smoke test details

`npm run docker:smoke` will:

1. `docker compose up -d --build` for the `chromium` service
2. Poll `http://127.0.0.1:$CDP_PORT/json/version` for up to 90s
3. Print the CDP version JSON and exit `0` on success

Tear down:

```bash
npm run docker:down
```

If you see `permission denied` on `/var/run/docker.sock`, either use `sudo` or add your user to the `docker` group and re-login.

## Environment

Copy `.env.example` → `.env`. Important keys for Phase 0 / planning:

| Variable | Purpose | Default |
| --- | --- | --- |
| `WEB_PORT` | Next.js local port | `3847` |
| `CDP_PORT` | Host port for Chromium remote debugging | `9222` |
| `CHROMIUM_SERVICE_NAME` | Compose container name | `pangash-chromium` |
| `PANGASH_STORAGE_PATH` | Session artifact directory (Phase 1+) | `./data/sessions` |
| `PANGASH_SHARE_SECRET` | Share-link signing secret (Phase 2+) | *(change me)* |
| `PANGASH_SESSION_MAX_CPU` | Compose CPU cap | `1.0` |
| `PANGASH_SESSION_MAX_MEMORY` | Compose memory cap | `1024m` |
| `PANGASH_SESSION_MAX_DURATION_SEC` | Session TTL (enforced later) | `1800` |

## What is not in Phase 0

- Capture UI / session API
- CDP collectors (console, network, DOM, screenshots)
- Replay UI or share links
- MCP session tools

## License / contribution note

Internal SJ Innovation hackathon project (Domain 8). Prefer original Pangash implementations over third-party AGPL browser-capture codebases.
