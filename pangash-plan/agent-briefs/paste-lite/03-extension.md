# TRACK 03 — Chrome extension (MV3): record your own tab
Branch: `track/03-extension` (worktree `..\pangash-wt-03`). Read `_shared.md` first (local-first, free-only, Windows). Start when G0 lands (or now). Depends on Track 02's `@pangash/capture-core` v0 (M1 ≈ Fri 4 Dec): until then build everything else against the HTTP contract and stub the normalizer.

## Mission
A Jam-like MV3 extension that records the user's current tab — video + console + network (bodies/timings) + user actions + device info, or a screenshot — and uploads it to Pangash as the same schema the sandbox produces. **Phase-1 priority: capture everything DevTools shows + video on one clock.** Distribution: **unpacked only** (`chrome://extensions` → Developer mode → Load unpacked → `apps\extension\.output\chrome-mv3`), pointing at `http://localhost:3847` by default. No Web Store, nothing paid.

## Scope
**Tooling:** WXT (https://wxt.dev) + React + TypeScript (tool choice only; do not copy Crikket's extension code). Manifest V3. Permissions: `debugger`, `tabs`, `activeTab`, `scripting`, `storage`, `offscreen`, `tabCapture`, `notifications`, `alarms`; `host_permissions: ["<all_urls>"]` for the action-recorder content script. `commands` for shortcuts.

**UX (popup + options):**
- Popup: **Record tab** (video), **Screenshot** (viewport / full page), status (idle / recording 00:12 / uploading / done with "Open recording" + "Copy link"), last 5 recordings (stored locally: id, title, url, editToken).
- Options page: `WEB_URL` (default `http://localhost:3847`; `npm run setup` may pre-fill via `apps/extension/.env.local`), `INGEST_KEY` (stored in `chrome.storage.local`), capture settings (`captureBodies`, `captureInputValues: safe|none`, record tab audio on/off), "Test connection" button (calls `GET /api/v1/health` + a dry-run create).
- Badge: red "REC" + elapsed time; click stop; keyboard shortcut (default `Alt+Shift+R` toggle). 3-2-1 countdown optional (T3).
- On stop: finalize, open `{shareUrl}#edit={editToken}` in a new tab.

**Capture pipeline (background service worker + offscreen document):**
1. `chrome.debugger.attach({tabId}, "1.3")`; enable `Network`, `Runtime`, `Log`, `Page` (+ `Target.setAutoAttach` flatten for iframes/OOPIF best-effort). Route `chrome.debugger.onEvent` into `capture-core`'s `createCdpNormalizer` with a `CdpTransport` wrapper over `chrome.debugger.sendCommand`. Handle `onDetach` (user closed the infobar / DevTools opened / tab closed): emit `error{source:"capture"}`, finalize gracefully with what was recorded. Note the unavoidable "Pangash started debugging this browser" infobar — document it.
2. **Video:** from the service worker `chrome.tabCapture.getMediaStreamId({targetTabId})` → create offscreen document (`reasons: ["USER_MEDIA"]`) → `getUserMedia({chromeMediaSource:"tab", chromeMediaSourceId})` → `MediaRecorder` (`video/webm;codecs=vp9` → fall back vp8; `videoBitsPerSecond` ~2.5 Mbps; tab audio optional). Record `segment.startOffsetMs = Date.now() - T0` **inside `recorder.onstart`** (EVENT_SCHEMA.md §2). Buffer chunks (IndexedDB if > 50 MB), on stop assemble Blob, request presigned PUT (`IngestClient`), `PUT` to the signed URL returned by `initAsset` (a **relative** URL for the local filesystem store — resolve it against `WEB_URL`; an offscreen-document `fetch` needs CORS on the blob route, which Track 01 provides; the service worker is exempt via `host_permissions`), `completeAsset` with `{mimeType, startOffsetMs, durationMs, width, height, fps, hasAudio, sizeBytes}`. Poster = first frame JPEG via canvas. Enforce `LIMITS.maxVideoBytes` and `maxRecordingDurationSec` (auto-stop).
3. **Actions:** content script (all frames, `document_start`, idle until recording) built from `capture-core`'s ESM action recorder; background tells it to start/stop via `chrome.tabs.sendMessage`; it posts action events to the background which feeds the `EventSink`. Re-arm on navigation (content scripts re-inject automatically).
4. **Screenshot mode:** viewport = `chrome.tabs.captureVisibleTab` (PNG); full page = CDP `Page.captureScreenshot {captureBeyondViewport:true}` (attach debugger just for that); create `kind:"screenshot"` recording, upload original + 480px JPEG thumb, include console/network captured for the last N seconds if a **rolling buffer** is on (T3 "Instant Replay-lite": keep the last 2 min of normalized events in memory while the tab is open — behind a setting, default off).
5. **Device info:** `userAgent`, `navigator.language`, `Intl.DateTimeFormat().resolvedOptions().timeZone`, `window.innerWidth/Height/devicePixelRatio`, `screen`, `navigator.connection`, `deviceMemory`, `hardwareConcurrency`, `prefers-color-scheme`, touch; browser/OS parsed from UA (`navigator.userAgentData` when available).
6. **MV3 resilience:** service worker idles out after ~30 s — keep alive with debugger events + a `chrome.runtime.connect` heartbeat port from the offscreen document (every 20 s); persist session state (recordingId, T0, batchSeq, tabId) in `chrome.storage.session`; on SW restart during recording, resume. Uploads retry; never lose the recorded video blob (offscreen doc keeps it).
7. **Privacy:** respect `redactHeaders/redactQueryParams/captureInputValues`; never capture cookies/storage; show a clear "Recording this tab" indicator; do not record other tabs; skip `chrome://`, Web Store, and the Pangash viewer itself.

**Tiers:** **T1** = debugger events (console, network with bodies/timings, errors, navigation) + action recorder + device info + screenshot — first (Mon 7 Dec) → **T2** = + tab video on the same clock — **part of the Phase-1 goal, G3 (Tue 8 Dec)** → **T3** = audio, countdown, shortcuts, rolling buffer (extras; cut first). Cut order if behind: T3 → T2 → T1; never skip T1. Because video is part of the Phase-1 priority, T2 is not optional unless G4 is in jeopardy.

**Build/Docs:** `npm run build:extension` → `.output/chrome-mv3` + `npm run zip`; `apps/extension/README.md`: build (PowerShell: `npm run build:extension`), Load-unpacked steps with the exact folder path, configure, Windows notes (separate Chrome profile for demos), known limitations (infobar, 1 recording at a time, no iframe cross-origin guarantee). A test page `apps/extension/dev/test-app.html` (button that logs, fetches a 500, throws) for manual verification.

## Files you own
`apps/extension/**` only (+ `docs/env/03-extension.md`, `docs/handoffs/03-*.md`).

## Do NOT touch
Everything else. Need a capture-core change → handoff note to Track 02 (`docs/handoffs/03-to-02.md`). Need an API change → schema change request / handoff to 01.

## Done criteria
- **T1 (Mon 7 Dec):** load unpacked → configure → on a real SPA (e.g., the demo shop or any Next.js app) record 30–60 s → Stop → new tab opens the local recording (`http://localhost:3847/r/:id`) in the viewer with console, network (with JSON bodies and timings), actions, navigations, device info, plus a screenshot.
- **G3 / T2 (Tue 8 Dec) — Phase 1 core, extension source:** same with tab video playable and aligned to events (click a console error → video seeks to the right moment; verify with a page that logs on click, ±200 ms). 5-minute recording uploads successfully; SW survives a 3-minute idle recording; user-detached debugger finalizes gracefully.
- Redaction verified (Authorization/Cookie never present; password inputs masked; `?token=` params redacted).
- README + zip produced; Track 06 can include install steps in `docs/SETUP.md`.

## Order / dependencies
Start now: manifest/popup/options/offscreen video/upload/test app against the HTTP contract (use Track 01's mock ingest server or a local one). Swap in `capture-core` when Track 02 merges M1 (Fri 4 Dec). Needs G1 (Sat 5 Dec) for real end-to-end. No dependency on the viewer beyond opening `/r/:id`.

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

(The contract is committed at docs/EVENT_SCHEMA.md and packages/schema on main — read it before coding.)
