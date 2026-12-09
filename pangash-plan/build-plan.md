# Pangash — Build Plan (local-first, 100% free)

Version: 2 Dec 2026, rev. 3 (Asia/Dhaka). **Submit by Thu 17 Dec 2026**; Fri 18 Dec (deadline 1:00 PM BDT) is buffer only.
Supersedes the earlier Fly/R2/Neon/Vercel plan. Decisions from Gopaal: **everything 100% free — no paid tools, no card-required services** · **first goal: it all works fully locally on his Windows PC** (`C:\Users\Alif\Documents\pangash`, Cursor desktop; briefs are pasted into local Cursor agent chats) · **core = capture + record + replay** (everything Chrome DevTools shows + screen video, one clock, basic replay viewer, local share link) · **AI is the LAST optional item** · both capture sources (Docker sandbox + MV3 extension) write one schema · live co-debug stays stretch · no accounts · deploy for the required live URL is a **separate, last, optional phase** using only no-card free options.
Companion docs: `LOCAL_SETUP.md` (what to install, exact steps) · `EVENT_SCHEMA.md` (contract) · `agent-briefs/` (one prompt per track) · `gap-analysis.md` (why).

---

## 1. Product in one paragraph

Pangash is a Jam-style bug recorder for SJ developers. Record a tab with the **Chrome extension** (your real logged-in app) or drive a **sandboxed headless Chromium in a local Docker container** from the browser (interactive stream, isolated, resource-limited — the Category 8 story). Either way you get a **recording**: screen video plus everything DevTools shows — console, network (requests/responses/timings/bodies), user actions and navigation, errors, device info, screenshots — all on **one clock**, replayed in a Jam-like viewer and shared with an unguessable link. Then, on top: timestamped comments, a local MCP server so Cursor reads any recording, and extras (MCP browser control, screenshot annotation, Slack/GitHub push). AI summaries come last and only if time remains.

## 2. Architecture (core = everything runs on the PC)

```mermaid
flowchart LR
  subgraph PC["Gopaal's Windows PC"]
    subgraph Browser["Chrome / Edge"]
      EXT["Pangash extension (unpacked, MV3)<br/>chrome.debugger + tabCapture<br/>action recorder"]
      UI["Viewer + Sandbox page<br/>http://localhost:3847"]
    end
    subgraph Host["Node on host (npm run dev)"]
      WEB["Next.js web app :3847<br/>/api/v1 ingest+read · viewer<br/>/api/v1/blob (fs BlobStore)<br/>/api/mcp (HTTP MCP)"]
      MCPSTDIO["@pangash/mcp stdio bin"]
    end
    subgraph Docker["Docker Desktop (WSL2)"]
      PG[("Postgres 16<br/>:55432")]
      WRK["Sandbox worker container :8787<br/>headless Chromium + ffmpeg + CDP<br/>non-root · cap_drop ALL · mem/cpu/pids limits<br/>no host mounts · egress guard"]
    end
    DISK[("./data/blobs<br/>video · screenshots · bodies")]
    CURSOR["Cursor (MCP client)"]
  end
  EXT -- "events (JSON) + signed PUT (video/png)" --> WEB
  WRK -- "events + signed PUT via host.docker.internal:3847" --> WEB
  UI -- "REST" --> WEB
  UI <-- "WebSocket: JPEG frames ↓ / input ↑" --> WRK
  WEB -- "REST + WORKER_SECRET" --> WRK
  WEB <--> PG
  WEB <--> DISK
  CURSOR -- "stdio" --> MCPSTDIO --> WEB
  CURSOR -- "http://localhost:3847/api/mcp (Bearer)" --> WEB
```

**Optional last phase (deploy, Track 08)** keeps the same code and swaps adapters: Vercel Hobby hosts the web app; **Neon free** (Postgres) or Supabase free replaces the container DB; **Supabase Storage (S3-compatible)** replaces the filesystem; the worker keeps running **on the PC** and is exposed through a **Cloudflare quick tunnel** (`cloudflared`, no account) that registers its URL with the deployed app. See §7.

### Key design decisions
1. **Database = Postgres in Docker** (not SQLite). Docker is mandatory anyway for the worker, so Postgres adds only one compose service. Reasons against SQLite: (a) the optional deploy phase must be Postgres on Neon/Supabase — same dialect/JSONB/migrations means *zero* rewrite; (b) concurrent writers (worker + extension batches + viewer reads) without SQLite file-lock quirks on Windows; (c) `better-sqlite3` native builds are a classic Windows/Node-version pain (it already bit phase 3). The DB sits behind `createDb()` (`DB_DRIVER=pg|neon`).
2. **Blobs = plain filesystem behind a `BlobStore` interface** (`./data/blobs`). Signed URLs (HMAC) point at the web app's own `/api/v1/blob/...` route (streaming PUT, Range-capable GET) — and are **relative**, so each caller (browser, extension, worker container, MCP) resolves them against its own base URL. Same presign/complete flow as S3, so the `s3` driver (MinIO test profile, Supabase later) drops in without feature changes. No MinIO needed locally.
3. **Worker = one long-lived local container** (not Docker-in-Docker, no Docker socket mounted — mounting it would defeat the sandbox). Hardened in `compose`: non-root user, `cap_drop: ALL`, `no-new-privileges`, read-only rootfs + tmpfs, memory/CPU/PID limits, port bound to `127.0.0.1` only, no host volume mounts, egress guard (public internet only by default; local demo apps via an explicit allowlist). One session at a time (a hackathon-scale choice, documented).
4. **Web app runs on the host** (`npm run dev`, hot reload; Docker bind-mount file watching on Windows is slow). It listens on `0.0.0.0:3847` so the worker container can reach it at `host.docker.internal:3847` (Windows Firewall: allow on Private networks only; ingest is protected by `INGEST_KEY`).
5. **One shared capture library** (`@pangash/capture-core`): CDP→event normalizer, action recorder (page script), `EventSink`, `IngestClient`. Worker (chrome-remote-interface) and extension (`chrome.debugger`) are thin adapters.
6. **No accounts.** Capability links (`/r/{id}`, 143-bit random id), creator `editToken`, `INGEST_KEY` for writers, one `TEAM_PASSPHRASE` cookie for the library page, `MCP_TOKEN` for MCP.
7. **Schema-first + fixture mode.** `PANGASH_FIXTURE_MODE=1` serves a golden recording without Docker/Postgres, so viewer and MCP work never block on infrastructure.
8. **AI is quarantined.** `packages/ai` + `AiSummary` field + `AI_*` env exist only as the last optional item; nothing in core imports them. (The Actions tab shows plain-language descriptions of recorded actions — formatting, not generation.)

### What is free, and what was verified (2 Dec 2026)
| Piece | Cost / card | Notes |
| --- | --- | --- |
| Node.js, Git, VS Code/Cursor, Chrome | free | `winget` installs |
| **Docker Desktop** | **free for personal use, and for businesses with < 250 employees AND < $10 M revenue** | Needs **WSL2** (Win10 22H2 / Win11, virtualization on in BIOS, ≥ 8 GB RAM). If SJ Innovation exceeds those thresholds, use Rancher Desktop (free) or Podman Desktop instead — compose file is plain Docker Compose |
| Postgres, Chromium, ffmpeg | free | inside containers |
| **MCP / Cursor** | Cursor plan you already have | MCP itself is free |
| **Optional deploy:** Vercel Hobby | free, **no card** at sign-up, non-commercial use | Functions: 4.5 MB body cap, no WebSockets |
| Neon Free | free, **no card**, 1 GB/project, scale-to-zero | permanent plan |
| Supabase Free (Postgres + Storage) | free, **no card**, 500 MB DB / 1 GB storage / **50 MB max file** / project pauses after 1 week idle; Storage is S3-compatible with presigned URLs | fallback: Vercel Blob Hobby (1 GB, no card) |
| Cloudflare **quick tunnel** (`cloudflared tunnel --url …`) | free, **no account, no card**; WebSockets work; **SSE does not**; URL changes every start | named tunnels need a free account — not needed |
| Gemini API free tier / Groq free tier / **Ollama (local)** | no card (Gemini may ask phone verification) / no card / free | **AI stretch only** |
| ❌ Fly.io, Cloudflare R2, Render with DB, anything needing a card | excluded | |

## 3. Repo / monorepo layout (npm workspaces)

```
pangash/                                   (C:\Users\Alif\Documents\pangash)
├─ apps/
│  ├─ web/             Next.js 16 — viewer, API, blob route, MCP route                       (shared; see ownership)
│  │  └─ src/app/(viewer)/**                                                               → Track 04
│  │  └─ src/app/(capture)/sandbox/**, api/v1/sandbox/**, components/sandbox/**            → Track 02
│  │  └─ src/app/api/v1/{recordings,unlock,health,blob}/**, lib/server/**                  → Track 01
│  │  └─ src/app/api/mcp/**, api/v1/{integrations,sandbox-agent}/**, components/integrations/** → Track 05
│  │  └─ src/components/{viewer,comments,ui}/**                                            → Track 04
│  │  └─ src/components/annotation/**                                                      → Track 07 (stub by 01)
│  │  └─ src/app/api/v1/{ai,worker}/**, components/ai/**                                   → Track 05 (AI, last) / Track 08 (deploy, last)
│  ├─ worker/          Docker sandbox worker (Node 22 + Chromium + ffmpeg) + compose.yaml     → Track 02
│  ├─ extension/       MV3 (WXT + React), unpacked                                            → Track 03
│  └─ demo-shop/       tiny deliberately-buggy app for demos (port 4010)                      → Track 06
├─ packages/
│  ├─ schema/          @pangash/schema     types + zod + limits + redaction + fixtures        → Track 01 (read-only for others)
│  ├─ db/              @pangash/db         Drizzle + migrations; drivers pg | neon            → Track 01
│  ├─ storage/         @pangash/storage    BlobStore; drivers fs | s3                         → Track 01
│  ├─ capture-core/    @pangash/capture-core                                                  → Track 02
│  ├─ mcp/             @pangash/mcp        tool registry + stdio bin + HTTP handler           → Track 05
│  └─ ai/              @pangash/ai         LAST, optional                                     → Track 05
├─ scripts/            setup.mjs, doctor.mjs, ingest-smoke.mjs, mock-ingest-server.mjs …      → Track 01 (+06: dev-all, status)
├─ docs/               BUILD_PLAN.md, EVENT_SCHEMA.md, SETUP.md, ARCHITECTURE.md, ISOLATION.md, SUBMISSION.md, handoffs/, env/  → 06 (+ tracks' own notes)
├─ e2e/ (Playwright, local)                                                                   → Track 06
├─ infra/deploy/       optional deploy runbooks + scripts                                    → Track 08
├─ data/               (gitignored) blobs/                                                    runtime
├─ docker-compose.yml  postgres (+ optional minio profile) + `include: apps/worker/compose.yaml` → Track 01 / Track 02
├─ LOCAL_SETUP.md, .env.example, .gitattributes, .editorconfig, package.json, tsconfig.base.json → Track 01
```
**Conflict rules:** a track edits only paths it owns; shared root files belong to Track 01 (others use handoff notes `docs/handoffs/NN-to-MM.md`); one branch per track (`track/NN-name`), small PRs, rebase daily; schema changes via `docs/SCHEMA_CHANGE_REQUESTS.md`. Legacy phase 1–3 code (SQLite, per-session Docker spawning, old pages, old stdio MCP) is removed after tag `v0-phase3`.

## 4. First: merge existing phase branches into `main`

`main` = `76c46ea` (Phase 0). The other GitHub branches are **one linear chain on top**:
`76c46ea → ef67332 (phase-1) → a4f8baf (phase-2) → 634cff7 → 048750e (phase-3-mcp, newest, 1 Dec 15:56 BDT)`. Fast-forward only; **the local PC may be ahead** (he continued locally), so check first. PowerShell, in `C:\Users\Alif\Documents\pangash`:

```powershell
git status                                      # must be clean (commit or stash first)
git fetch --all --prune
git log --oneline --graph --all -n 15           # confirm the chain; note commits that exist only locally
# If local has commits not on origin, safety-push them first:
git push origin "HEAD:refs/heads/local-snapshot-$(Get-Date -Format yyyyMMdd)"
git checkout main
git merge --ff-only origin/cursor/pangash-phase-3-mcp     # or your local branch if it is ahead AND descends from phase-3
git tag -a v0-phase3 -m "Legacy single-sandbox build (phases 0-3) before Pangash v1 restructure"
git push origin main v0-phase3
```
If `--ff-only` fails: STOP, inspect (`git log main..origin/cursor/pangash-phase-3-mcp`, and the reverse), never force-push or reset; use a normal merge only after understanding the divergence. Also run once: `git config core.autocrlf input` and `git config core.longpaths true` (Windows). Old branches can stay. The stub repo `pangash-app` is Gopaal's to delete. Hackathon needs the code on the **company GitHub account**: push/mirror `main` there at the end (`git remote add company <url>; git push company main --tags`) — Track 06 documents it.

## 5. Phase plan (dates BDT; "done" = demonstrable on localhost and merged to `main`)

Gates: **G0** schema + fixtures + fixture-mode API + compose/Postgres + `npm run setup` on `main` · **M1** capture-core v0 · **G1** local ingest/read API with Postgres + fs blobs · **G2** sandbox recording in viewer · **G3** extension recording in viewer · **G4 = PHASE 1 COMPLETE** (capture + record + basic replay + local share link, both sources, all data on one clock) · **G5** local MCP reads a recording in Cursor · **G6** extras · **G7** hardening/docs/demo done · **G8** (optional) live URL · **G9** (optional, last) AI.

| Phase | Dates | Tracks | Goal | Done criteria |
| --- | --- | --- | --- | --- |
| **P0 — Merge, contract, local env** | Wed 2 – Thu 3 Dec | 01, Gopaal | ff-merge → `main`, tag; schema package; golden fixture; fixture-mode API; compose with Postgres; `npm run setup`/`doctor` (Windows-proof); Gopaal installs tools (`LOCAL_SETUP.md`) | **G0**: on a clean checkout in PowerShell: `npm run setup; npm run dev:fixture` then `curl.exe http://localhost:3847/api/v1/recordings/goldenSandbox0000000001` returns the Recording; `docker compose up -d postgres` healthy |
| **P1 — CAPTURE + RECORD + BASIC REPLAY + LOCAL SHARE (the priority)** | Thu 3 – Thu 10 Dec | 01, 02, 03, 04, 06 | Capture **everything DevTools shows** + screen video on one clock from both sources; store it; replay it in a basic viewer; copy a local share link | **M1** (Fri 4): capture-core v0. **G1** (Sat 5): ingest+read on Postgres+fs, `ingest-smoke` passes. **G2** (Mon 7): `/sandbox` → drive a real site in the container → Stop → `/r/:id` with MP4 + console + network (bodies/timings) + actions + navigation + errors + device + resource samples aligned ±200 ms. **G3** (Tue 8): unpacked extension records a real tab the same way (T1 minimum). **G4** (Thu 10): both sources verified with the clock-alignment test page; basic viewer (video + synced Console/Network/Actions/Info tabs, click-to-seek, errors/failed-request markers) at `/r/:id`; **Copy link** works (`http://localhost:3847/r/{id}`; opens in another browser profile on the PC) |
| **P2 — Viewer depth, comments, library, local MCP** | Mon 7 – Fri 11 Dec | 04, 05, 01 | Full-fidelity viewer; timestamped comments; library; MCP on localhost | Network detail drawer (headers/payload/response/timing), filters, follow-playhead, cURL copy; comments (display name); `/library` behind `TEAM_PASSPHRASE`. **G5** (Fri 11): Cursor on Gopaal's PC (stdio **and** `http://localhost:3847/api/mcp`) reads a recording by link and explains the failure |
| **P3 — Extras (non-AI)** | Thu 10 – Mon 14 Dec | 05, 07, 02 | MCP browser-control tools; screenshot annotation; Slack/GitHub push (optional, free webhook/PAT); deterministic "Copy as Markdown" evidence digest | **G6** (Mon 14): each extra works locally or is cut per §6 |
| **P4 — Harden, verify, document, demo** | Fri 11 – Wed 16 Dec | all, 06 lead | Sandbox limits/egress proofs, redaction tests, error states, e2e smoke, docs, architecture overview, demo script; **demo video recorded Wed 16** | **G7** (Tue 15): `docs/VERIFICATION.md` green; cold-start from a fresh clone (`LOCAL_SETUP.md` followed literally) works; **code freeze Wed 16 Dec 18:00** |
| **P5 — OPTIONAL, separate: live URL deploy** | Mon 14 – Wed 16 Dec (accounts can be created earlier; 2-day timebox) | 08 | Vercel Hobby + Neon + Supabase Storage + quick-tunnel worker, **no card anywhere**; only starts after **G4 and G5** | **G8**: a public https URL where `/r/:id` seeded recordings replay and the extension can upload; sandbox page works while the PC + tunnel are up; deploy mode verified on the production URL. Core never depends on this phase |
| **P6 — OPTIONAL, LAST: AI (stretch)** | only after G7, Tue 15 – Wed 16 Dec | 05 | Ollama (local) / Gemini / Groq free tiers as pluggable providers; summary + title + AI repro steps; off by default | **G9**: flag `AI_PROVIDER=ollama` → summary card appears; with `AI_PROVIDER=none` the product is unchanged. Dropped first if anything is behind |

**Submission:** Thu 17 Dec — repo on company GitHub, live URL (from P5; see fallbacks in §6), demo video, architecture overview, setup docs. Fri 18 morning = verify only.
Stretch (below everything, only if all green by Tue 15 Dec noon): **live co-debug** (viewer follows an in-progress recording by polling `events?after=seq`; read-only second WS viewer on the same sandbox stream).

## 6. Cut line (if behind) — drop in this order

**Never drop (core):** schema/ingest/read API · sandbox capture with video · extension capture (at least T1) · everything-on-one-clock verification · basic replay viewer · local share link · local MCP read tools (stdio + HTTP) · docs + architecture overview + demo video.

1. **Live co-debug** (already stretch).
2. **AI (P6) — all of it** (Ollama, Gemini/Groq, summaries, AI repro steps). Zero impact on core.
3. **Slack/GitHub push** (keep deterministic "Copy as Markdown").
4. **Screenshot annotation** (plain screenshots stay).
5. **MCP browser-control tools** (read-only MCP remains).
6. **Deploy sandbox support** — downgrade P5 to **D1**: Vercel + Neon + Supabase Storage with recordings uploaded by the extension/seed script (no sandbox in prod; demo the sandbox from localhost in the video). If even D1 is cut, the submission lacks the **required live URL** — keep at least D1 (≈ half a day of work, decided at the Tue 15 checkpoint).
7. Extension polish: T3 (audio/countdown/shortcuts) → T2 (video) → T1 (events + screenshot).
Decision checkpoints: **Sat 5 Dec** (G1?), **Thu 10 Dec** (G4 = priority goal reached? if not, freeze P3/P5/P6 plans), **Fri 11 Dec** (G5), **Tue 15 Dec** (G7; start/finish deploy; AI go/no-go).

## 7. Optional deploy phase — design (Track 08, last, separate)

Goal: satisfy "live application URL" with **no card**. Components and card status verified 2 Dec 2026 (§2 table). Architecture:
- **Web + API + viewer + MCP:** Vercel Hobby (no card; personal/non-commercial use — fine for an internal hackathon, mention it).
- **DB:** Neon Free (`DB_DRIVER=neon`, HTTP driver) — or Supabase Postgres.
- **Blobs:** Supabase Storage via the **S3 driver** (presigned PUT/GET, SigV4) — enable "S3 connection" in Storage settings, private bucket. Limits: **50 MB per file, 1 GB total** → in deploy mode `LIMITS.deployMaxVideoBytes = 45 MB` (worker/extension lower video bitrate to ~1.2 Mbps and cap duration ≈ 5 min; viewer shows a notice). Supabase pauses after a week idle — ping it before judging. (Fallback blob store: Vercel Blob Hobby.)
- **Sandbox worker:** keeps running **on Gopaal's PC** (Docker). Exposed with **`cloudflared tunnel --url http://localhost:8787`** (quick tunnel, no account, WebSockets OK; the hostname changes on each start). The worker **self-registers** its tunnel URL with the deployed web app (`POST /api/v1/worker/register`, `WORKER_SECRET`, stored in DB) so no redeploy is needed. The worker uses `WEB_URL_INTERNAL=<vercel url>` and uploads to Supabase through presigned URLs. **No SSE anywhere** (quick tunnels buffer GET streams) — we only use WebSocket + POST/GET JSON.
- **Extension:** points to the Vercel URL via its options page.
- **Caveats to state honestly in docs:** sandbox availability = PC on + tunnel up; Hobby plan caps; Neon 1 GB; Supabase 1 GB. Judges can always replay recordings (stored in Neon/Supabase) even when the PC is off.
- **Fallback levels:** **D1** (viewer + API + uploads, no sandbox in prod) → **D2** (+ tunnel sandbox) → **D3** (+ MCP over the public URL).

## 8. Windows specifics (every track)

- **Shell:** PowerShell commands in docs (`Copy-Item`, `Get-NetTCPConnection`, `Invoke-RestMethod`, **`curl.exe`** not `curl`, which is an alias in Windows PowerShell 5.1). Prefer PowerShell 7 (`winget install Microsoft.PowerShell`).
- **Scripts:** only Node `.mjs` scripts and plain npm scripts; use `cross-env` for env vars in npm scripts; no `rm -rf`, `export`, `&&`-chains that assume bash features, `$VAR`, `/dev/null`; path handling via `node:path`/`pathToFileURL`; never hard-code `/` roots; never rely on symlinks.
- **Line endings:** `.gitattributes`: `* text=auto eol=lf`, `*.{bat,cmd,ps1} eol=crlf`; `.editorconfig` `end_of_line = lf`; Prettier `endOfLine: "lf"`; run `git config core.autocrlf input`. Dockerfiles, `entrypoint.sh`, `*.yml` MUST be LF or containers die with `exec format error` / `$'\r': command not found`.
- **Paths:** repo path has no spaces (good); keep `core.longpaths=true`; Docker bind mounts only where needed (none for the worker) to avoid slow/permission-prone Windows mounts; `data/` is created by `npm run setup`.
- **Docker Desktop + WSL2:** `wsl --install` / `wsl --update` (admin, reboot), virtualization enabled in BIOS, "Use WSL 2 based engine"; optional `%UserProfile%\.wslconfig` (`[wsl2] memory=6GB processors=4`) to cap RAM; `host.docker.internal` works out of the box; container → host connections may need the host service bound to `0.0.0.0` and a Windows Defender Firewall allow rule (Private) — `doctor` checks this.
- **Ports:** web 3847, worker 8787 (container 8080, bound to 127.0.0.1), Postgres 55432 (container 5432; avoids clashing with an installed Postgres), demo shop 4010, MinIO test profile 9000/9001. `doctor` reports conflicts via `Get-NetTCPConnection`.
- **Chrome extension:** `chrome://extensions` → Developer mode → Load unpacked → `apps\extension\.output\chrome-mv3`; the `chrome.debugger` infobar is expected. Use a separate Chrome profile for demos.
- **Antivirus/Defender:** if `npm install` or Docker is slow, exclude `C:\Users\Alif\Documents\pangash\node_modules` and the Docker data dir (optional).
- **Cursor MCP config on Windows:** `%USERPROFILE%\.cursor\mcp.json` (or project `.cursor\mcp.json`), use forward slashes or escaped backslashes in `args`.

## 9. Parallelism & kickoff order

See `agent-briefs/README.md`. **Track 01 first** (merge + schema + local infra; ≈ half a day to G0). After G0: **02, 03, 04, 06 in parallel** (P1 priority), **05** starts with MCP read tools (P2). **07** ≈ Thu 10 Dec. **08** only after G4 and G5 (accounts can be created any time, no card). **AI = last block of Track 05**, only after G7. Running 4–5 local Cursor agents in parallel on one PC is heavy: each works in its **own git worktree** (`git worktree add ..\pangash-wt-02 -b track/02-sandbox-worker main`) so branches/`node_modules` do not collide (documented in `_shared.md`); shared Docker services (Postgres, worker) are used by all.

## 10. Risks & mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Docker Desktop licence/WSL2 problems | No sandbox | `doctor` script; Rancher/Podman fallback; fixture mode + extension still work without Docker (Postgres can also be a local Windows install via `DATABASE_URL`) |
| Container ↔ host networking on Windows | Worker can't upload | `host.docker.internal` + `0.0.0.0` bind + firewall rule; `doctor` test; relative signed URLs resolved per caller |
| Chromium + ffmpeg CPU in WSL2 → choppy video | Poor demo | 15 fps JPEG screencast, 1280×720 cap, ffmpeg `ultrafast`, `.wslconfig` CPU/RAM; measure Dec 7 |
| `chrome.debugger` infobar + MV3 service-worker lifetime | Extension flakiness | Keep-alive via debugger events + offscreen heartbeat; persisted state; tiers T1→T3 |
| 5 agents on one PC (CPU/RAM, file locks, `npm install` collisions) | Slowness, corruption | Separate worktrees, one `npm install` at a time (documented), shared Postgres/worker, stagger heavy builds |
| Parallel agents collide | Rework | Directory ownership, schema contract, daily rebase, small PRs, handoff notes |
| Deploy phase constraints (50 MB files, tunnel URL churn, Hobby non-commercial) | Weak live demo | Self-registering worker, bitrate/duration caps, D1/D2/D3 levels; honest docs |
| AGPL contamination | Legal | Crikket/Jam are design references only; no code copied |

## 11. Assumptions I made (veto any)
1. `TEAM_PASSPHRASE` cookie gates the library; recordings stay open to anyone with the link.
2. Extension distributed unpacked only; pre-configured for localhost by `npm run setup`.
3. MP4/H.264 from the worker, WebM from the extension; sandbox sessions ≤ 5 min, extension ≤ 10 min.
4. Web app on the host, not in a container (hot reload); `npm run stack:up` (full containerised stack) is a later nice-to-have for the cold-start test.
5. SJ Innovation qualifies for free Docker Desktop (< 250 employees and < $10 M revenue); otherwise Rancher Desktop.
6. Deploy phase (P5) is required for the *submission* even though it is optional for the *product*; it starts only after G4/G5.
