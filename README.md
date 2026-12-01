# Pangash

Sandboxed browser debug agent with team replay + Cursor MCP.

Reproduce bugs inside **Dockerized Chromium**, capture DevTools telemetry, share sessions with teammates, and let Cursor agents inspect the same evidence over MCP—without host filesystem access.

> **Phase 3–5 (this branch):** MCP tools, isolation/submission docs, cold-start README. Capture + replay + share included.
>
> **Crikket policy:** UX inspiration only. Pangash code is original; do not fork or copy AGPL Crikket sources into this repo.

## Repo layout

```
apps/web/              Next.js + TypeScript control app + session API
packages/mcp/          Cursor MCP server package (stub until Phase 3)
docker/chromium/       Chromium image with Chrome DevTools Protocol (CDP)
docker-compose.yml     Shared Chromium image build + optional long-lived smoke container
scripts/smoke-cdp.sh   CDP smoke: container up + /json/version
data/sessions/         Local artifact store + SQLite (gitignored)
.env.example           Ports, storage path, resource caps, share secret
```

## Prerequisites

- Node.js 20+ (Node 24 tested)
- Docker Engine + Docker Compose v2
- Ability to bind local ports (compose CDP `9222`, session CDP `9230–9299`)

## Quick start

```bash
# 1. Install workspace deps
cp .env.example .env
npm install

# 2. Build Chromium image and verify CDP smoke
npm run docker:smoke
# → http://127.0.0.1:9222/json/version must return HeadlessChrome JSON

# 3. Run the web app (session API + capture UI)
npm run dev
# opens on WEB_PORT (default 3847)
```

### Capture a failing page (Phase 1 done-when)

1. Open [http://127.0.0.1:3847/sessions/new](http://127.0.0.1:3847/sessions/new)
2. Keep the default target (`/fixtures/fail.html`) or paste any URL
3. Click **Create & start** — Pangash boots a Docker Chromium sandbox, navigates, and collects CDP events
4. Click **Stop & finalize** — screenshot + DOM snapshot flush to disk
5. Confirm console ≥1 error, network ≥1 entry, and a screenshot on the session page

`localhost` / `127.0.0.1` targets are rewritten to `host.docker.internal` so the sandbox can reach the Next.js app on the host.

Tear down shared smoke container:

```bash
npm run docker:down
```

## Environment

Copy `.env.example` → `.env`. Important keys:

| Variable | Purpose | Default |
| --- | --- | --- |
| `WEB_PORT` | Next.js local port | `3847` |
| `CDP_PORT` | Shared compose Chromium debug port | `9222` |
| `PANGASH_CHROMIUM_IMAGE` | Image for per-session sandboxes | `pangash-chromium:local` |
| `PANGASH_CDP_PORT_START` / `_END` | Ephemeral session CDP port range | `9230`–`9299` |
| `PANGASH_STORAGE_PATH` | Session artifacts + SQLite | `./data/sessions` |
| `PANGASH_SHARE_SECRET` | Share-link signing secret (Phase 2+) | *(change me)* |
| `PANGASH_SESSION_MAX_CPU` | Per-session CPU cap | `1.0` |
| `PANGASH_SESSION_MAX_MEMORY` | Per-session memory cap | `1024m` |
| `PANGASH_SESSION_MAX_DURATION_SEC` | Auto-stop TTL | `1800` |

## Session API (Phase 1)

| Method | Path | Action |
| --- | --- | --- |
| `GET` | `/api/sessions` | List sessions |
| `POST` | `/api/sessions` | Create `{ title?, targetUrl }` |
| `GET` | `/api/sessions/:id` | Get session + artifact counts |
| `POST` | `/api/sessions/:id/start` | Start Docker sandbox + collectors |
| `POST` | `/api/sessions/:id/stop` | Stop collectors + container |
| `GET` | `/api/sessions/:id/artifacts` | Console / network / DOM / screenshots |

### Share a session (Phase 2)

1. Open a stopped session detail page
2. Click **Create 7-day link**
3. Open `/share/<token>` (incognito OK) — same console/network/screenshots, read-only
4. **Revoke** invalidates the token immediately

### Cursor MCP (Phase 3)

```bash
npm run mcp:build
# keep `npm run dev` running, then add docs/mcp.json to Cursor MCP settings
```

Tools: `list_sessions`, `get_console_logs`, `get_network_log`, `get_dom_snapshot`, `get_screenshots`, `get_session_summary`.

Ask Cursor: “Why did this session fail?” — agent should cite `get_session_summary` evidence (no host FS tools).

## Docs

- [`docs/ISOLATION.md`](docs/ISOLATION.md) — sandbox / MCP / share trust boundaries
- [`docs/SUBMISSION.md`](docs/SUBMISSION.md) — Domain 8 checklist + demo script
- [`docs/mcp.json`](docs/mcp.json) — Cursor MCP config sample

## License / contribution note

Internal SJ Innovation hackathon project (Domain 8). Prefer original Pangash implementations over third-party AGPL browser-capture codebases.
