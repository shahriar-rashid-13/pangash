# TRACK 05 — Local MCP (read tools, then control tools), Slack/GitHub push, "Copy as Markdown" — and, LAST and optional, AI
Branch: `track/05-mcp-integrations` (worktree `..\pangash-wt-05`). Read `_shared.md` first (local-first, free-only, Windows). Start when G0 lands (tools against fixture-mode API). **Order of work: (1) MCP read tools + Cursor setup (core, G5 by Fri 11 Dec) → (2) Copy-as-Markdown + MCP browser-control tools (Dec 11–14, needs Track 02's `/actions`) → (3) Slack/GitHub push (Dec 12–14, optional, free) → (4) AI stretch (ONLY after G7 ≈ Tue 15 Dec, off by default).** Items 3–4 are cut first (build plan §6: AI is dropped before anything else). **Do not write, stub or import any AI code until step 4.**

## Mission
Make Cursor (or any MCP client) read Pangash recordings by link — like Jam's MCP — running entirely on Gopaal's PC with no paid service.

## Part 1 — `@pangash/mcp` + local transports (core, G5)
- `packages/mcp`: a **tool registry** (`tools.ts`: name, description, zod input schema, handler) depending only on a small `PangashClient` (typed fetch wrapper over the read API; base URL + optional token). Two front-ends over the same registry:
  - **stdio bin** `pangash-mcp` (the primary local path): reads `PANGASH_URL` (default `http://localhost:3847`) and `PANGASH_TOKEN` (= `MCP_TOKEN`); must run on Windows via `node <path>\packages\mcp\dist\bin.js` and via `npx tsx`. Ship a `build:mcp` script so a plain `node` path works without tsx.
  - **local HTTP**: `createMcpHandler(client)` for `apps/web/src/app/api/mcp/route.ts` using `@modelcontextprotocol/sdk` **Streamable HTTP, stateless** (new server+transport per request). `GET/POST/DELETE`, Bearer `MCP_TOKEN` (constant-time), CORS for MCP clients, JSON-RPC errors, no sessions. Reads call the app's own read API internally (capability-based, no cookies).
- **Accept links or ids everywhere:** every tool takes `recording` = `http://localhost:3847/r/{id}` (or any `/r/{id}` URL, incl. a deployed one) or a bare id.
- **Tools (mirror Jam MCP's shape):**
  - `get_recording` — snapshot: title, status, who/what/when, page URL, device, counts, duration, a **time-ordered timeline digest** (≤ 40 lines citing event `seq`s: errors, failed requests, navigations, key actions; deterministic, no AI) and hints for the next tool.
  - `get_console_logs` — filters `level[]`, `search`, `limit`, `after` (seq cursor).
  - `get_network_requests` — compact one-line rows (`#seq t method status host+path dur size [graphql op] [ERR]`), filters `status` (`4xx`,`5xx`,`failed`), `host`, `method`, `contentType`, `search`, `limit`, `after`, `bodies: "errors"|"all"|"none"` (default errors → request+response bodies, ≤ 4 KB each, failed requests only), `format: "text"|"json"`.
  - `get_network_request_body` — full body for `seq` (+ which, byte range).
  - `get_user_events` — plain-language action/navigation steps with timestamps.
  - `get_events` — merged timeline with per-type filters, `tFrom/tTo`, `after`.
  - `get_metadata` — `Recording.metadata` + device/sandbox info.
  - `get_screenshots` — screenshot assets as MCP **image content** (annotated `rendered` version if present; base64 fetched from the signed relative URL resolved against `PANGASH_URL`; ≤ 1.5 MB each, downscale if needed) + text metadata.
  - `get_frames` — video frames at timestamps/overview grid via worker `POST /v1/frames` (Track 02, extras). Until then a clear "not available" error. Never required for the demo.
  - `list_recordings` — recent recordings (needs `MCP_TOKEN`; uses INGEST_KEY server-side).
- Output design: **agents read text** — concise, cite `seq`s, cap every response at ~12k tokens with "truncated — call again with after=…" hints.
- Docs (`packages/mcp/README.md`) with **Windows Cursor configs** — project-level `.cursor\mcp.json` or global `%USERPROFILE%\.cursor\mcp.json`:
  ```json
  { "mcpServers": {
      "pangash": { "command": "node", "args": ["C:/Users/Alif/Documents/pangash/packages/mcp/dist/bin.js"],
                   "env": { "PANGASH_URL": "http://localhost:3847", "PANGASH_TOKEN": "<MCP_TOKEN from .env>" } },
      "pangash-http": { "url": "http://localhost:3847/api/mcp", "headers": { "Authorization": "Bearer <MCP_TOKEN>" } } } }
  ```
  (forward slashes in `args`; restart Cursor / toggle the server in Settings → MCP; tool list should show). Include a **demo prompt**: "Here is a Pangash recording: http://localhost:3847/r/… — find why Place order does nothing and propose a fix."
- Tests: tool handlers against the fixture (vitest), pagination, link parsing, truncation, auth, a protocol-level test with the MCP SDK client against the HTTP handler and against the stdio bin (spawn it; Windows-safe).

## Part 2 — "Copy as Markdown" + MCP browser-control tools (extras; needs worker `/actions` from Track 02)
- **`Copy as Markdown` evidence digest** (build first; deterministic, no AI): title, link, page URL, device line, numbered steps (from actions/navigation), top console errors and failed requests with `seq`s, resource peaks. Pure function `buildMarkdown(recording, events)` in `packages/mcp` or a shared lib you own, unit-tested; wired into `components/integrations/IntegrationsMenu.tsx` (replace Track 01's stub, keep props). It is also the fallback if Slack/GitHub are cut.
- **Control tools** (call the web app's server-side proxy → worker REST with `WORKER_SECRET`; never expose that secret to MCP clients): `sandbox_start {url, viewport?, title?}` → `{sessionId, recordingUrl, …}`, `sandbox_snapshot`, `sandbox_navigate`, `sandbox_click {selector|text|x,y}`, `sandbox_type {selector, text, submit?}`, `sandbox_press`, `sandbox_scroll`, `sandbox_wait`, `sandbox_screenshot` (MCP image), `sandbox_stop {sessionId}` → recording link. Guards: 1 session, 5 min cap, http(s) only, rate limit, every action logged `actor:"agent"`, **no JS-eval tool** (documented deliberate choice). Web-side proxy routes under `apps/web/src/app/api/v1/sandbox-agent/**` (yours; don't edit Track 02's `api/v1/sandbox/**`). Tests with a mocked worker.
- Demo: Cursor opens the demo shop in the sandbox, reproduces the bug, then reads the recording it just produced via `get_recording`.

## Part 3 — Slack + GitHub push (extra, optional, free; Dec 12–14)
- `POST /api/v1/integrations/slack` (edit token or library cookie): posts to `SLACK_WEBHOOK_URL` (a **free Slack Incoming Webhook** the owner creates — optional) a Block Kit message: title, link, top 3 console errors + failed requests, device line, screenshot link if public. **Caveat to document:** a `localhost` link is only clickable on Gopaal's PC; with the deploy phase (Track 08) use `PUBLIC_WEB_URL`. Hand-built with `fetch`.
- `POST /api/v1/integrations/github` (same auth): creates an issue via GitHub REST using `GITHUB_TOKEN` (free **fine-grained personal access token**, Issues: read/write on one repo) and `GITHUB_REPO` (allow-list `GITHUB_ALLOWED_REPOS`; validate `owner/name`); Markdown body from `buildMarkdown`. Returns the issue URL.
- `GET /api/v1/integrations/status`; the menu shows only the configured integrations (+ "Copy as Markdown" always). Never log tokens; 502 with a clear message on upstream failure; unit-test the Markdown/Block Kit builders. **These make network calls to Slack/GitHub only when the user clicks — nothing is sent automatically.**

## Part 4 — AI stretch (LAST; start only after G7, Tue 15 Dec, and only if everything else is green) 
Everything here is optional and **off by default (`AI_PROVIDER=none`)**; with it off the product must be byte-for-byte unchanged. Free options only:
- `packages/ai`: provider-agnostic `generateSummary(recording, events)` with adapters via `AI_PROVIDER`: **`ollama`** (local, preferred: `AI_BASE_URL=http://localhost:11434`, model e.g. `qwen2.5:7b`/`llama3.2:3b`; Windows: `winget install Ollama.Ollama`, `ollama pull <model>`; mind RAM/VRAM and that Docker containers are not involved), `gemini` / `groq` (free-tier API keys, **no card**; keys only in `.env`), `openai-compatible` (`AI_BASE_URL`+`AI_API_KEY`). Use `fetch` only. Build a token-budgeted digest (≤ ~6k tokens, cite `seq`s), request strict JSON matching the reserved `AiSummary` type (title, summary, severity, repro steps with `t`/`eventSeq`, suspectedCause, evidenceSeqs), validate with zod, 1 retry, **deterministic fallback** (first error + first failed request + steps from actions) when the provider is missing/unreachable/times out (local models are slow: 60 s timeout, async job).
- `apps/web/src/app/api/v1/ai/recordings/[id]/summarize/route.ts` (INGEST_KEY or edit token; idempotent; writes `recordings.ai`; `?force=1` to regenerate) triggered **manually from a button** (not from finalize — Track 01 has no hook), `components/ai/AiSummaryCard.tsx` shown in the viewer Info tab only when `AI_PROVIDER != none` (coordinate the one-line mount via `docs/handoffs/05-to-04.md`), "Generated by AI — verify" label.
- If time runs out: delete nothing, simply leave it unmerged. It is the first thing cut.

## Files you own
`packages/mcp/**`, `packages/ai/**` (step 4 only), `apps/web/src/app/api/mcp/**`, `apps/web/src/app/api/v1/{integrations,sandbox-agent}/**`, `apps/web/src/app/api/v1/ai/**` (step 4 only), `apps/web/src/components/{integrations,ai}/**`, `docs/env/05-mcp-integrations.md`, `docs/handoffs/05-*.md`.

## Do NOT touch
`packages/schema|db|storage|capture-core`, other `api/v1/*` routes, viewer/sandbox UI, worker, extension, CI/infra. Need a DB helper or schema field → handoff/schema change request to Track 01.

## Done criteria
- **G5 (Fri 11 Dec):** with live local data (or `PANGASH_FIXTURE_MODE=1`), Cursor on this PC configured with **both** the stdio entry and the HTTP entry, given the golden recording link, calls `get_recording` → `get_network_requests status=5xx` → `get_console_logs level=error` and correctly explains: *`POST /api/orders` 500 `coupon_service_unavailable` after clicking Place order; uncaught TypeError at checkout.js:88*. Protocol tests + tool tests green; README + Windows `mcp.json` committed; responses bounded.
- **Extras:** Copy as Markdown works; control tools drive a real session and return a recording link; Slack message / GitHub issue created from a real recording when configured.
- **AI (optional, last):** with Ollama running, the summary card appears on a real recording; with `AI_PROVIDER=none` nothing AI is visible.

## Order / dependencies
Part 1 from G0 (fixture mode), switch to the live API at G1. Part 2 control tools need Track 02's `/v1/sessions/:id/actions` (Dec 11+; `docs/handoffs/05-to-02.md`). Part 3 needs `SLACK_WEBHOOK_URL`/`GITHUB_TOKEN` only if Gopaal wants them (free; optional). Part 4 only after G7. Keep the props of `IntegrationsMenu` stable for Track 04.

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
