# TRACK 07 — Screenshot annotation (extra; wave 2)
Branch: `track/07-annotation` (worktree `..\pangash-wt-07`). Read `_shared.md` first (local-first, free-only, Windows). **Do not start before ~Fri 11 Dec** (after the viewer shell from Track 04 and screenshot assets from Tracks 02/03 are on `main`). This is an "extra": it is cut **fourth** if the project is behind (see build plan §6). If cut, nothing else may depend on it (the viewer shows plain screenshots via Track 01's stub).

## Mission
Jam-style screenshot annotation: after capturing a screenshot (extension or sandbox), the creator can mark it up (arrows, boxes, text, highlight, freehand, **blur redaction**), and viewers see annotations; a flattened image is produced for Slack/GitHub/MCP.

## Scope
- `components/annotation/` — replace Track 01's stub, **keeping its exported names/props** (`AnnotationLayer({ screenshot, editable, onChange })`, `AnnotationToolbarButton`): 
  - `AnnotationLayer` renders `AnnotationDoc.shapes` (normalized coords, EVENT_SCHEMA.md) as an SVG overlay over the screenshot image, resolution independent, with zoom/pan sync to the viewer's image viewer.
  - `AnnotationEditor` (when `editable`, i.e., an edit token exists in sessionStorage): toolbar (select/move/resize, arrow, rectangle, ellipse, text, pen, highlight, **blur**, color picker (6 colours), stroke width, undo/redo, delete, clear), keyboard shortcuts, touch support, snapping nothing fancy. Pure SVG/Canvas — no heavy lib (Konva only if it saves real time).
  - Save: debounce 800 ms → `PUT /api/v1/recordings/:id/screenshots/:screenshotId/annotations {revision, shapes}` (409 on stale revision → refetch + merge/notify). Header `x-edit-token`.
  - **Flatten:** "Save & finish" renders original + shapes to a canvas (blur = pixelate, `Burn in redactions` option replaces the original asset when any blur exists — warn the user it is irreversible), uploads PNG via the asset API (`screenshot-rendered`, `completeAsset`) using the **web-side client** (`apps/web/src/lib/client/` belongs to Track 04: use its API client; if an asset-upload helper is missing, create `apps/web/src/lib/annotation/upload.ts` yourself that uses `fetch` with the edit token).
  - Optional (T2): crop tool; "Annotate this frame" button for video recordings (captures the current video frame to a `frame` screenshot at playhead `t` and opens the editor).
- Entry points: viewer shows `AnnotationToolbarButton` when creator mode; the extension opens `/r/{id}#edit=...&annotate=1` after a screenshot capture → editor opens automatically (read that param in `AnnotationLayer`'s host? — it is a prop-less feature: implement inside `AnnotationLayer` via `useSearchParams`/hash so Track 04 doesn't need to change anything).
- Tests: shape math (normalized↔pixel), hit-testing, undo/redo, flatten output dimensions, pixelation, revision conflict handling.

## Files you own
`apps/web/src/components/annotation/**`, `apps/web/src/lib/annotation/**`, `docs/env/07-*.md`, `docs/handoffs/07-*.md`.

## Do NOT touch
Everything else (viewer pages, API routes, schema). Missing API behaviour → handoff to 01; missing props/slots in the viewer → handoff to 04.

## Done criteria
- On a real screenshot recording (extension or sandbox): draw arrow+box+text+blur, reload → annotations persist; another browser (read-only) sees them; "Save & finish" produces `rendered` PNG that appears in `get_screenshots` (MCP) and in Slack/GitHub messages (Track 05) when present; stale-revision conflict handled; works with mouse + touch; unit tests green.
- By Mon 14 Dec latest, or cut.

## Order / dependencies
Starts ≈ Fri 11 Dec. Needs: viewer image viewer slot (04), annotations API + asset API (01, G1), screenshots from 02/03. Nothing downstream depends on you.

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
