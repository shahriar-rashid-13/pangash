# TRACK 02 — `@pangash/capture-core` + sandbox worker (local Docker container) + web sandbox page
Branch: `track/02-sandbox-worker` (worktree `..\pangash-wt-02`). Start when G0 lands (or now, coding against EVENT_SCHEMA.md types). **Your first deliverable (M1, Fri 4 Dec) is `packages/capture-core` v0 — Track 03 (extension) depends on it.** Then the worker + sandbox page (G2, Mon 7 Dec). Read `_shared.md` first (local-first, free-only, Windows).

## Mission (Phase 1 priority)
Capture **everything DevTools shows** — console, network (requests, responses, timings, bodies), user actions + navigation, errors, device info, resource samples — **plus screen video, on one clock**, from a headless Chromium running in a **local Docker container** that the user drives from the browser; write it all to the shared schema through the ingest API. Also provide the shared capture library the extension reuses.

## Part 1 — `packages/capture-core` (`@pangash/capture-core`) — M1 (Fri 4 Dec)
Transport-agnostic; runs in Node (worker) and in an MV3 service worker (no Node-only APIs in the core: `fetch`, `crypto.subtle`, `TextEncoder`).
- Clock rules **exactly as EVENT_SCHEMA.md §2** (per-request `(reqMono, reqWall)` pairs for network times; `createClockAnchor` from `@pangash/schema`).
- `createCdpNormalizer({ clock, transport, sink, options }): CdpNormalizer` consuming `Network.requestWillBeSent / requestWillBeSentExtraInfo / responseReceived / responseReceivedExtraInfo / loadingFinished / loadingFailed / webSocketCreated`, `Runtime.consoleAPICalled / exceptionThrown`, `Log.entryAdded`, `Page.frameNavigated / navigatedWithinDocument`, `Inspector.targetCrashed` → `EventDraft`s per EVENT_SCHEMA.md §4: merged network events (timings from `response.timing`, bodies via `Network.getResponseBody` / `getRequestPostData` for textual XHR/fetch/document only, size caps, truncation, GraphQL detection incl. error-in-200), console events (arg previews, stacks), errors, navigations. `close()` emits `pending` for open requests and flushes.
- `redaction` using `@pangash/schema` constants (headers, query params, JSON-body keys); unit-tested.
- **Action recorder (page script)** `src/page/action-recorder.ts`: click/dblclick/contextmenu/input/change/select/keypress(non-text)/scroll/submit/resize/unhandledrejection with `ActionTarget` (selector strategy §4), input masking per `ActionValue`, debounce/throttle. Two esbuild bundles: IIFE for CDP injection (`Page.addScriptToEvaluateOnNewDocument` + `Runtime.addBinding('__pangashEmit')`) and ESM for the extension content script. Robust on SPAs, shadow DOM (best effort), iframes (top + same-origin).
- `createEventSink({ ingest, clock, onError })`: assigns `seq`, batches (≤ `LIMITS.maxEventsPerBatch` / `maxBatchBytes` / 1 s), idempotent retries with backoff (≤ 60 s), uploads oversized bodies as `network-body` assets, enforces `maxEventsPerRecording`.
- `IngestClient({ baseUrl, ingestKey, fetch })`: `createRecording`, `postEvents`, `initAsset`, `uploadToSignedUrl(blob|stream)` (**resolve relative signed URLs against `baseUrl`**; works for absolute S3 URLs too), `completeAsset`, `finalize`; typed with `@pangash/schema`.
- Tests (vitest) with hand-made CDP fixtures: normalized output, clock math, redaction, GraphQL, body truncation, pending requests, seq/batching/retry.
- M1: merge with a README (public API; Node + MV3 usage) and `docs/handoffs/02-to-03.md` ("capture-core v0 ready @ sha").

## Part 2 — `apps/worker` (local Docker container)
- Node 22 + TypeScript, `fastify` + `@fastify/websocket` (or `http` + `ws`), `chrome-remote-interface`. One image: `node:22-bookworm-slim` + `chromium` + `ffmpeg` + fonts (`fonts-liberation fonts-noto-color-emoji fonts-noto-cjk`), **non-root** user, LF-only entrypoint (add a `.gitattributes` line for `apps/worker/**/*.sh eol=lf` via handoff to 01 if missing). `apps/worker/compose.yaml` (included by the root compose) defines service `worker`:
  - `ports: ["127.0.0.1:8787:8080"]`; `extra_hosts: ["host.docker.internal:host-gateway"]` (harmless on Docker Desktop, needed on Linux); env from `.env` (`WORKER_SECRET`, `INGEST_KEY`, `WEB_URL_INTERNAL`, `PUBLIC_WEB_URL`, `SANDBOX_EGRESS`, `SANDBOX_ALLOWLIST`);
  - **hardening:** `user`, `cap_drop: [ALL]`, `security_opt: ["no-new-privileges:true"]`, `read_only: true` + `tmpfs` for `/tmp` and `/home/worker` (size-limited, e.g. 512m), `mem_limit: 2g`, `memswap_limit: 2g`, `cpus: 2`, `pids_limit: 512`, `shm_size: 1g` (Chromium needs it), **no volumes / no host mounts / never the Docker socket**, `restart: unless-stopped`, healthcheck on `/healthz`. If Chromium cannot start without extra privileges on Docker Desktop, document exactly which flag is needed (`--no-sandbox` is acceptable **because** the container is the boundary — say so honestly in `docs/ISOLATION.md` input for Track 06) instead of widening container privileges (never `privileged: true`, never `SYS_ADMIN`).
- **REST + WS per EVENT_SCHEMA.md "sandbox worker":** `POST /v1/sessions` (Bearer `WORKER_SECRET`) creates the recording through the web ingest API (`WEB_URL_INTERNAL`, `INGEST_KEY`) and returns `{sessionId, recordingId, shareUrl (built from PUBLIC_WEB_URL), editToken, wsUrl}` with an HMAC token (5 min); `GET /v1/sessions/:id`; `POST /v1/sessions/:id/stop`; `GET /healthz`; `WS /ws/:sessionId?token=` speaking `SandboxClientMsg`/`SandboxServerMsg` (binary frame = `[0x01][u32be t][JPEG]`). `wsUrl` uses `NEXT_PUBLIC_WORKER_WS_URL` (`ws://localhost:8787`). **Only WebSocket + plain HTTP — no SSE** (tunnel-compatible for Track 08).
- **Browser lifecycle:** one session at a time (409 otherwise). Launch Chromium per session: `--headless=new --disable-dev-shm-usage --disable-gpu --hide-scrollbars --remote-debugging-port=<internal> --user-data-dir=/tmp/pangash-<id> --window-size=WxH --proxy-server=http://127.0.0.1:<egressProxyPort>` (see egress guard), fresh profile, popups blocked, downloads denied (`Browser.setDownloadBehavior`), permissions denied, `file://`/`chrome://` rejected. Tear down and wipe the profile at stop/timeout.
- **Streaming:** `Page.startScreencast` (jpeg, quality ~60, ~15 fps via `everyNthFrame`, max 1280×720), ack every frame, forward to WS clients; drop frames when `bufferedAmount` is high. Input: map `SandboxClientMsg` to `Input.dispatchMouseEvent / dispatchKeyEvent / insertText`, `Page.navigate`, `Page.navigateToHistoryEntry`, `Emulation.setDeviceMetricsOverride`. Coordinates are viewport CSS px.
- **Recording:** T0 = `Date.now()` when the first screencast frame is accepted. Pipe frames to `ffmpeg` (`-f image2pipe -framerate 15 -i - -c:v libx264 -preset ultrafast -pix_fmt yuv420p -movflags +faststart`) at **constant 15 fps** (a timer re-feeds the last frame when none arrived, so media time = wall time, EVENT_SCHEMA.md §2). On stop: close ffmpeg, upload the MP4 via the signed PUT (init → PUT → complete with `startOffsetMs`), poster JPEG, final viewport screenshot asset, `finalize`. Spool the MP4 to the container's tmpfs (mind its size limit; cap video per `LIMITS.maxVideoBytes`).
- **Capture (the Phase-1 goal):** attach the `capture-core` normalizer to the page target (Network/Runtime/Log/Page enabled, `Target.setAutoAttach` flatten for OOPIFs best-effort), inject the action recorder, emit the first `navigation` at t≈0, `marker` on `{type:'marker'}`, device info (`Emulation`/`navigator` values from inside the page + container facts), `resource` samples every 2 s.
- **Limits & monitoring:** wall-time cap (`maxDurationSec` ≤ `LIMITS.maxSandboxDurationSec`), memory/CPU watchdog from cgroup v2 (`/sys/fs/cgroup/memory.current|memory.max|cpu.stat|pids.current`; fall back to v1 paths or `process.memoryUsage` if absent — Docker Desktop/WSL2 normally gives v2), `resource` events + `stats` WS message; kill + `error{source:"sandbox-limit"}` + graceful finalize when memory ≥ 90 % of limit sustained 5 s or the time cap hits. Idle timeout 120 s without client input/WS.
- **Egress guard (local flavour of SSRF protection) — important because the container can reach your PC and LAN:** run a tiny **forward proxy inside the worker** (`127.0.0.1:<port>`, HTTP + CONNECT) and force Chromium through it. The proxy resolves the hostname itself and **connects to the checked IP** (defeats DNS rebinding/TOCTOU), then enforces `SANDBOX_EGRESS`: `public-only` (default) rejects loopback, RFC1918 (incl. the Docker bridge and the host/WSL gateway behind `host.docker.internal`), link-local (`169.254.0.0/16`), CGNAT, IPv6 ULA/link-local, `*.internal`, **except** the exact host:port pairs listed in `SANDBOX_ALLOWLIST` (default `host.docker.internal:4010` — the local demo shop — so demos work; these exceptions apply in every mode); `allowlist` mode permits **only** the `SANDBOX_ALLOWLIST` pairs (no internet). Decimal/octal/hex IP spellings are normalized first; non-http(s) schemes rejected. Also enable `Fetch.enable` as a second layer for scheme/host checks. The worker's own calls to the web app (`WEB_URL_INTERNAL`) do **not** go through the proxy. Unit-test the matcher with IPv4/IPv6/decimal/octal/DNS-rebind cases and write an integration test that the sandboxed browser cannot reach `http://host.docker.internal:55432`, `http://169.254.169.254`, `http://localhost:8080` (the worker itself).
- **Agent control (extra — AFTER G2/G4, ≈ Dec 11+):** `POST /v1/sessions/:id/actions` (Bearer `WORKER_SECRET`) implementing `AgentAction` → `AgentActionResult`; actions recorded as `actor:"agent"` events; `snapshot` returns compact text (≤ 8 KB); **no arbitrary JS eval**. Also `POST /v1/frames` (ffmpeg frame extraction from a signed video URL; ≤ 12 frames, 20 s timeout; the URL may be relative to `WEB_URL_INTERNAL`). Behind `AGENT_CONTROL_ENABLED`.
- Logging: structured JSON, no secrets, no page content. `apps/worker/README.md`: `docker compose build worker; docker compose up -d worker`, logs (`docker compose logs -f worker`), how to run the worker on the host for debugging (`npm run dev:worker`), Windows notes (WSL2 memory, firewall).

## Part 3 — Web sandbox page (inside `apps/web`, your directories only)
- `apps/web/src/app/(capture)/sandbox/page.tsx` + `components/sandbox/*`: URL input (+ presets: the demo shop `http://host.docker.internal:4010`, example.com), "Start sandbox" → `POST /api/v1/sandbox/sessions` → connect WS → render JPEG frames on a `<canvas>` (scale, keep aspect), capture mouse/keyboard/wheel/paste and send `SandboxClientMsg` (map canvas → viewport coords; IME via `text`), address bar (back/forward/reload/navigate), "Flag moment", live **resource panel** (CPU/RAM/time left from `stats`), states ("Starting browser…", "Worker not running — run `docker compose up -d worker`" with a copy button when `/healthz` is unreachable), Stop → on `status: ready` redirect to `/r/{recordingId}#edit={editToken}`. ESC does not exit.
- `apps/web/src/app/api/v1/sandbox/sessions/route.ts` (+ `[id]/stop`): server-side calls to the worker with `WORKER_SECRET` (never exposed); rate limit; validates `targetUrl` scheme only (the worker does the real egress check). Read `WORKER_URL` (default `http://localhost:8787`).

## Files you own
`apps/worker/**`, `packages/capture-core/**`, `apps/web/src/app/(capture)/**`, `apps/web/src/components/sandbox/**`, `apps/web/src/app/api/v1/sandbox/**`, `docs/env/02-sandbox-worker.md`, `docs/handoffs/02-*.md`.

## Do NOT touch
`packages/schema|db|storage`, other `apps/web/src/app/api/v1/*` routes, viewer code, `apps/extension/**`, `packages/mcp|ai`, CI/infra/docs owned by Track 06, root compose (only your included `apps/worker/compose.yaml`).

## Done criteria
- **M1 (Fri 4 Dec):** `capture-core` v0 merged with tests + README; handoff for Track 03.
- **G2 (Mon 7 Dec) — Phase 1 core, sandbox source:** `docker compose up -d` (Postgres + worker), `npm run dev`, open `http://localhost:3847/sandbox`, load a real site and the demo shop, click/type/scroll, "Flag moment", Stop → `/r/:id` recording contains: playable MP4 + console + network (with JSON bodies and timings) + actions + navigation + errors + device info + resource samples + final screenshot, **all aligned on `t` within ±200 ms** (verify with a page that logs `Date.now()` on click; record the measured offsets in `docs/handoffs/02-status.md`). Streaming ≥ 10 fps at 1280×720 on this PC; if lower, tune and report numbers.
- Limits proven: a memory-bomb page is killed with a `sandbox-limit` error and the recording still finalizes; a 301 s session auto-stops; egress tests pass (list above).
- Extras (Dec 11+): agent actions + `/frames` with tests, documented.

## Order / dependencies
Start immediately (types from EVENT_SCHEMA.md; `scripts/mock-ingest-server.mjs` from Track 01 or a local one). Needs from 01: ingest API + blob route (G1) for end-to-end. Gives to 03: `capture-core` (M1). Gives to 05: `/actions` + `/frames` (Dec 11+). Gives to 08 (last): the worker must run unchanged with `WEB_URL_INTERNAL` pointing at a public https URL, and must tolerate being reached through a tunnel (WebSocket only).

---

# SHARED CONTEXT — read first (identical in every Pangash agent brief)

## Project
**Pangash** = a Jam.dev-style bug recorder for SJ Innovation developers, built for the company hackathon (Category 8: Sandboxed Computer-Use & Coding Agents). **Deadline: submit by Thu 17 Dec 2026** (hard deadline Fri 18 Dec 1:00 PM BDT; Fri morning is buffer). Today is ~2 Dec 2026 (Asia/Dhaka, UTC+6). Owner: Gopaal (shahriar.rashid@sjinnovation.com).

**Priority #1 (Phase 1): capture and record everything Chrome DevTools shows during a session — console, network (requests, responses, timings, bodies), user actions + navigation, errors, device info — plus screen video, all on ONE clock; then a basic replay viewer and a local share link.** Everything else (comments, MCP, extras, deploy) comes after; **AI features (Ollama, summaries, AI repro steps) are the LAST optional item and are NOT part of the core plan.** Do not build, stub-call or depend on AI unless your brief's final "AI stretch" section says so.

What the finished product does:
- **Two capture sources, one schema:** (a) a Chrome MV3 **extension** (unpacked) that records the user's own tab via `chrome.debugger` (CDP) + `tabCapture` video; (b) a **sandbox worker in a local Docker container** (headless Chromium, CDP) that the user drives from the web app through a live JPEG stream + forwarded input, recorded to MP4 via ffmpeg.
- **Viewer** (Next.js): video player + synced Console / Network / Actions / Info / Comments panels, like Jam. Unguessable share links `/r/{id}`, **no user accounts**, timestamped comments (display name only).
- **Local MCP** (stdio + `http://localhost:3847/api/mcp`) so Cursor can read any recording by link, and (extra) drive the sandbox browser.
- Extras after core: MCP browser-control, screenshot annotation, Slack/GitHub push, "Copy as Markdown". Last: optional deploy for the required live URL (Track 08), then optional AI.

## Environment: LOCAL-FIRST, 100% FREE, WINDOWS
- Everything runs on Gopaal's **Windows PC** (`C:\Users\Alif\Documents\pangash`, Cursor desktop, PowerShell). **No paid tools and no card-required services — ever.** Do not add Fly.io, Cloudflare R2, Render, AWS, or any SaaS needing a card. Free local tooling only; the only external things allowed are the optional-phase services in Track 08 (all verified no-card).
- Stack: **Docker Desktop (WSL2)** for Postgres 16 (`localhost:55432`) and the sandbox worker (`localhost:8787`); the **web app runs on the host** (`npm run dev`, `http://localhost:3847`, bound to `0.0.0.0` so containers reach it at `host.docker.internal:3847`); blobs on the **local filesystem** (`./data/blobs`) behind the `BlobStore` interface; DB behind `@pangash/db`; worker behind its REST/WS contract. Never import a concrete driver from feature code — only the interfaces, so Track 08 can swap adapters without touching features.
- Setup/doctor: `npm run setup` (creates `.env` with generated secrets, `data/`, installs, migrates) and `npm run doctor` (checks Node, Docker, ports, Postgres, worker, host.docker.internal, firewall) — Track 01 owns them; see `LOCAL_SETUP.md`.
- **Windows rules for all code you write:** commands in docs/READMEs are **PowerShell** (use `curl.exe`, not `curl`; `Invoke-RestMethod` where handy); scripts are **Node `.mjs`** or npm scripts (no bash-only syntax, no `rm -rf`, `export`, `$VAR`, `/dev/null`, symlinks; use `cross-env` for env in npm scripts); build paths with `node:path` / `pathToFileURL`; never assume `/` roots or case-sensitive paths; **LF line endings** (`.gitattributes` has `* text=auto eol=lf`; `.editorconfig` `end_of_line=lf`) — Dockerfiles, `entrypoint.sh`, YAML must be LF or containers break with `exec format error`; avoid long paths (>200 chars); no native Node modules that need Visual Studio build tools (prefer pure JS/WASM or prebuilt binaries — **no `better-sqlite3`**); anything that opens a port must say which one (see ports below) and must not clash.
- **Ports:** web 3847 · worker 8787 (container 8080, published on 127.0.0.1 only) · Postgres 55432 (container 5432) · demo shop 4010 · MinIO test profile 9000/9001 · Cloudflare tunnel (Track 08) none.
- **Parallel local agents:** several Cursor agents run on one PC. Each works in **its own git worktree**: `git worktree add ..\pangash-wt-NN -b track/NN-name main` (from the main checkout), runs `npm install` there (one at a time), and uses the **shared** Postgres + worker containers (each worktree's web dev server uses its own port: `npm run dev -- -p 38NN`, e.g. track 04 → 3804, with `PUBLIC_WEB_URL` set to match; **exception:** anything involving the sandbox worker container must use the web app on port 3847, because the worker reaches it at `host.docker.internal:3847` — coordinate via the status notes so only one agent holds 3847 at a time). Never stop or recreate containers other agents use (`docker compose up -d` is idempotent and fine; `down -v` is forbidden — it wipes everyone's data).

## Contract (non-negotiable)
`EVENT_SCHEMA.md` (appended to the end of this brief, or at `docs/EVENT_SCHEMA.md` once on `main`) is the single contract between 8 parallel tracks: TypeScript types, shared clock rules, HTTP API, sandbox WS protocol, capture adapter interfaces, limits, env var names. Build to it exactly. **Only Track 01 changes `packages/schema`.** Need a change? Append a dated entry to `docs/SCHEMA_CHANGE_REQUESTS.md` (who/what/why/proposed diff), work around it locally with a `TODO(schema-request)` marker, mention it in your report. Until `@pangash/schema` lands on `main` (G0), code against the types in `EVENT_SCHEMA.md`; do not wait idle, do not invent alternative shapes.

## Repo & git rules
- Repo: `https://github.com/shahriar-rashid-13/pangash` (private); local `C:\Users\Alif\Documents\pangash`. npm workspaces monorepo, TypeScript strict, Node 22+ (24 OK). Ownership map: "Files you own" in your brief; full map in `docs/BUILD_PLAN.md` §3.
- Branch `track/NN-name` (given in your brief) cut from `main`; small PRs to `main` at least daily; rebase on `main` before each PR. **Never force-push `main`; never rewrite shared history; never run destructive git/Docker/file commands (`reset --hard`, `clean -fdx`, `docker system prune`, `docker compose down -v`, deleting folders you did not create) without the owner's explicit OK.** Do not push anything unless your brief says so; committing locally on your branch is always fine.
- **Edit only files you own.** Need something from another track? Write `docs/handoffs/NN-to-MM.md` (what, exact interface, by when) and continue with a stub. Shared root files (`package.json`, `tsconfig.base.json`, `.env.example`, `docker-compose.yml`) belong to Track 01: request additions via a handoff note (you may add scripts in your own package's `package.json`).
- Env vars: use names from EVENT_SCHEMA.md §9; document any new var in `docs/env/NN-name.md`. **Never commit secrets**; `.env*` gitignored except `.env.example`.
- Licensing: **Crikket (github.com/redpangilinan/crikket) and Jam are design inspiration only — do not copy or paraphrase their code** (Crikket is AGPL-3.0). Original implementations; permissively-licensed npm libraries are fine.
- Quality bar: `npm run typecheck`, `npm run lint` and your package's tests pass before each PR. Unit tests for anything with logic (normalizers, redaction, clock math, API handlers). No flaky tests; no heavy dependencies without need.
- Security defaults: bind dev services to localhost where possible; ingest needs `INGEST_KEY`; never log secrets or page content; treat everything captured from pages as untrusted (escape on render).

## Working style
- Boring, well-known libraries. Vertical slice first, then polish. Small functions, clear names, no dead code, comments only for non-obvious "why".
- Make assumptions explicitly and move on; ask Gopaal only if truly blocked (put the question in your final report, don't stall).
- Finish with a **final report** (≤ 40 lines): what shipped (branch/PR), how to run/test it (PowerShell commands), what is stubbed or cut, schema change requests filed, handoffs needed, risks. Keep `docs/handoffs/NN-status.md` updated at the end of each session (one paragraph + checklist of done criteria).

---

# APPENDIX A — EVENT_SCHEMA.md (the contract)

# Pangash Recording & Event Schema — v1.0.0

**Status:** the contract between all parallel tracks. Owner: Track 01 (foundation). Everyone else treats it as read-only.
**Deliverables in this folder:** `contract/schema/index.ts` (the types below, type-checked with `tsc --strict`), `contract/make-fixtures.mjs` (golden fixture generator), `contract/fixtures/*` (generated golden recording + events + sample video).
Track 01 copies `contract/schema/index.ts` verbatim to `packages/schema/src/index.ts` as its **first commit** (milestone **G0**), adds zod validators that are type-equivalent, and commits the fixtures to `packages/schema/fixtures/`.

## 1. Principles

1. **One recording = one `Recording` row + an append-only stream of `PangashEvent`s + a set of assets** (video segments, screenshots, large bodies). Both capture sources (Docker sandbox worker, Chrome extension) produce exactly this; the viewer and MCP (and, in the last optional phase, AI) only consume this.
2. **One clock.** Every timestamp is `t` = integer ms since the recording started, measured on the **capture host's** clock. Video, console, network, actions, screenshots, comments all use it, so the viewer can sync everything to `video.currentTime`.
3. **Merged, self-contained events.** A network request is *one* event (not request/response rows). An event never needs another event to be understood.
4. **Redact at the edge.** Secrets are removed by the capture client before anything leaves the machine (§5). The server redacts again defensively (same rules, `@pangash/schema` exports them).
5. **Forward compatible.** Consumers MUST ignore unknown event `type`s and unknown fields. Producers MUST set `schemaVersion`.
6. **Local-first, swappable infrastructure.** Everything runs on one Windows PC (Docker Desktop + Node) with **zero paid services**: Postgres in a container, blobs on the local filesystem, the sandbox worker in a container. Database, blob store and worker are used **only through interfaces** (`@pangash/db` driver, `BlobStore`, worker REST/WS) so an optional final phase can deploy on card-free free tiers without changing feature code. Events are compact JSON; anything big (video, screenshots, bodies > 16 KiB) is a blob.

### Versioning
`SCHEMA_VERSION` is semver. **Additive** changes (new optional field, new event type) = minor bump, no coordination needed beyond a heads-up. **Breaking** changes = major bump and a migration note. Change requests go in `docs/SCHEMA_CHANGE_REQUESTS.md` (append a dated entry: who, what, why, proposed type diff). Track 01 reviews daily and lands them on `main`; until then, build against a local workaround and tag it `TODO(schema-request)`.

## 2. The shared clock — rules for capture clients

* **T0** (`startedAtEpochMs`): `Date.now()` taken when capture really begins — the instant the screencast/MediaRecorder is started (video) or the capture button is pressed (screenshot). Sent in `CreateRecordingRequest`. All `t` are `epochMs - T0`, rounded, clamped ≥ 0. Use `ClockAnchor.toT()` from `@pangash/capture-core`; never hand-roll.
* **Console / Runtime events** (`Runtime.consoleAPICalled`, `exceptionThrown`, `Log.entryAdded`): CDP `timestamp` is already epoch ms (Runtime.Timestamp) → `t = timestamp - T0`.
* **Network events:** CDP uses *monotonic* seconds. For each request, on `requestWillBeSent` record the pair `(reqMono = params.timestamp, reqWall = params.wallTime)` (both seconds). For any later event of that request: `wallEpochMs = (reqWall + (params.timestamp - reqMono)) * 1000`. Event `t` = start time (`reqWall*1000 - T0`); `timing.durationMs` = `(finishMono - reqMono) * 1000`. Sub-timings come from `Network.responseReceived.response.timing` (ResourceTiming, ms relative to request start).
* **Page-injected action recorder** (clicks/inputs/scroll): `Date.now()` in the page. Page and capture host are the same machine/VM (extension) or the same container (sandbox), so there is no skew.
* **Screencast frames (sandbox):** `Page.screencastFrame.metadata.timestamp` is epoch **seconds** → `t`.
* **Video:**
  * Extension: `MediaRecorder` in the offscreen doc. Set `segment.startOffsetMs = Date.now() - T0` captured inside `recorder.onstart`. (Therefore T0 ≤ start of media; typical offset 50–400 ms.)
  * Sandbox: the worker feeds frames to ffmpeg at constant 15 fps; `startOffsetMs` = `t` of the first frame fed. Gaps (page idle ≥ 1 frame) are filled by re-feeding the last frame so media time == wall time.
  * **Playback mapping** (viewer): `t = segment.startOffsetMs + video.currentTime*1000`; seeking to event `t` → `currentTime = max(0, (t - startOffsetMs)/1000)`.
* **Ordering:** `seq` is assigned by the capture client's `EventSink` at emit time, 0-based, gap-free, strictly increasing. Consumers sort by `(t, seq)`. Duplicate `seq` for the same recording is dropped silently by the server (idempotent retries).
* **Never** use the server's clock for `t`. Server time is only `createdAt`.

## 3. Types (authoritative)

```ts
/**
 * @pangash/schema — recording & event schema, v1.0.0
 * Single source of truth shared by: web (API + viewer), sandbox worker, Chrome extension, MCP, AI.
 * Only the foundation track edits this file. Everyone else files a request in docs/SCHEMA_CHANGE_REQUESTS.md.
 */

export const SCHEMA_VERSION = "1.0.0" as const;
export type SchemaVersion = typeof SCHEMA_VERSION;

/* ───────────────────────── primitives ───────────────────────── */

/** Integer milliseconds. When used as `t`: ms since recording start (t = 0 == startedAtEpochMs). */
export type Ms = number;
/** Integer milliseconds since Unix epoch, from the CAPTURE host's clock. */
export type EpochMs = number;
/** ISO-8601 UTC string, e.g. "2026-12-02T06:00:00.000Z". */
export type IsoDateTime = string;
/** 24-char URL-safe random id (nanoid(24), ~143 bits). Doubles as the unguessable share token: /r/{id}. */
export type RecordingId = string;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Reference to a blob in the BlobStore (local filesystem by default; any S3-compatible store in deploy mode).
 * `url` is added by the read API: a short-lived signed GET. **It MAY be relative** (e.g. "/api/v1/blob/rec/…?exp=…&sig=…"):
 * every consumer resolves it against ITS OWN base URL for the web app (browser: same origin; worker container: WEB_URL;
 * extension/MCP: the configured server URL). Never store absolute URLs in the database.
 */
export interface AssetRef {
  key: string;
  url?: string;
}

/** Lower-cased header names. Multi-value headers joined with ", ". Sensitive values already redacted ("[redacted]"). */
export type HeaderMap = Record<string, string>;

export interface StackFrame {
  functionName?: string;
  url: string;
  line: number;
  column: number;
}

/* ───────────────────────── recording ───────────────────────── */

export type RecordingKind = "video" | "screenshot";
export type CaptureSource = "extension" | "sandbox";
export type RecordingStatus = "recording" | "processing" | "ready" | "failed";

export interface PageInfo {
  /** URL at the moment capture started. Navigations are separate events. */
  url: string;
  title?: string;
  referrer?: string;
}

export interface DeviceInfo {
  userAgent: string;
  browser: { name: string; version: string };
  os: { name: string; version?: string };
  viewport: { width: number; height: number; dpr: number };
  screen?: { width: number; height: number };
  language: string;
  timezone: string;
  colorScheme?: "light" | "dark";
  touch?: boolean;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  network?: { effectiveType?: string; downlinkMbps?: number; rttMs?: number; saveData?: boolean };
  /** Filled by the server at ingest when a geo header is available (deploy mode, e.g. x-vercel-ip-country). Capture clients leave it empty. */
  geo?: { country?: string };
}

export interface SandboxInfo {
  targetUrl: string;
  image?: string;
  region?: string;
  machineId?: string;
  limits: { memoryMb: number; cpus: number; maxDurationSec: number };
  /** "public-only" = RFC1918/link-local/metadata addresses blocked (default). */
  egressPolicy: "public-only" | "allowlist";
  /** True when any MCP/agent control tool drove this session. */
  agentControlled: boolean;
}

export interface ExtensionInfo {
  version: string;
  captureMode: "tab-video" | "tab-screenshot" | "fullpage-screenshot";
}

/** One continuous playable media file. Normally exactly one per recording (more only if pause/resume is added). */
export interface VideoSegment {
  id: string;
  index: number;
  mimeType: "video/mp4" | "video/webm";
  asset: AssetRef;
  poster?: AssetRef;
  /**
   * Position of media time 0 on the shared clock.
   * Playback mapping:  t = startOffsetMs + video.currentTime * 1000
   * Seek mapping:      video.currentTime = (t - startOffsetMs) / 1000
   */
  startOffsetMs: Ms;
  durationMs: Ms;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
}

export interface VideoInfo {
  segments: VideoSegment[];
}

export interface EventCounts {
  console: number;
  consoleErrors: number;
  errors: number;
  network: number;
  networkFailed: number; // status >= 400, failed, or graphql.hasErrors
  actions: number;
  navigations: number;
}

export interface ReproStep {
  t: Ms;
  text: string;
  /** seq of the ActionEvent / NavigationEvent this step was derived from, if any. */
  eventSeq?: number;
}

/** RESERVED for the optional AI stretch phase (last item). Core phases never read or write it; keep the field optional everywhere. */
export interface AiSummary {
  status: "pending" | "ready" | "failed";
  model?: string;
  generatedAt?: IsoDateTime;
  title?: string;
  summary?: string;
  severity?: "low" | "medium" | "high" | "critical";
  reproSteps?: ReproStep[];
  suspectedCause?: string;
  /** seqs of events the summary cites as evidence. */
  evidenceSeqs?: number[];
}

export interface Recording {
  schemaVersion: SchemaVersion;
  id: RecordingId;
  kind: RecordingKind;
  source: CaptureSource;
  status: RecordingStatus;
  failureReason?: string;
  title: string;
  description?: string;
  createdAt: IsoDateTime;
  /** T0 of the shared clock (capture host's Date.now() when capture began). */
  startedAtEpochMs: EpochMs;
  endedAtEpochMs?: EpochMs;
  durationMs: Ms;
  page: PageInfo;
  device: DeviceInfo;
  sandbox?: SandboxInfo;
  extension?: ExtensionInfo;
  video?: VideoInfo;
  screenshots: ScreenshotAsset[];
  counts: EventCounts;
  /** Free-form key/values (feature flags, user id…), like jam.metadata(). Max 32 KiB serialized. */
  metadata: Record<string, JsonValue>;
  /** Optional, AI stretch phase only. */
  ai?: AiSummary;
  commentCount: number;
}

/* ───────────────────────── events (timeline) ───────────────────────── */

/**
 * Every event: `seq` = capture-assigned, 0-based, strictly increasing per recording, UNIQUE (ingest is idempotent on it).
 * `t` = ms since recording start (see clock rules in EVENT_SCHEMA.md §2). Events may arrive out of `t` order; consumers sort by (t, seq).
 */
export interface EventBase {
  seq: number;
  t: Ms;
}

export interface ConsoleArg {
  kind: "string" | "number" | "boolean" | "null" | "undefined" | "object" | "array" | "error" | "function" | "symbol" | "bigint" | "dom" | "other";
  /** Human-readable preview, what DevTools would print. Max 1,000 chars. */
  preview: string;
  json?: JsonValue;
  truncated?: boolean;
}

export type ConsoleLevel = "log" | "info" | "warn" | "error" | "debug" | "trace";

export interface ConsoleEvent extends EventBase {
  type: "console";
  level: ConsoleLevel;
  /** Args joined like DevTools. Max 8,000 chars (truncate + set `truncated`). */
  text: string;
  args?: ConsoleArg[];
  stack?: StackFrame[];
  /** "console-api" = console.* call; "browser" = browser-generated (CDP Log.entryAdded: deprecation, violation, network, security…). */
  origin: "console-api" | "browser";
  url?: string;
  truncated?: boolean;
}

export type ResourceType = "document" | "stylesheet" | "script" | "image" | "media" | "font" | "xhr" | "fetch" | "websocket" | "other";

export interface NetworkTiming {
  /** Wall duration from request start (`t`) to completion/failure. Undefined while phase = "pending". */
  durationMs?: Ms;
  queuedMs?: Ms;
  dnsMs?: Ms;
  connectMs?: Ms;
  tlsMs?: Ms;
  sendMs?: Ms;
  /** Time to first byte (waiting). */
  waitMs?: Ms;
  receiveMs?: Ms;
}

export interface NetworkBody {
  mimeType?: string;
  /** Size of the full body in bytes (decoded) when known, else of what was captured. */
  sizeBytes: number;
  encoding: "utf8" | "base64";
  /** Inline when <= LIMITS.inlineBodyBytes. Otherwise stored as an `asset` (<= LIMITS.maxBodyBytes). */
  text?: string;
  asset?: AssetRef;
  truncated: boolean;
  /** Why no body is present. Binary bodies (image/video/font/octet-stream) are never stored. */
  omittedReason?: "binary" | "too-large" | "streaming" | "unavailable" | "policy";
}

export interface GraphqlInfo {
  operationName?: string;
  operationType?: "query" | "mutation" | "subscription";
  /** True when response JSON has a non-empty `errors` array, even if HTTP status was 200. */
  hasErrors: boolean;
  errorMessages?: string[];
}

/**
 * ONE merged record per request. Emit when the request finishes/fails (phase "complete"/"failed").
 * Requests still open at stop are emitted with phase "pending". `t` = request start.
 */
export interface NetworkEvent extends EventBase {
  type: "network";
  requestId: string;
  phase: "complete" | "failed" | "pending";
  method: string;
  /** Full URL, query params in REDACTED_QUERY_PARAMS replaced with "[redacted]". */
  url: string;
  host: string;
  resourceType: ResourceType;
  status?: number;
  statusText?: string;
  protocol?: string;
  fromCache?: boolean;
  mimeType?: string;
  request: { headers: HeaderMap; body?: NetworkBody };
  response?: { headers: HeaderMap; body?: NetworkBody };
  /** Bytes over the wire / decoded size. */
  transferSizeBytes?: number;
  timing: NetworkTiming;
  failure?: { errorText: string; canceled?: boolean; blockedReason?: string; corsError?: string };
  initiator?: { type: "parser" | "script" | "preload" | "other"; url?: string; line?: number; stack?: StackFrame[] };
  graphql?: GraphqlInfo;
  /** Names of headers/params/fields that were redacted (for the viewer's "redacted" badge). */
  redactions?: string[];
}

export type ActionKind = "click" | "dblclick" | "contextmenu" | "input" | "change" | "keypress" | "scroll" | "submit" | "select" | "resize";

export interface ActionTarget {
  /** Stable-ish CSS selector (prefers data-testid / id / aria-label / nth-of-type path). */
  selector: string;
  tag: string;
  id?: string;
  /** Visible text or accessible name, max 80 chars. */
  text?: string;
  role?: string;
  /** Associated <label> / aria-label / placeholder, max 80 chars. */
  label?: string;
  name?: string;
  href?: string;
  inputType?: string;
  rect?: Rect;
  frameUrl?: string;
}

export interface ActionValue {
  /** True => `text` is omitted. Passwords, card/OTP/email/phone-like fields and anything matching SENSITIVE_FIELD_PATTERNS are always masked. */
  masked: boolean;
  text?: string;
  length: number;
  checked?: boolean;
  selectedLabel?: string;
  inputType?: string;
}

export interface ActionEvent extends EventBase {
  type: "action";
  kind: ActionKind;
  /** "agent" = performed through an MCP/agent control tool. */
  actor: "user" | "agent";
  url: string;
  target?: ActionTarget;
  pointer?: { x: number; y: number; pageX: number; pageY: number; button?: 0 | 1 | 2 };
  value?: ActionValue;
  /** Only for non-text keys & shortcuts (Enter, Escape, Tab, Ctrl+K…). Printable typing is represented by `input`. */
  key?: { key: string; code: string; modifiers: Array<"ctrl" | "alt" | "shift" | "meta"> };
  scroll?: { x: number; y: number };
  viewport?: { width: number; height: number };
}

export interface NavigationEvent extends EventBase {
  type: "navigation";
  url: string;
  title?: string;
  navigationType: "load" | "reload" | "history" | "spa" | "redirect";
  isMainFrame: boolean;
  frameId?: string;
  initiator: "user" | "agent" | "page";
  status?: number;
}

export interface ErrorEvent extends EventBase {
  type: "error";
  source: "exception" | "unhandledrejection" | "csp" | "resource" | "crash" | "sandbox-limit" | "capture";
  message: string;
  name?: string;
  stack?: StackFrame[];
  url?: string;
  line?: number;
  column?: number;
  fatal?: boolean;
}

/** Sandbox only (Domain 8 evidence): sampled every ~2 s from the container's cgroup. */
export interface ResourceSampleEvent extends EventBase {
  type: "resource";
  cpuPercent: number;
  memoryMb: number;
  memoryLimitMb: number;
  pids?: number;
}

/** A user/agent "flag this moment" press, or a custom log (like jam.metadata / custom logs). */
export interface MarkerEvent extends EventBase {
  type: "marker";
  label?: string;
  actor: "user" | "agent";
}

export interface CustomEvent extends EventBase {
  type: "custom";
  name: string;
  data: JsonValue;
}

export type PangashEvent =
  | ConsoleEvent
  | NetworkEvent
  | ActionEvent
  | NavigationEvent
  | ErrorEvent
  | ResourceSampleEvent
  | MarkerEvent
  | CustomEvent;

export type EventType = PangashEvent["type"];
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
/** What capture adapters produce; the sink assigns `seq`. */
export type EventDraft = DistributiveOmit<PangashEvent, "seq">;

/* ───────────────────────── screenshots & annotations ───────────────────────── */

/** Normalized coordinates: 0..1 of the screenshot's width/height (origin top-left). Resolution independent. */
export interface Point {
  x: number;
  y: number;
}
export interface NRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface ShapeBase {
  id: string;
  /** CSS color, e.g. "#ef4444". */
  color: string;
  /** Fraction of image width (e.g. 0.004). */
  strokeWidth?: number;
}
export type AnnotationShape =
  | (ShapeBase & { type: "arrow"; from: Point; to: Point })
  | (ShapeBase & { type: "rect"; rect: NRect })
  | (ShapeBase & { type: "ellipse"; rect: NRect })
  | (ShapeBase & { type: "text"; at: Point; text: string; /** fraction of image height */ fontSize: number })
  | (ShapeBase & { type: "pen"; points: Point[] })
  | (ShapeBase & { type: "highlight"; rect: NRect })
  /** Irreversible redaction: viewers/exports must render opaque or pixelated, and the ORIGINAL asset is replaced when "burn in" is chosen. */
  | (ShapeBase & { type: "blur"; rect: NRect });

export interface AnnotationDoc {
  screenshotId: string;
  /** Optimistic concurrency: PUT must send the current revision. */
  revision: number;
  shapes: AnnotationShape[];
  updatedAt: IsoDateTime;
}

export interface ScreenshotAsset {
  id: string;
  /** Position on the shared clock (for video recordings' mid-recording screenshots; 0 for screenshot-kind). */
  t: Ms;
  kind: "viewport" | "fullpage" | "crop" | "frame";
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  dpr: number;
  asset: AssetRef;
  thumb?: AssetRef;
  /** Flattened image with annotations burned in (for Slack/GitHub/MCP). Produced client-side by the annotation editor. */
  rendered?: AssetRef;
  sizeBytes: number;
  annotations?: AnnotationDoc;
}

/* ───────────────────────── comments (no accounts) ───────────────────────── */

export interface Comment {
  id: string; // uuid
  recordingId: RecordingId;
  /** Position on the shared clock, or null for a general comment. */
  t: Ms | null;
  authorName: string;
  body: string;
  createdAt: IsoDateTime;
  parentId?: string;
  deleted?: boolean;
}
export interface CreateCommentRequest {
  authorName: string; // 1..40 chars
  body: string; // 1..2000 chars
  t?: Ms | null;
  parentId?: string;
}
export interface ListCommentsResponse {
  comments: Comment[];
}

/* ───────────────────────── HTTP API v1 (web app) ─────────────────────────
 * Base: {WEB_URL}/api/v1
 * Auth:
 *   WRITE (ingest)   Authorization: Bearer <INGEST_KEY>            — extension + worker
 *   READ recording   none; the unguessable id is the capability
 *   EDIT actions     header x-edit-token: <editToken> (returned at create) or INGEST_KEY
 *   LIBRARY / list   cookie set by POST /api/v1/unlock {passphrase} or INGEST_KEY
 *   MCP              Authorization: Bearer <MCP_TOKEN>  on /api/mcp
 * Errors: HTTP status + { error: { code: string; message: string } }.
 * ───────────────────────────────────────────────────────────────────────── */

export interface ApiError {
  error: { code: string; message: string };
}

/** POST /recordings */
export interface CreateRecordingRequest {
  schemaVersion: SchemaVersion;
  kind: RecordingKind;
  source: CaptureSource;
  title?: string;
  startedAtEpochMs: EpochMs;
  page: PageInfo;
  device: DeviceInfo;
  sandbox?: SandboxInfo;
  extension?: ExtensionInfo;
  metadata?: Record<string, JsonValue>;
}
export interface CreateRecordingResponse {
  id: RecordingId;
  /** {WEB_URL}/r/{id} */
  shareUrl: string;
  /** Secret for the creator: rename, delete, annotate, push to Slack/GitHub. Open the viewer as {shareUrl}#edit={editToken}. */
  editToken: string;
}

/** POST /recordings/:id/events — body size <= LIMITS.maxBatchBytes. Idempotent per (id, batchSeq) AND per event seq. */
export interface EventBatch {
  schemaVersion: SchemaVersion;
  recordingId: RecordingId;
  /** 0-based, +1 per batch, per recording. */
  batchSeq: number;
  events: PangashEvent[];
}
export interface EventBatchResponse {
  accepted: number;
  duplicate: boolean;
}

export type AssetKind = "video-segment" | "video-poster" | "screenshot" | "screenshot-thumb" | "screenshot-rendered" | "network-body";

/**
 * POST /recordings/:id/assets — returns a signed PUT target. Clients upload bytes to `upload.url` (NOT through the JSON API).
 * `upload.url` MAY be relative (local filesystem driver → the web app's own /api/v1/blob route); resolve it against your web base URL.
 * With the S3 driver it is an absolute presigned URL. Behaviour is identical for the client either way.
 */
export interface InitAssetRequest {
  kind: AssetKind;
  contentType: string;
  sizeBytes: number;
}
export interface InitAssetResponse {
  assetId: string;
  key: string;
  upload: { method: "PUT"; url: string; headers: Record<string, string>; expiresAt: IsoDateTime };
}

/** POST /recordings/:id/assets/:assetId/complete — registers the uploaded blob in the recording. */
export type CompleteAssetRequest =
  | { kind: "video-segment"; segment: Omit<VideoSegment, "asset" | "poster" | "id"> & { posterAssetId?: string } }
  | { kind: "video-poster" }
  | { kind: "screenshot"; screenshot: Omit<ScreenshotAsset, "asset" | "thumb" | "rendered" | "annotations" | "id"> & { thumbAssetId?: string } }
  | { kind: "screenshot-thumb" | "screenshot-rendered"; screenshotId: string }
  | { kind: "network-body"; eventSeq: number; which: "request" | "response" };
export interface CompleteAssetResponse {
  assetId: string;
  key: string;
}

/** POST /recordings/:id/finalize */
export interface FinalizeRecordingRequest {
  endedAtEpochMs: EpochMs;
  durationMs: Ms;
  title?: string;
}
/** Response: Recording (status "processing" → "ready" once AI summary hook returned/skipped). */

/** GET /recordings/:id → Recording (asset urls signed, `blobKey`s present). Never contains the editToken. */
/** GET /recordings/:id/events?types=console,network&after=<seq>&limit=<=2000&tFrom=&tTo=&q=  */
export interface ListEventsResponse {
  events: PangashEvent[];
  /** Pass as `after` for the next page; null when exhausted. */
  nextAfterSeq: number | null;
  total: number;
}
/** GET /recordings/:id/events/:seq/body?which=request|response → NetworkBody (with signed asset url if stored as a blob) */

/** PATCH /recordings/:id (edit token) */
export interface UpdateRecordingRequest {
  title?: string;
  description?: string;
}
/** DELETE /recordings/:id (edit token) */

/** GET|POST /recordings/:id/comments · DELETE /recordings/:id/comments/:commentId (edit token only). Rate limit: 10 posts / 5 min / IP. */
/** PUT /recordings/:id/screenshots/:screenshotId/annotations (edit token) */
export interface PutAnnotationsRequest {
  revision: number;
  shapes: AnnotationShape[];
}

/** GET /recordings?limit&before — requires library cookie or INGEST_KEY */
export interface ListRecordingsResponse {
  recordings: Recording[];
  nextBefore: IsoDateTime | null;
}

/* ───────────────────────── sandbox worker (local Docker container) ─────────────────────────
 * Base: {WORKER_URL}/v1   Auth (REST): Authorization: Bearer <WORKER_SECRET> — called ONLY by the web app server-side.
 * Browser ↔ worker WebSocket: ws://localhost:8787/ws/{sessionId}?token=<short-lived HMAC token minted by web, 5 min>
 *   (wss://… when the worker sits behind a tunnel in the optional deploy phase). Never rely on SSE — only WebSocket + plain HTTP.
 * The browser never receives WORKER_SECRET. The worker never touches Postgres or blob-store credentials: it talks to the web ingest API.
 * ───────────────────────────────────────────────────────────────────────── */

export interface CreateSandboxSessionRequest {
  targetUrl: string; // http(s) only
  title?: string;
  viewport?: { width: number; height: number }; // default 1280x720
  maxDurationSec?: number; // <= LIMITS.maxSandboxDurationSec
  agentControl?: boolean;
}
export interface CreateSandboxSessionResponse {
  sessionId: string;
  recordingId: RecordingId;
  shareUrl: string;
  editToken: string;
  wsUrl: string; // includes token
}
export interface SandboxSessionStatus {
  sessionId: string;
  recordingId: RecordingId;
  state: "starting" | "recording" | "stopping" | "ready" | "failed";
  elapsedMs: Ms;
  error?: string;
}

/** Client → worker (WS text frames, JSON). Coordinates are viewport CSS pixels. */
export type SandboxClientMsg =
  | { type: "mouse"; kind: "move" | "down" | "up" | "wheel"; x: number; y: number; button?: 0 | 1 | 2; clickCount?: number; deltaX?: number; deltaY?: number; modifiers?: number }
  | { type: "key"; kind: "down" | "up"; key: string; code: string; text?: string; modifiers?: number }
  | { type: "text"; text: string }
  | { type: "navigate"; url: string }
  | { type: "history"; direction: "back" | "forward" | "reload" }
  | { type: "resize"; width: number; height: number }
  | { type: "marker"; label?: string }
  | { type: "stop" }
  | { type: "ping" };

/** Worker → client. Text frames = JSON below. Binary frames = screencast: [u8 0x01][u32be t_ms][JPEG bytes]. */
export type SandboxServerMsg =
  | { type: "status"; state: SandboxSessionStatus["state"]; recordingId: RecordingId; shareUrl?: string }
  | { type: "frame-meta"; width: number; height: number }
  | { type: "stats"; cpuPercent: number; memoryMb: number; memoryLimitMb: number; elapsedMs: Ms; maxDurationSec: number }
  | { type: "page"; url: string; title?: string }
  | { type: "event"; event: PangashEvent } // optional live tail (stretch)
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

/** POST /sessions/:id/actions — agent control (MCP). Every action is recorded as ActionEvent/NavigationEvent with actor "agent". No arbitrary JS eval, by design. */
export type AgentAction =
  | { action: "navigate"; url: string }
  | { action: "click"; selector?: string; text?: string; x?: number; y?: number }
  | { action: "type"; selector?: string; text: string; submit?: boolean }
  | { action: "press"; key: string }
  | { action: "scroll"; dy: number; dx?: number }
  | { action: "wait"; ms?: number; selector?: string }
  | { action: "screenshot"; fullPage?: boolean }
  /** Compact text snapshot for LLMs: URL, title, visible text, interactive elements with selectors. */
  | { action: "snapshot" };
export interface AgentActionResult {
  ok: boolean;
  error?: string;
  url: string;
  title?: string;
  screenshot?: AssetRef;
  snapshot?: string;
}
/** POST /sessions/:id/stop → SandboxSessionStatus ; GET /sessions/:id ; GET /healthz ;
 *  POST /frames { videoUrl: string; timestampsMs: number[]; width?: number } → { frames: Array<{ t: Ms; jpegBase64: string }> } (ffmpeg, used by MCP get_frames) */

/* ───────────────────────── capture adapter contracts (@pangash/capture-core) ───────────────────────── */

export interface ClockAnchor {
  startedAtEpochMs: EpochMs;
  /** Convert capture-host epoch ms to `t`. Clamps to >= 0, rounds to integer. */
  toT(epochMs: EpochMs): Ms;
  now(): Ms;
}

/** Transport-agnostic CDP: chrome-remote-interface (worker) or chrome.debugger (extension). */
export interface CdpTransport {
  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
}

export interface EventSink {
  /** Assigns the next seq, batches (<= LIMITS.maxBatchBytes, flush every 1 s or 100 events), retries, uploads oversized bodies as assets. */
  emit(event: EventDraft): number;
  flush(): Promise<void>;
}

export interface CaptureOptions {
  captureBodies: boolean;
  /** "safe" (default): mask sensitive fields only. "none": mask every input. */
  captureInputValues: "safe" | "none";
  redactHeaders: string[];
  redactQueryParams: string[];
}

export interface CdpNormalizer {
  /** Feed every CDP event (Network.*, Runtime.*, Log.*, Page.*). */
  handle(method: string, params: unknown): void;
  /** Emit "pending" network events for still-open requests; flush sink. */
  close(): Promise<void>;
}
// export function createCdpNormalizer(opts: { clock: ClockAnchor; transport: CdpTransport; sink: EventSink; options: CaptureOptions }): CdpNormalizer;

/* ───────────────────────── limits & defaults ───────────────────────── */

export const LIMITS = {
  maxBatchBytes: 900_000,
  maxEventsPerBatch: 500,
  maxEventsPerRecording: 20_000,
  inlineBodyBytes: 16_384,
  maxBodyBytes: 1_048_576,
  maxVideoBytes: 150 * 1024 * 1024,
  /** Deploy mode on Supabase Storage free (50 MB per file): cap video at this and lower bitrate/duration accordingly. */
  deployMaxVideoBytes: 45 * 1024 * 1024,
  maxRecordingDurationSec: 600,
  maxSandboxDurationSec: 300,
  maxScreenshotBytes: 15 * 1024 * 1024,
  maxMetadataBytes: 32_768,
  maxCommentLength: 2_000,
  maxAuthorNameLength: 40,
  maxTitleLength: 200,
  consoleTextMaxChars: 8_000,
  consoleArgPreviewMaxChars: 1_000,
} as const;

export const REDACTED = "[redacted]" as const;
export const DEFAULT_REDACTED_HEADERS = ["authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key", "x-auth-token", "x-csrf-token", "x-xsrf-token"] as const;
export const DEFAULT_REDACTED_QUERY_PARAMS = ["token", "access_token", "id_token", "refresh_token", "api_key", "apikey", "key", "secret", "password", "pwd", "code", "session", "sig", "signature"] as const;
/** Field name/id/label/autocomplete/type patterns whose values are ALWAYS masked in ActionEvents and body JSON keys redacted. */
export const SENSITIVE_FIELD_PATTERNS: readonly RegExp[] = [
  /pass(word)?/i, /pwd/i, /secret/i, /token/i, /otp|one[-_ ]?time|2fa|mfa|totp/i, /card|cc[-_ ]?(num|number|csc|cvc|exp)|cvv|cvc/i, /ssn|social[-_ ]?security/i, /iban|routing|account[-_ ]?number/i, /e-?mail/i, /phone|tel/i,
];

export const EVENT_TYPES: readonly EventType[] = ["console", "network", "action", "navigation", "error", "resource", "marker", "custom"];

/* ───────────────────────── deploy mode only (optional last phase, Track 08) ─────────────────────────
 * When the web app is deployed (Vercel) but the sandbox worker stays on the owner's PC behind a Cloudflare quick tunnel
 * (hostname changes on every start), the worker announces itself. Stored in a single-row `worker_registry` table.
 * Auth: Authorization: Bearer <WORKER_SECRET>. Never used in local mode (WORKER_URL is static there).
 */

/** POST /api/v1/worker/register — called by the worker on start and every 60 s (heartbeat). */
export interface RegisterWorkerRequest {
  /** https base URL of the tunnel, e.g. "https://random-words.trycloudflare.com" (REST at /v1, WS at wss://same-host/ws/:id). */
  workerUrl: string;
  version: string;
  /** Free-form capability flags, e.g. ["agent-control"]. */
  features?: string[];
}

/** GET /api/v1/worker/status (public, no secrets) — lets the /sandbox page show "sandbox online/offline". */
export interface WorkerStatusResponse {
  online: boolean;
  /** Epoch ms of the last heartbeat, or null if never registered. */
  lastSeenEpochMs: number | null;
  /** Same-origin proxy is NOT used; browsers connect to the worker's wss URL directly. */
  wsBase: string | null;
}

```

## 4. Event capture rules (what each source must produce)

| Event | Rules |
| --- | --- |
| `console` | Level mapping: `log/info/warn/error/debug/trace`; `warning→warn`, `verbose→debug`, `assert→error`. `text` joins args like DevTools. Include `stack` for `error`/`warn` when CDP provides it. Truncate per `LIMITS.consoleTextMaxChars`. Browser-generated messages (`Log.entryAdded`) → `origin:"browser"`. Dedupe: a failed resource appears both as a `network` event and a browser `console` message; keep both (Jam does). |
| `network` | One merged event per `requestId`. Emit at `loadingFinished`/`loadingFailed` (fetch body first, see below). Still open at `close()` → `phase:"pending"`. `resourceType`: map CDP `Type` (`XHR→xhr`, `Fetch→fetch`, `WebSocket→websocket`, others→`other`). `host` from URL. `graphql`: if `POST` with JSON body having `query` (or array of ops) → parse `operationName`/type; if response JSON has non-empty `errors` → `hasErrors:true` even with HTTP 200. WebSocket: one event per socket (frames out of scope v1). |
| bodies | Only for `xhr`/`fetch`/`document` with textual MIME (`json`, `text/*`, `xml`, `x-www-form-urlencoded`, `graphql`). Fetch via `Network.getResponseBody` after `loadingFinished`; `postData` from `Network.getRequestPostData`. ≤ `inlineBodyBytes` → inline `text`; ≤ `maxBodyBytes` → upload as asset (`network-body`) and set `asset`; larger → keep first `maxBodyBytes`, `truncated:true`. Binary → `omittedReason:"binary"`. JSON bodies: redact values of keys matching `SENSITIVE_FIELD_PATTERNS` (`"password":"[redacted]"`) and add `"body:<key>"` to `redactions`. |
| `action` | Produced by the shared **action recorder** (`@pangash/capture-core/page`) injected into every frame. `click/dblclick/contextmenu`: target + pointer. `input/change/select`: debounced 400 ms, value masked per `ActionValue` rules. `keypress`: only Enter/Escape/Tab/arrows/function keys/shortcuts with ctrl/meta. `scroll`: throttled 250 ms, window scroll only (v1). `submit`: form submit. `resize`: viewport change. Selector strategy: `[data-testid]` → `#id` (if unique) → `[aria-label]` → tag + `:nth-of-type` path (max 4 levels). Agent-driven actions (MCP) set `actor:"agent"`. |
| `navigation` | `Page.frameNavigated` (main frame always; sub-frames optional), `Page.navigatedWithinDocument` → `navigationType:"spa"`. First navigation at `t≈0` for the starting URL. |
| `error` | `Runtime.exceptionThrown`, `unhandledrejection` (via recorder), CSP violations, renderer crash (`Inspector.targetCrashed`), `sandbox-limit` when the worker kills a session for CPU/mem/time, `capture` for capture-client problems (e.g. debugger detached). |
| `resource` | Sandbox only. Every 2 s from cgroup v2 (`/sys/fs/cgroup/cpu.stat`, `memory.current`, `memory.max`, `pids.current`). Feeds the Domain-8 "resource monitoring" UI. |
| `marker` / `custom` | `marker`: user presses "flag moment" (sandbox UI button/extension shortcut). `custom`: reserved for `window.pangash.log(name, data)` (nice-to-have). |
| screenshots | `kind:"viewport"` via `Page.captureScreenshot` (sandbox/extension) or `chrome.tabs.captureVisibleTab`; `fullpage` via `captureBeyondViewport`. Upload original (PNG ≤ 15 MB) + 480 px-wide JPEG thumb. A `kind:"screenshot"` recording has `video` undefined and exactly one primary `ScreenshotAsset`. |
| device | Extension: from `navigator`, `screen`, `window`, `navigator.connection`, `Intl`. Sandbox: from the headless Chromium UA + viewport; `colorScheme` from emulation. Server fills `geo.country` from `x-vercel-ip-country`. |

## 5. Redaction (capture-side, then re-applied server-side)

1. Header names in `DEFAULT_REDACTED_HEADERS` (+ any configured) → value `"[redacted]"`, name added to `redactions`.
2. Query params in `DEFAULT_REDACTED_QUERY_PARAMS` → `[redacted]` in `url`.
3. JSON/form bodies: keys matching `SENSITIVE_FIELD_PATTERNS` → `[redacted]`.
4. `ActionValue.masked = true` for password/email/phone/card/OTP-like fields (match on `type`, `name`, `id`, `autocomplete`, label) and for **every** input when `captureInputValues:"none"`.
5. Never capture: cookies, localStorage/sessionStorage, request bodies of `multipart/form-data` file parts, response bodies of binary types.
6. Screenshot/video pixel redaction is the user's job via annotation `blur` (burn-in option) and (stretch) auto-blur of `input[type=password]`.

## 6. Storage mapping (guidance for Track 01; may refine, must keep API behavior)

* **Postgres (Drizzle).** Local: `postgres:16-alpine` container (Docker volume, host port 55432). Deploy (optional last phase): Neon free or Supabase free — same dialect, same migrations. Driver selected by `DB_DRIVER=pg|neon` behind `createDb()` in `@pangash/db` (keep queries transaction-light so the Neon HTTP driver works).
  `recordings(id pk, kind, source, status, title, description, created_at, started_at_epoch_ms, ended_at_epoch_ms, duration_ms, page jsonb, device jsonb, sandbox jsonb, extension jsonb, metadata jsonb, counts jsonb, ai jsonb /*reserved*/, edit_token_hash, schema_version)`,
  `events(recording_id, seq, t, type, data jsonb, status int null, host text null, level text null, pk(recording_id, seq), index(recording_id, type, t))` — the `status/host/level` helper columns power server-side filtering for the viewer and MCP,
  `assets(id pk, recording_id, kind, key, content_type, size_bytes, meta jsonb, created_at)`,
  `comments(id uuid pk, recording_id, t, author_name, body, parent_id, created_at, deleted)`,
  `annotations(screenshot_id pk, recording_id, revision, shapes jsonb, updated_at)`,
  `upload_batches(recording_id, batch_seq, pk(...))` for idempotency.
* **BlobStore interface** (`@pangash/storage`): `put(key, bytes|stream, contentType)`, `getStream(key, {range})`, `head(key)`, `delete(key)`, `presignPut(key, contentType, sizeBytes, ttl) → {method, url, headers, expiresAt}`, `presignGet(key, ttl) → url`. Drivers: **`fs` (default)** — files under `BLOB_DIR` (default `./data/blobs`), served/accepted by the web app's own route `/api/v1/blob/[...key]` using HMAC-signed query params (`exp`, `sig`, secret `BLOB_SIGNING_SECRET`); the PUT handler streams the request body to disk (no size buffering), the GET handler supports **HTTP Range** (video seeking depends on it) and correct `Content-Type`/`Content-Length`/`Accept-Ranges`; signed URLs are **relative** (see `AssetRef`). **`s3`** — any S3-compatible endpoint (MinIO locally for tests via the optional compose profile `s3`; Supabase Storage S3 in the deploy phase): `S3_*` vars, path-style option, real SigV4 presigned URLs. Optional later: `vercel-blob`. Feature code never imports a driver directly.
* **Blob keys:** `rec/{recordingId}/video/{segmentId}.mp4|webm`, `rec/{recordingId}/poster/{id}.jpg`, `rec/{recordingId}/shots/{id}.png|jpg`, `rec/{recordingId}/shots/{id}.thumb.jpg`, `rec/{recordingId}/shots/{id}.rendered.png`, `rec/{recordingId}/bodies/{seq}.{req|res}.txt`. Keys are validated (no `..`, no leading `/`, charset `[A-Za-z0-9._/-]`) — path traversal is a security bug on the `fs` driver.
* **Retention:** `maxEventsPerRecording = 20,000` (server drops beyond, sets `metadata.pangashTruncated=true`). Locally disk is the only limit; add `npm run cleanup -- --older-than 30d` (Track 01). In deploy mode free quotas apply (`LIMITS.deployMaxVideoBytes`).

## 7. Ingest flow (both sources)

```mermaid
sequenceDiagram
  participant C as Capture client (worker / extension)
  participant W as Web API (Next.js, localhost:3847)
  participant R as BlobStore (local fs / S3)
  C->>W: POST /recordings (CreateRecordingRequest, Bearer INGEST_KEY)
  W-->>C: { id, shareUrl, editToken }
  loop every ≤1 s while recording
    C->>W: POST /recordings/:id/events (EventBatch, batchSeq++)
  end
  C->>W: POST /recordings/:id/assets (InitAssetRequest)
  W-->>C: signed PUT url (relative for fs driver → resolve against WEB_URL)
  C->>R: PUT video / screenshot bytes to the signed (possibly relative) URL
  C->>W: POST /recordings/:id/assets/:assetId/complete (CompleteAssetRequest)
  C->>W: POST /recordings/:id/finalize (durationMs, endedAtEpochMs)
  W-->>C: Recording (status processing → ready after AI hook)
  Note over C: open shareUrl with fragment edit=editToken
```

Rules: the client keeps trying batches on 5xx/network errors (exponential backoff, ≤ 60 s total, then writes `error` event source `capture` and finalizes with what it has). `finalize` is idempotent. A recording left in `recording` for > 15 min with no events is marked `failed` by the server (lazy check on read).

## 8. Golden fixture

`node contract/make-fixtures.mjs` → `fixtures/golden-sandbox.recording.json` + `golden-sandbox.events.json` (40 events: navigation, 404 image, GraphQL error-in-200, masked email input, 500 on `POST /api/orders`, uncaught TypeError, failed retry, resource samples, marker). Sample video: `ffmpeg -f lavfi -i testsrc=size=1280x720:rate=15 -t 42 -pix_fmt yuv420p -c:v libx264 -preset veryfast -crf 40 -g 30 -movflags +faststart fixtures/golden.mp4` (≈270 KB; the generator creates it automatically via `ffmpeg-static` or `ffmpeg` on PATH; commit it, tracks 04/05 depend on it). Recording id: `goldenSandbox0000000001`. With `PANGASH_FIXTURE_MODE=1` the web read API serves this recording **without a database**, so viewer/MCP work can start before Docker/Postgres are even running. Track 01 must add a test that every fixture event validates against the zod schema.

## 9. Environment variables (contract; local-first defaults in the "Local default" column)

| Var | Used by | Local default | Meaning |
| --- | --- | --- | --- |
| `WEB_URL` | extension, mcp, scripts | `http://localhost:3847` | base URL of the web app **as the caller sees it** |
| `WEB_URL_INTERNAL` | worker container | `http://host.docker.internal:3847` | how the worker container reaches the web app on the host |
| `PUBLIC_WEB_URL` | web, worker | `http://localhost:3847` | URL put into share links returned to users |
| `DATABASE_URL` | web | `postgres://pangash:pangash@localhost:55432/pangash` | Postgres connection |
| `DB_DRIVER` | web | `pg` | `pg` (local) or `neon` (deploy phase) |
| `BLOB_DRIVER` | web | `fs` | `fs` or `s3` |
| `BLOB_DIR` | web | `./data/blobs` | where `fs` driver stores files |
| `BLOB_SIGNING_SECRET` | web | generated by `npm run setup` | HMAC for signed blob URLs |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | web | unset | only for `BLOB_DRIVER=s3` |
| `INGEST_KEY` | web (verify); worker + extension (send) | generated | write access to the ingest API |
| `WORKER_SECRET` | web + worker | generated | web→worker REST auth and HMAC for WS tokens |
| `WORKER_URL` | web (server-side) | `http://localhost:8787` | where the web app calls the worker |
| `NEXT_PUBLIC_WORKER_WS_URL` | browser | `ws://localhost:8787` | where browsers open the sandbox WebSocket |
| `SANDBOX_EGRESS` | worker | `public-only` | `public-only` or `allowlist` |
| `SANDBOX_ALLOWLIST` | worker | `host.docker.internal:4010` | extra host:port the sandbox browser may reach (local demo apps) |
| `MCP_TOKEN` | web | generated | bearer for `/api/mcp` and the stdio bin |
| `TEAM_PASSPHRASE` | web | `pangash` (change it) | unlocks `/library` (no accounts) |
| `SLACK_WEBHOOK_URL`, `GITHUB_TOKEN`, `GITHUB_REPO` | web | unset (optional) | free Slack incoming webhook / GitHub fine-grained PAT |
| `DEPLOY_MODE` | web, worker | unset | `1` only in the optional deploy phase (enables worker registration, video caps) |
| `PANGASH_FIXTURE_MODE` | web | unset | `1` = serve golden fixture, no DB |
| `AI_PROVIDER` (`none`\|`ollama`\|`gemini`\|`groq`\|`openai-compatible`), `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | web | `none` | **last optional stretch only** — core phases never read these |

Windows notes that affect every track: all scripts are Node (`.mjs`) or npm scripts that work in PowerShell/cmd (no bash-only syntax, no `rm -rf`, no `export`); paths via `node:path`; text files LF (`.gitattributes`/`.editorconfig` by Track 01); shell scripts and Dockerfiles must be LF or the container fails with `exec format error`/`\r: command not found`.
