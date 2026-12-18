# Pangash architecture

**Pangash — Sandboxed browser debug agent with team replay + Cursor MCP**

## System overview

```mermaid
flowchart LR
  subgraph Capture["Capture planes"]
    EXT["MV3 Chrome extension<br/>chrome.debugger (CDP) + tabCapture/MediaRecorder"]
    subgraph Docker["Docker"]
      WORKER["Sandbox worker :8787<br/>headless Chromium + CDP + ffmpeg"]
      PROXY["Egress proxy<br/>public-only + allowlist"]
      PG[("Postgres 16<br/>:55432")]
    end
    WORKER --- PROXY
  end

  subgraph Web["Next.js web app :3847"]
    API["REST API v1<br/>recordings, events, assets, comments"]
    VIEW["Replay viewer /r/&lt;id&gt;<br/>video + Info / Console / Network / Actions / Comments"]
    SBX["Sandbox desk /sandbox"]
    LIB["Library /library"]
    MCPHTTP["/api/mcp<br/>Streamable HTTP"]
  end

  BLOBS[("BlobStore<br/>fs: data/blobs · s3 adapter")]
  STDIO["@pangash/mcp (stdio)"]
  CURSOR["Cursor / MCP client"]
  TEAM["Teammates<br/>share link /r/&lt;id&gt;"]

  EXT -- "events, WebM video, screenshots" --> API
  SBX -- "start / drive / stop" --> WORKER
  WORKER -- "events, MP4 video" --> API
  API --> PG
  API --> BLOBS
  VIEW --> API
  LIB --> API
  TEAM --> VIEW
  CURSOR -- stdio --> STDIO
  STDIO -- HTTP API --> API
  CURSOR -- HTTP + Bearer MCP_TOKEN --> MCPHTTP
  MCPHTTP --> API
```

**Where things run locally:** Postgres and the sandbox worker run in Docker Compose (`docker-compose.yml` includes `apps/worker/compose.yaml`). The web app, the MCP stdio server and the demo shop run on the host with Node. The extension is loaded unpacked in Chrome.

## The single-clock event schema

Both capture sources produce the same contract (`packages/schema`, specified in [EVENT_SCHEMA.md](EVENT_SCHEMA.md)):

- **One recording** = one `Recording` row + an append-only stream of `PangashEvent`s + assets (video segments, screenshots, network bodies over 16 KiB).
- **One clock.** Every timestamp is `t` = integer milliseconds since the recording started. T0 (`startedAtEpochMs`) is the capture host's `Date.now()` when capture begins. Video, console, network, actions, screenshots and comments all use `t`, so the viewer can map playback to events: `t = segment.startOffsetMs + video.currentTime * 1000`.
- **Event types:** `console`, `network` (one merged event per request, with timing and body refs), `action`, `navigation`, `error`, `resource`, `marker` (e.g. "Flag moment") and `custom`.
- **Ordering.** The capture client assigns `seq`, which is gap-free and strictly increasing. Consumers sort by `(t, seq)`, and ingest ignores duplicate `seq` values, so retries are safe.
- **Network timing conversion.** CDP network timestamps are monotonic. Each request records `(reqMono, reqWall)` at `requestWillBeSent` to convert later timestamps to wall-clock time.
- **Redaction at the edge.** Capture clients remove secrets such as `Authorization`, `Cookie` and `Set-Cookie` before upload, and the server redacts again.
- **Forward compatible.** Consumers ignore unknown event types and fields.

Because the viewer and the MCP server only read this contract, neither needs to know whether a recording came from the sandbox or the extension.

## Capture planes

### Docker sandbox worker (`apps/worker`)

- The page at `/sandbox` starts a session. The browser in the page drives headless Chromium inside the `pangash-worker` container through a WebSocket (container port 8080, published on `127.0.0.1:8787`).
- Video comes from `Page.startScreencast` frames fed to ffmpeg at a constant 15 fps, producing MP4. CDP supplies console, network, errors and resources, and an injected action recorder supplies clicks, inputs and scrolls.
- **Egress proxy:** with `SANDBOX_EGRESS=public-only`, private and link-local addresses are denied. `SANDBOX_ALLOWLIST` (default `host.docker.internal:4010`) adds exceptions.
- **Isolation:** `cap_drop: ALL`, `no-new-privileges`, read-only root filesystem, non-root user, tmpfs for scratch, memory/CPU/PID limits, and no host mounts or Docker socket. Chromium runs with `--no-sandbox` because the container is the security boundary.
- The worker uploads to the web app at `WEB_URL_INTERNAL` (`http://host.docker.internal:3847`).

### MV3 Chrome extension (`apps/extension`)

- A WXT-built Manifest V3 extension with a background service worker, an offscreen document, a popup and options. Permissions include `debugger`, `tabCapture` and `offscreen`.
- `chrome.debugger` attaches CDP to the active tab, and the shared `@pangash/capture-core` normalizer turns CDP events into schema events. This is the same normalizer the worker uses.
- Video is recorded in the offscreen document: `tabCapture` stream ID, then `getUserMedia`, then `MediaRecorder` (WebM VP9/VP8). `segment.startOffsetMs` aligns the media with T0.
- Uploads go to the configured server URL (`http://localhost:3847`) with the `INGEST_KEY` bearer. Stopping opens `/r/<id>#edit=<editToken>`.

## Storage

- **Postgres 16** (`postgres:16-alpine`, host port 55432) holds recordings, events, assets and comments through `packages/db` (Drizzle migrations in `packages/db/migrations`).
- **Blobs** go through the `BlobStore` interface in `packages/storage`. The default `BLOB_DRIVER=fs` writes to `data/blobs`. `BLOB_DRIVER=s3` selects the S3 adapter (MinIO locally via `docker compose --profile s3`, or any S3-compatible store). Blob URLs are signed with `BLOB_SIGNING_SECRET`, and the blob route supports HTTP Range requests so video can seek.

## Web app and replay viewer (`apps/web`)

- Next.js 16 on port 3847: home, `/sandbox`, `/library` (team passphrase `TEAM_PASSPHRASE`), replay `/r/<id>`, and REST API v1 under `/api/v1/*` (recordings, events, assets, finalize, comments, sandbox sessions, blob, health).
- The replay shows the video next to the **Info**, **Console**, **Network** (filters, waterfall, timing breakdown, headers, Copy as cURL), **Actions** (plain-language steps) and **Comments** tabs. Clicking an event seeks the video. Other controls: **Copy link**, **Copy MCP prompt**, Follow and Widen/Split view.
- Comments store `t`, the position on the shared clock, so they appear at the right moment.
- `PANGASH_FIXTURE_MODE=1` (`npm run dev:fixture`) serves the golden fixture recording without Docker.

## MCP server (`packages/mcp`)

- **stdio:** `node packages/mcp/dist/bin.js` (after `npm run mcp:build`), configured with `PANGASH_URL` and `PANGASH_TOKEN`.
- **HTTP:** `/api/mcp` on the web app, a stateless Streamable HTTP endpoint that requires `Authorization: Bearer <MCP_TOKEN>`.
- **Read-only tools:** `get_recording` (snapshot plus timeline digest), `get_console_logs`, `get_network_requests`, `get_network_request_body`, `get_user_events`, `get_events`, `get_metadata`, `get_screenshots`, `list_recordings` (requires the token). `get_frames` is registered but returns "not available yet".
- Each recording argument accepts either an id or an `/r/<id>` link. The MCP server has no tools for browser control or the host filesystem.

## Access model

There are no user accounts. Anyone with a `/r/<id>` link can view the replay and comment. Uploads require `INGEST_KEY`, editing or deleting a recording requires the edit token, the unlocked library or the ingest key, and the library and MCP endpoints require their own secrets.
