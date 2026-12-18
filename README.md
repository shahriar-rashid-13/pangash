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

## Quickstart: one command (Windows, macOS, Linux)

Prerequisites: Node.js 22+, Docker Desktop running, and Chrome.

```powershell
git clone <COMPANY_REPO_URL> pangash
cd pangash
npm install
npm link            # once; puts the `pangash` command on your PATH
pangash run
```

No `npm link`? Use `npx pangash run` or `npm run pangash -- run` from the repo folder.

`pangash run` does the first-time setup for you, then keeps the app running:

1. Checks that Docker is installed and running (and tells you to start Docker Desktop if it is not).
2. Creates `.env` with generated secrets if it is missing (`INGEST_KEY`, `MCP_TOKEN`, `WORKER_SECRET`, `BLOB_SIGNING_SECRET`).
3. Starts Postgres (`:55432`) and the sandbox worker (`:8787`) with `docker compose up -d`, and waits for Postgres.
4. Applies migrations, and seeds the golden demo recording only when the database is empty.
5. Builds the MCP server and the Chrome extension if they are not built yet, and prints the unpacked extension folder to load in Chrome.
6. Starts the web app on <http://localhost:3847>. Add `--demo` for the demo shop on `:4010`.

Ctrl+C stops the web app, demo shop and tunnel. Docker keeps running; `pangash stop` runs `docker compose down` (your recordings stay in the Postgres volume; `--wipe` deletes them and asks first).

Other commands: `pangash doctor`, `pangash status`, `pangash help`.

### Share a bug with a developer (QA to developer)

```powershell
pangash run --share        # alias: pangash share
```

This also opens a free public HTTPS tunnel to your local app: Cloudflare Quick Tunnel (`cloudflared`, no account) or `ngrok`, picked automatically (`--tunnel=cloudflared|ngrok|auto`). Install one if you have none: `winget install Cloudflare.cloudflared` or `brew install cloudflared`. Manual port-forwarding also works: set `PANGASH_PUBLIC_URL=https://your-host` first.

1. QA records the bug with the Chrome extension (or the Docker sandbox) on `http://localhost:3847`.
2. In the replay, **Copy link** gives `https://<tunnel>/r/<id>` and **Copy MCP prompt** gives the replay URL, the MCP endpoint and the recording id.
3. The developer opens the link, and adds QA's tunnel to their Cursor MCP config. `pangash run --share` prints this snippet with the real token:

```json
{
  "mcpServers": {
    "pangash-qa": {
      "url": "https://<tunnel>/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_TOKEN>" }
    }
  }
}
```

Cursor then calls `get_recording`, `get_console_logs`, `get_network_requests` and `get_user_events` straight from QA's machine. The tunnel lasts while `pangash run --share` and QA's PC stay up. The MCP token can read every recording on that machine, so send it privately, and change `TEAM_PASSPHRASE` in `.env` before sharing. While a tunnel is active, the sandbox desk only works from the QA machine itself.

### Manual steps (what `pangash run` automates)

```powershell
npm run setup
npm run doctor
docker compose up -d
npm run db:migrate
npm run dev:all        # web :3847 + demo shop :4010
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
scripts              pangash-cli (the `pangash` command), setup, doctor, db-migrate, db-seed, dev-all, status, cleanup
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
