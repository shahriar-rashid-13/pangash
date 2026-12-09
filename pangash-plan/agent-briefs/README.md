# Pangash agent briefs (local-first, 100% free, Windows)

One ready-to-paste **local Cursor agent** prompt per track. Paste the file from `paste/` (or `paste-lite/` after G0) into a new Agent chat in Cursor opened on the matching **git worktree** (see below). Regenerate with `node agent-briefs/build-paste.mjs` (PowerShell-friendly) or `./build-paste.sh` (bash) after editing any brief or the schema.

**Priority order (Gopaal, 2 Dec):** Phase 1 = capture + record everything DevTools shows (console, network incl. bodies/timings, actions/navigation, errors, device info) + screen video on one clock → basic replay viewer → local share link. Then comments/library/MCP, then extras, then the optional live-URL deploy. **AI (Ollama, summaries, AI repro steps) is the very last optional item** (end of Track 05) and is not in any core brief.

| # | Track | Branch / worktree | Owns | Starts |
| --- | --- | --- | --- | --- |
| 01 | Foundation: merge, schema, local infra (Postgres + fs blobs), ingest/read API, setup/doctor | `track/01-foundation` (main checkout) | `packages/{schema,db,storage}`, `api/v1/{recordings,unlock,health,blob}`, root config, compose, `scripts/{setup,doctor}` | **NOW** (critical path) |
| 02 | `capture-core` + sandbox worker (local container) + `/sandbox` page | `track/02-sandbox-worker` · `..\pangash-wt-02` | `apps/worker`, `packages/capture-core`, `(capture)`, `api/v1/sandbox` | after G0 (may code now) |
| 03 | Chrome extension (MV3, unpacked) | `track/03-extension` · `..\pangash-wt-03` | `apps/extension` | after G0; needs 02's capture-core v0 (Fri 4 Dec) |
| 04 | Viewer (basic replay first) + comments + library | `track/04-viewer` · `..\pangash-wt-04` | `(viewer)`, `components/{viewer,comments,ui}` | after G0 |
| 05 | Local MCP → Copy-as-Markdown / control tools → Slack/GitHub → **AI last** | `track/05-mcp-integrations` · `..\pangash-wt-05` | `packages/{mcp,ai}`, `api/mcp`, `api/v1/{integrations,sandbox-agent,ai}` | after G0 (read tools first) |
| 06 | Demo shop, dev scripts, CI, e2e, verification, docs, demo, submission pack | `track/06-docs-ci` · `..\pangash-wt-06` | `.github`, `e2e`, `docs/*`, `apps/demo-shop` | after G0 (burst 1), again Dec 11+ |
| 07 | Screenshot annotation (extra) | `track/07-annotation` · `..\pangash-wt-07` | `components/annotation` | ~Fri 11 Dec |
| 08 | **OPTIONAL, LAST:** free no-card deploy (Vercel Hobby + Neon + Supabase Storage + quick-tunnel worker) | `track/08-deploy` · `..\pangash-wt-08` | `infra/deploy`, `api/v1/worker`, `scripts/{tunnel,deploy-check}` | only after G4 + G5 (≈ Mon 14 Dec), 2-day timebox |

## Kickoff order
1. **Now (Wed 2 Dec):** Gopaal installs the tools in `LOCAL_SETUP.md` (§1–2; all free; Docker Desktop + WSL2 may need a reboot) while **Track 01 runs alone** — ff-merge → schema/fixtures/fixture mode/compose/setup/doctor on `main` (**G0**, Thu 3 Dec). Paste `paste/01-*.md` (self-contained).
2. **When G0 lands** (`docs/handoffs/01-status.md`): create worktrees and start **02, 03, 04, 06** (Phase 1 priority) — they work against the contract, golden fixture and `scripts/mock-ingest-server.mjs`, so none waits for real infrastructure. Start **05** at the same time if you have capacity (its read tools are small); otherwise right after G1.
   ```powershell
   cd C:\Users\Alif\Documents\pangash
   git worktree add ..\pangash-wt-02 -b track/02-sandbox-worker main     # repeat per track: 03, 04, 05, 06
   cd ..\pangash-wt-02; npm install                                    # one agent at a time
   cursor .                                                              # new window per worktree; paste the brief into an Agent chat
   ```
   Running 4–5 agents at once is heavy on RAM/CPU; if the PC struggles, run 02+04 first, then 03, then 05/06.
3. **Soft dependencies:** 03 ← 02's capture-core v0 (Fri 4 Dec); real end-to-end ← 01's G1 (Sat 5 Dec); 05 control tools ← 02's `/actions` (Dec 11+); 07 ← 04's viewer shell (Dec 11+); **08 ← G4 and G5**.
4. **Gates/checkpoints** (orchestrator reads `docs/handoffs/NN-status.md`): **G0** Thu 3 · **M1** Fri 4 · **G1** Sat 5 (checkpoint) · **G2** sandbox recording replays, Mon 7 · **G3** extension recording replays, Tue 8 · **G4 = Phase 1 complete**, Thu 10 (checkpoint) · **G5** MCP in Cursor, Fri 11 (checkpoint) · **G6** extras, Mon 14 · **G7** verified + cold-start, Tue 15 (checkpoint; AI/deploy go/no-go) · code freeze Wed 16 Dec 18:00 · submit Thu 17.

Rules every agent follows are in `_shared.md` (worktrees, own your directories, schema is read-only, local-first/free-only, Windows rules, no Crikket/Jam code, no secrets).

## Which file to paste
- `paste/NN-*.md` (~60–78 KB: brief + shared rules + full schema) — **use for Track 01 and any track started before G0.**
- `paste-lite/NN-*.md` (~12–22 KB: brief + shared rules; tells the agent to read `docs/EVENT_SCHEMA.md` from the repo) — use for tracks started **after** G0.
