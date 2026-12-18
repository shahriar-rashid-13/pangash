# Pangash

**Pangash — Sandboxed browser debug agent with team replay + Cursor MCP**

Pangash records what actually happened in the browser when a bug shows up: the video, plus the DevTools console, network requests (with bodies), user actions, errors and device info. Everything is lined up on one timeline. You share the recording as a replay link, teammates leave timestamped comments, and Cursor can read the same evidence through the Pangash MCP server and explain why it failed.

There are two ways to capture. The **Docker sandbox** runs a page in headless Chromium inside a locked-down container. The **MV3 Chrome extension** records your own tab.

## Features

- **Docker sandbox capture.** At `/sandbox` you open a URL in headless Chromium running in a hardened container (all capabilities dropped, read-only root filesystem, no host mounts, 2 GB / 2 CPU limits). Its network traffic goes through an egress proxy that only allows public addresses plus an allowlist (the demo shop `host.docker.internal:4010` by default). The worker records video (screencast frames encoded with ffmpeg), console, network, actions and resource samples over CDP.
- **MV3 Chrome extension capture.** It records the current tab, takes a screenshot, or captures the full page. `chrome.debugger` (CDP) collects console, network and errors, and an offscreen `MediaRecorder` records tab video as WebM. Stop opens the replay. `Alt+Shift+R` toggles recording.
- **Synced replay viewer** at `/r/<id>`: the video plus **Info**, **Console**, **Network**, **Actions** and **Comments** tabs. Click any event to seek the video, and use Follow, Widen/Split view, Copy as cURL, and plain-language steps you can copy as Markdown.
- **Shareable replay links.** **Copy link** gives a `/r/<id>` URL. No account is needed to view it. The **library** at `/library` lists, renames and deletes recordings behind a team passphrase.
- **Timestamped comments.** Anyone viewing a replay can comment at the current playback time, and clicking a comment jumps to that moment.
- **Cursor MCP server** (`@pangash/mcp`, read-only) over stdio or `/api/mcp` (Streamable HTTP). Tools:
  `get_recording`, `get_console_logs`, `get_network_requests`, `get_network_request_body`, `get_user_events`, `get_events`, `get_metadata`, `get_screenshots`, `list_recordings` (needs the MCP token), and `get_frames` (registered but not implemented yet).
- **Built-in demo shop** on port 4010. Its checkout has deliberate bugs: `POST /api/orders` returns 500 `coupon_service_unavailable`, then a `TypeError` is thrown, and a promo image returns 404.
- **Local-first and free.** Postgres 16 runs in Docker, blobs are files in `data/blobs` behind a pluggable `BlobStore` (an S3 adapter is included), and no paid service is required.

## Quickstart (Windows, PowerShell)

Prerequisites: Node.js 22+, Docker Desktop running, and Chrome.

```powershell
# 1. Install, create .env with generated secrets, check the machine
npm run setup
npm run doctor

# 2. Start Postgres + the sandbox worker, apply migrations, start everything
docker compose up -d
npm run db:migrate
npm run dev:all        # web :3847 + demo shop :4010

# 3. Open http://localhost:3847/sandbox, target http://host.docker.internal:4010,
#    click "Start sandbox", press "Place order", then "Stop" to land on the replay.
```

To try the viewer without Docker, run `npm run dev:fixture` and open <http://localhost:3847/r/goldenSandbox0000000001>.

Full guide: [docs/SETUP.md](docs/SETUP.md)

## Repository structure

```
apps/web             Next.js app: home, /sandbox, /library, replay /r/<id>, REST API v1, /api/mcp
apps/extension       MV3 Chrome extension (WXT)
apps/worker          Sandbox worker: headless Chromium + CDP + egress proxy (Docker image)
apps/demo-shop       Buggy demo shop on :4010
packages/schema      Recording/event schema (zod), clock, redaction, golden fixtures
packages/capture-core  Shared CDP normalizer, clock, event sink, ingest client, action recorder
packages/db          Postgres schema, migrations, repository
packages/storage     BlobStore: filesystem (data/blobs) and S3 adapters
packages/mcp         Read-only MCP server (stdio + HTTP handler)
e2e                  Playwright fixture-viewer test
scripts              setup, doctor, db-migrate, db-seed, dev-all, status, cleanup
docs                 Schema, setup, architecture, isolation, submission
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system design and the single-clock event schema
- [docs/SETUP.md](docs/SETUP.md): local setup, extension, Cursor MCP, troubleshooting
- [docs/SUBMISSION.md](docs/SUBMISSION.md): hackathon submission
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md): 3-minute demo script
- [docs/EVENT_SCHEMA.md](docs/EVENT_SCHEMA.md): the recording and event contract
- [LOCAL_SETUP.md](LOCAL_SETUP.md): detailed Windows setup notes

## Submission links

| Item | Link |
| --- | --- |
| Source repository | <COMPANY_REPO_URL> |
| Live URL | <LIVE_URL> |
| Demo video | <DEMO_VIDEO_URL> |

## Inspiration

Pangash is inspired by [Jam.dev](https://jam.dev). [Crikket](https://github.com/redpangilinan/crikket) was studied for ideas only. It is AGPL, and no Crikket code is used; Pangash is an original implementation.
