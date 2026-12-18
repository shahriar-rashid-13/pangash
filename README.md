# Pangash

**Pangash — Sandboxed browser debug agent with team replay + Cursor MCP**

Pangash records what actually happened in the browser when a bug shows up: the video, plus the DevTools console, network requests (with bodies), user actions, errors and device info. Everything is lined up on one timeline. You share the recording as a replay link, teammates leave timestamped comments, and Cursor can read the same evidence through the Pangash MCP server and explain why it failed.

There are two ways to capture. The **Docker sandbox** runs a page in headless Chromium inside a locked-down container. The **MV3 Chrome extension** records your own tab.

## Features

- **Docker sandbox capture.** At `/sandbox` you open a URL in headless Chromium running in a hardened container (all capabilities dropped, read-only root filesystem, no host mounts, 2 GB / 2 CPU limits). Its network traffic goes through an egress proxy that only allows public addresses plus an allowlist (the demo shop `host.docker.internal:4010` by default). The worker records video (screencast frames encoded with ffmpeg), console, network, actions and resource samples over CDP.
- **MV3 Chrome extension capture.** It records the current tab, takes a screenshot, or captures the full page. `chrome.debugger` (CDP) collects console, network and errors, and an offscreen `MediaRecorder` records tab video as WebM. Stop opens the replay. `Alt+Shift+R` toggles recording.
- **Synced replay viewer** at `/r/<id>`: the video plus **Info**, **Console**, **Network**, **Actions** and **Comments** tabs. Click any event to seek the video, and use Follow, Widen/Split view, Copy as cURL, and plain-language steps you can copy as Markdown.
- **Shareable replay links.** **Copy link** gives a `/r/<id>` URL. No account is needed to view it. The **library** at `/library` lists, renames and deletes recordings with no login.
- **Timestamped comments.** Anyone viewing a replay can comment at the current playback time, and clicking a comment jumps to that moment.
- **Cursor MCP server** (`@pangash/mcp`, read-only) over stdio or `/api/mcp` (Streamable HTTP). Tools:
  `get_recording`, `get_console_logs`, `get_network_requests`, `get_network_request_body`, `get_user_events`, `get_events`, `get_metadata`, `get_screenshots`, `list_recordings` (needs the MCP token), and `get_frames` (registered but not implemented yet).
- **Built-in demo shop** on port 4010. Its checkout has deliberate bugs: `POST /api/orders` returns 500 `coupon_service_unavailable`, then a `TypeError` is thrown, and a promo image returns 404.
- **Local-first and free.** Postgres 16 runs in Docker, blobs are files in `data/blobs` behind a pluggable `BlobStore` (an S3 adapter is included), and no paid service is required.

## Setup (short)

### What you need installed first

| Dependency | Why | Install |
| --- | --- | --- |
| **Node.js 22+** | Runs the web app, CLI, and extension build | [nodejs.org](https://nodejs.org/) or `winget install OpenJS.NodeJS.LTS` |
| **Docker Desktop** (running) | Postgres + sandbox worker containers | [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) — start it and wait until Engine is running |
| **Google Chrome** | Load the unpacked extension (optional for sandbox-only demos) | [google.com/chrome](https://www.google.com/chrome/) |
| **ngrok 3.5+** + free authtoken | Only needed for `--share` (public HTTPS link) | Download from [ngrok.com/download](https://ngrok.com/download) (prefer over winget), then one-time: `ngrok config add-authtoken <token>` from [dashboard](https://dashboard.ngrok.com/get-started/your-authtoken) |

### Run it

```powershell
git clone <COMPANY_REPO_URL> pangash
cd pangash
npm install
npm run pangash-run -- --share --demo
```

That one command creates `.env` if needed, starts Docker (Postgres + worker), migrates/seeds, builds MCP + extension when missing, starts the web app on **http://localhost:3847**, the demo shop on **http://localhost:4010**, and an **ngrok** public URL.

- Local only (no tunnel): `npm run pangash-run -- --demo`
- Stop containers later: `npm run pangash -- stop` (recordings stay; Ctrl+C stops Node/ngrok first)

### Share a bug with a developer

1. Leave `npm run pangash-run -- --share --demo` running. Copy the **Public Replay URL** from the terminal banner.
2. Record via **http://localhost:3847/sandbox** (target `http://host.docker.internal:4010`) or the Chrome extension.
3. On the replay page, use **Copy link** / **Copy MCP prompt** — they use the ngrok URL.
4. Developer opens the link and adds the printed Cursor MCP snippet (`https://<ngrok>/api/mcp` + `MCP_TOKEN`).

Free ngrok may show a one-time **Visit Site** page — click it once (not a Pangash login). Library has **no login**. MCP token is private. Sandbox start/stop stays on the QA machine while the tunnel is up.

More detail: [docs/SETUP.md](docs/SETUP.md). Without Docker, viewer only: `npm run dev:fixture` → <http://localhost:3847/r/goldenSandbox0000000001>.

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
