# Pangash — Hackathon submission

**Title:** Pangash — Sandboxed browser debug agent with team replay + Cursor MCP
**Deadline:** 18 Dec 2026, 1:00 PM BDT
**Domain:** Developer tools / debugging and QA collaboration (bug capture, session replay, MCP for AI coding agents)

## Links

| Item | Link |
| --- | --- |
| Source repository (company GitHub) | <COMPANY_REPO_URL> |
| Live URL | <LIVE_URL> |
| Demo video | <DEMO_VIDEO_URL> |

If <LIVE_URL> is still a placeholder, Pangash runs locally. Follow "Run locally" below; the demo video shows the full flow.

## What Pangash does

A bug report that says "checkout is broken" usually leaves out the details a developer needs. Pangash records the session: the video plus console logs, network requests and bodies, user actions, errors and device info, all on one timeline. It turns that into a replay link the team can comment on, and exposes the same evidence to Cursor through MCP so an AI agent can diagnose the failure from facts instead of guesses.

## What was built

| Area | Status |
| --- | --- |
| Shared event schema with one clock (`t` = ms since recording start), zod validation, redaction, golden fixture | Built (`packages/schema`, [EVENT_SCHEMA.md](EVENT_SCHEMA.md)) |
| Postgres 16 (Docker) + `BlobStore` with filesystem storage in `data/blobs` and an S3 adapter | Built (`packages/db`, `packages/storage`) |
| Docker sandbox worker: headless Chromium, CDP capture, ffmpeg MP4, egress proxy, hardened container | Built (`apps/worker`, `/sandbox`) |
| MV3 Chrome extension: record tab, screenshot, full page via `chrome.debugger` + tab capture | Built (`apps/extension`) |
| Synced replay viewer with Info / Console / Network / Actions / Comments, click-to-seek, cURL copy, steps | Built (`/r/<id>`) |
| Share links (`/r/<id>`, no account needed) + library behind a team passphrase | Built |
| Timestamped comments | Built |
| Read-only MCP server over stdio and `/api/mcp` | Built (`packages/mcp`) |
| Demo shop with a deliberate checkout bug | Built (`apps/demo-shop`, :4010) |

**Verification.** The capture, replay and MCP pieces were exercised locally during development. Track handoffs record sandbox sessions with aligned video, console, network bodies and actions, and extension recordings in the local database. Before submitting, run the smoke checklist below and tick what passes:

- [ ] `npm run doctor` reports no failures
- [ ] Sandbox: record the demo shop checkout bug, and the replay shows video + console error + the 500 on `POST /api/orders`
- [ ] Extension: record the same bug in a Chrome tab, and the replay includes video
- [ ] The share link opens in another browser profile and shows the same console and network data
- [ ] `pangash run --share` prints a public URL, **Copy link** copies `https://<tunnel>/r/<id>`, and a second machine's Cursor reads the recording through `https://<tunnel>/api/mcp` with the bearer token
- [ ] A timestamped comment can be added and jumps to its moment
- [ ] Cursor with the Pangash MCP explains why "Place order" failed, citing console and network evidence
- [ ] `npm test` passes

## How judges can test it

**Live URL:** open <LIVE_URL> and a replay link such as `<LIVE_URL>/r/<id>`. The viewer, comments and HTTP MCP endpoint are served from the web app. Docker sandbox capture runs locally.

**Run locally with one command (Windows, macOS or Linux, Node 22+, Docker Desktop running):**

```powershell
git clone <COMPANY_REPO_URL> pangash
cd pangash
npm install
npm link                 # once; or skip it and use `npx pangash run`
pangash run --demo
```

`pangash run` creates `.env` with generated secrets, starts Postgres and the sandbox worker, applies migrations, seeds the golden recording on an empty database, builds the MCP server and the Chrome extension, and starts the web app on <http://localhost:3847> (plus the demo shop on :4010 with `--demo`). Open <http://localhost:3847/sandbox>, enter `http://host.docker.internal:4010`, click **Start sandbox**, press **Place order**, then **Stop**.

Without Docker, run `npm run dev:fixture` and open <http://localhost:3847/r/goldenSandbox0000000001>.

**QA to developer, no cloud:** `pangash run --share` (alias `pangash share`) adds a free public tunnel (Cloudflare Quick Tunnel or ngrok, or manual port-forwarding through `PANGASH_PUBLIC_URL`). QA records with the extension or the sandbox, copies the replay link (`https://<tunnel>/r/<id>`), and the developer points Cursor at `https://<tunnel>/api/mcp` with `Authorization: Bearer <MCP_TOKEN>`. Cursor then reads the console logs, network requests, user actions and metadata directly from QA's machine. Details: [SETUP.md](SETUP.md#6-share-with-a-developer-tunnel--cursor-mcp-qa-to-developer).

Extension and Cursor MCP setup: [SETUP.md](SETUP.md). Architecture: [ARCHITECTURE.md](ARCHITECTURE.md). Demo walkthrough: [DEMO_SCRIPT.md](DEMO_SCRIPT.md).

## Known limitations

- Built and tested as a local-first app. Cloud deployment was not part of the core build.
- The MCP server is read-only. It has no browser-control tools, and `get_frames` is registered but not implemented.
- The extension records no audio and has no countdown or rolling replay buffer. Chrome shows a "started debugging this browser" infobar while recording.
- Screenshot annotation, Slack/GitHub issue push, live co-debugging and AI summaries are not included.
- Tunnel sharing needs `cloudflared` or `ngrok` installed on the QA machine (or your own port-forwarding). Quick Tunnel URLs change on every start, and the tunnel only lives while QA's PC runs `pangash run --share`. While a tunnel is active the sandbox desk is limited to the QA machine.
- `npm run lint` reports existing React hook-rule errors in the home, library and replay components. They are not related to capture, replay data or MCP.
- [ISOLATION.md](ISOLATION.md) is an early draft. The current container hardening is described in [ARCHITECTURE.md](ARCHITECTURE.md) and `apps/worker/compose.yaml`.

## Next steps

- Deploy the viewer on free tiers (Vercel + hosted Postgres + S3-compatible storage) with seeded recordings.
- Add end-to-end smoke tests for both capture paths.
- Add screenshot annotation, issue push to Slack/GitHub, and optional local AI summaries and repro steps.
- Add MCP browser-control tools for agent-driven sandbox reproduction, within the same isolation limits.

## Originality

Pangash is inspired by Jam.dev. Crikket (AGPL) was used as a reference for ideas only, and no Crikket code is included.
