# Pangash — Gap Analysis vs Jam (and Crikket)

Prepared 2 Dec 2026 (Asia/Dhaka). Deadline: **Fri 18 Dec 2026, 1:00 PM BDT** (~16 days).
Sources: cloud-agent planning transcript, GitHub `shahriar-rashid-13/pangash` (read via cursor-github connector, branches `main` + `cursor/pangash-phase-{0..3}`), jam.dev + jam.dev/docs, Crikket repo (cloned, master @ 19 Mar 2026).
Caveat: Pangash assessment is **static code reading only** — I did not run it. The local copy on Gopaal's PC (`C:\Users\Alif\Documents\pangash`) may be ahead of GitHub.

---

## 1. TL;DR

Pangash today is a **"submit a URL → server launches Docker Chromium → collector scrapes CDP events → list views of console/network"** tool. Jam is a **"click the extension while you're on your own page → get a video + synced DevTools timeline + share link, plus AI summary and agent access"** product. They differ in the *capture model* (sandboxed server-side browser vs. your own browser tab), the *artifact* (lists of text rows vs. a video-centered replay), and the *product shell* (no auth / teams / comments / live view).

Root cause of "isn't remotely like Jam": the planning phase **explicitly put the Chrome extension, video recording, live multiplayer and teams out of scope** (WBS "Out of scope: Chrome extension, true multiplayer remote-desktop…") and framed the product around Domain 8 wording (Docker sandbox) rather than around the Jam experience. Every phase was then built faithfully to that scope. The result passes the Domain-8 checklist on paper but has none of the Jam "feel": no recording, no replay timeline, no user actions, no live view.

The good news: the **CDP collectors, Docker sandbox lifecycle, session API and a read-only MCP skeleton already exist** and can be kept as one capture source. The work ahead is mostly *new surface area* (viewer, video, actions, auth/teams, extension or live-stream, deploy), not rewrites.

---

## 2. What Jam actually is (research)

**Product framing (jam.dev, Dec 2026):** "Capture the moment. Share the full story." Record bugs/feedback with screen video or screenshot; technical context attached automatically; AI summary; route to Linear/Jira/Slack **or to an AI agent**.

### Core flows
| Flow | What Jam does |
| --- | --- |
| **Capture – extension** | Chrome extension (also Mac app, iOS app). Record tab/window/desktop **video** (optionally with mic + camera), or take **screenshot** (full page / crop) with annotation tools. Keyboard shortcuts. |
| **Instant Replay** | Opt-in rolling 2-minute buffer of **DOM session replay** (not video; HTML snapshots stitched in an iframe) kept locally; shortcut Shift+Cmd+X → crop → Create. "No need to reproduce the bug." Includes console, network, device, URL, country, viewport, network speed. |
| **Recording Links** | Send a URL to anyone (customer) — no install/account — they record, you get the Jam. Auto-blur and sanitizers for privacy. |
| **Auto-attached context** | Console logs (level filter), **network requests with bodies + timing breakdown** (GraphQL op names + error-in-200 detection), **user events** (clicks, navigation, typed input), device info (URL, timestamp, browser, OS, viewport, country, network speed), custom metadata via `jam.metadata()` SDK. |
| **Jam viewer** | Video player with the DevTools panel (Console / Network / User events / Info) synchronized to the video timeline; click an entry → seeks. Comments, permissions per Jam, related resources (PR/ticket/CI). |
| **AI** | Auto title, summary and repro steps; video chapters; transcript. |
| **Integrations** | Jira, Linear, GitHub, GitLab, Asana, ClickUp, Azure DevOps, Notion, Slack (rich preview + inline debug timeline), Zendesk/Freshdesk/HubSpot/ServiceNow/Fin, Sentry, FullStory/LogRocket, webhooks. |
| **Workspace** | Shared workspace, Viewer/Creator/Admin roles, access controls, audit logs, SSO. |
| **Jam MCP** (`https://mcp.jam.dev/mcp`, OAuth) | Paste a Jam link into Cursor/Claude → agent reads it. Tools: `getDetails`, `getConsoleLogs`, `getNetworkRequests` (filters: statusCode/host/method/contentType, bodies), `getUserEvents`, `getEvents` (merged timeline), `getMetadata`, `getScreenshots`, `getVideoTranscript`, `getVideoChapters`, `getFrames` (overview grid / timestamps). Personal access tokens for headless use. |
| **Jam CLI** | `jam record start --cdp <port>` records **an agent's browser over CDP** (screencast frames → 30fps video on same clock as console/network) so agents can *prove a fix*; also records Playwright e2e runs. MCP reads Jams; CLI creates them. |

**Key insight for Pangash:** Jam's own CLI records a CDP-driven browser exactly the way Pangash's sandbox does. So "Docker Chromium + CDP" is *not* inherently un-Jam-like — Pangash just stops before producing a video, actions, and the viewer.

---

## 3. Crikket (inspiration; AGPL-3.0)

- **What:** open-source Jam/marker.io alternative. 165★, 45 forks, last push 19 Mar 2026. Bun + Turborepo monorepo.
- **Stack:** `apps/web` (Next.js dashboard + public viewer at `/s/[id]`), `apps/server` (Hono API), `apps/extension` (WXT, MV3, React; permissions `activeTab, scripting, storage, tabCapture, tabs`, `<all_urls>`), `sdks/capture` (embeddable widget `@crikket-io/capture`), `packages/capture-core` (page-side debugger engine: patches `fetch`/`XHR`/`console`, records actions, event queue, retention), `packages/bug-reports` (oRPC procedures, upload sessions, S3-style artifact storage, signed URLs, ingestion jobs), `packages/db` (Postgres/Drizzle: `bug_report`, `bug_report_log`, `bug_report_network_request`, `bug_report_action`, upload sessions, capture public keys, orgs/members/invitations), `packages/auth` (better-auth), `packages/billing`.
- **Does well (Jam-like):** one-click screenshot/video capture via extension; auto console + network + **recorded reproduction steps**; viewer with video/canvas + sidebar tabs **Details / Console / Network / Actions** and a unified timeline with selection/highlight; public/private share links; org workspaces + invites; embeddable SDK; one-command self-host.
- **Doesn't have:** MCP/agent access, AI summaries, live co-view, sandboxing. (So MCP + live + sandbox remain Pangash's differentiators.)
- **Policy (decided earlier):** inspiration only — original code, no fork/copy (AGPL). Keep it; use Crikket as a *design reference* for the viewer layout, data model (separate tables for logs/network/actions with timestamps relative to recording start), and capture approach (patch fetch/XHR/console in page context).

---

## 4. Pangash current state (GitHub, static review)

**Repo:** private `shahriar-rashid-13/pangash`. `main` = Phase 0 only (`76c46ea`, 1 Dec 2026 14:40 BDT). Phases 1–3(+docs) are **linear commits on separate branches**, not merged to `main`:
- `cursor/pangash-phase-1-capture` ef67332 (1 Dec 15:30 BDT)
- `cursor/pangash-phase-2-replay` a4f8baf (1 Dec 15:31)
- `cursor/pangash-phase-3-mcp` 048750e — **latest known, 1 Dec 2026 15:56 BDT** ("fix: light/dark theme toggle, button contrast, cross-platform CDP smoke"); includes 634cff7 "Phase 3 MCP tools + isolation/submission docs".
- No Phase 4/5 work (resource-monitor UI, deploy) is visible on GitHub. Leftover stub repo `pangash-app` can be deleted.

**Stack:** npm workspaces; `apps/web` = Next.js (App Router, TS, Tailwind) with API routes; `better-sqlite3` SQLite + files under `data/sessions`; `dockerode`; `chrome-remote-interface`; `packages/mcp` = `@modelcontextprotocol/sdk` stdio server; `docker/chromium` image (Chromium + CDP via socat).

**Structure / what exists (phase-3 branch):**
| Area | Status | Notes |
| --- | --- | --- |
| Sandbox lifecycle | ✅ implemented | per-session Docker container, CPU/mem caps (NanoCpus/Memory), CDP bound to 127.0.0.1 port range, TTL auto-stop (in-process timer — lost on server restart) |
| CDP collectors | ✅ basic | console (Runtime/Log), network (request / response / loadingFailed as **separate rows**, headers redacted: Authorization/Cookie…), final screenshot + DOM snapshot on stop. Fixed 3s wait after load. No bodies, no timings, no WebSocket, no screencast, **no user actions** |
| Session API | ✅ | create/start/stop/list/artifacts/summary/screenshots, share create/revoke |
| Capture UI | ⚠️ thin | form: title + target URL → Create&Start → Stop. **The "sandbox view" is just a link to `<cdp>/json/version`** — the user cannot see or interact with the sandboxed browser inside Pangash. Default target is a canned `/fixtures/fail.html` |
| Replay UI | ⚠️ thin | 4 tabs (Console/Network/DOM/Screenshots) of plain monospace lists; DOM tab shows only node counts; no video, no timeline, no filtering/search, no request detail |
| Share links | ✅ basic | tokenized `/share/[token]`, 7-day expiry, revoke, read-only. No auth anywhere, no teams |
| MCP | ✅ basic, local-only | stdio server → HTTP to localhost API. Tools: `list_sessions`, `get_console_logs`, `get_network_log`, `get_dom_snapshot` (metadata only), `get_screenshots` (URLs), `get_session_summary`. Read-only by design |
| Docs | ✅ | README quick start, `docs/ISOLATION.md`, `docs/SUBMISSION.md`, `docs/mcp.json` |
| Theme/UI polish | minimal | Tailwind zinc, dark/light toggle |
| Deploy | ❌ | Design (SQLite on local disk + Docker socket + stdio MCP to localhost) **cannot run on Vercel/Netlify**; Render would need Docker-in-Docker or a separate worker host |
| Auth / users / teams | ❌ | |
| Video / user events / annotations / comments | ❌ | |
| Live co-debug | ❌ | explicitly out of scope in plan |
| AI summary / repro steps | ❌ | `get_session_summary` is a rule-based text digest, not AI |
| Extension | ❌ | explicitly out of scope |

### How it diverges from Jam
1. **Capture model:** server launches a *fresh* browser at a URL vs. Jam capturing *your* real tab with your real logged-in app state. Pangash can't record "the bug I'm seeing right now".
2. **No video.** The Jam artifact is a video with synced timeline; Pangash stores one end-of-session PNG.
3. **No user actions/repro steps** (clicks, input, navigation) — a core Jam/Crikket feature.
4. **Viewer** is lists, not a video-synced DevTools panel; network has no bodies/timing/detail pane; request phases are split rows.
5. **No workspace/auth/comments/permissions** — "share with teammates" = anonymous token link.
6. **"Debug together live"** (original requirement #3) absent.
7. **MCP** is local stdio, no remote HTTP/auth, no frames/events/user-event tools, no "paste a link" flow.
8. **No screenshot mode / annotation, no device info, no AI summary, no integrations (Slack/Linear/GitHub).**
9. **Not deployable** to a live URL as designed.

---

## 5. Prioritized gap list

Legend: ✅ exists · ⚠️ partial · ❌ missing. Effort in focused dev-days (AI-assisted).

### P0 — Must-have for a Jam-like demo by 18 Dec
| # | Feature | Pangash | Effort | Notes |
|---|---|---|---|---|
| 1 | **Interactive capture surface** — user actually drives a browser and it's recorded. Either (a) in-app live view of the Docker Chromium (CDP `Page.startScreencast` → WS/SSE → `<canvas>`, input forwarded via `Input.dispatch*`), and/or (b) MV3 Chrome extension using `chrome.debugger` (CDP in your own tab) + `tabCapture`/`MediaRecorder` | ❌ | 4–6 | See Open Question 1. (a) fits Domain 8 + reuses collectors; (b) is the true Jam UX and also enables "live from my local PC" |
| 2 | **Video recording** of the session (screencast frames → webm via MediaRecorder-on-canvas or ffmpeg; or tabCapture in extension), timestamps on one clock with events | ❌ | 2–3 | |
| 3 | **User events / repro steps** (click, input (masked), navigation, with selectors + timestamps) | ❌ | 1–2 | via injected script or CDP `Input`/`DOM` events in the sandbox |
| 4 | **Unified, timestamped data model** (events relative to recording start; network merged request+response with timing, status, bodies for XHR/fetch, headers redacted) | ⚠️ | 1–2 | Postgres + object storage |
| 5 | **Jam-style viewer**: video player + right panel (Info / Console / Network / Actions), click-to-seek, severity & status filters, request detail pane (headers/body/timing), failed requests flagged | ❌ (basic lists only) | 3–4 | the single biggest "feels like Jam" lever; copy Crikket's *layout idea*, not code |
| 6 | **Auth + workspace + share**: sign-in (company email allow-list), workspace invite, link visibility (private to workspace / anyone with link) | ❌ | 2–3 | better-auth/Auth.js/Clerk |
| 7 | **Deployable architecture**: hosted Postgres + object storage; web on Vercel/Render; sandbox worker on a Docker host (Render/VPS) or demo-local with clear docs | ❌ | 2 | Required by submission (live URL) |
| 8 | **Remote MCP (Streamable HTTP) + token auth** with Jam-equivalent tools: `get_details`, `get_console_logs` (filters), `get_network_requests` (filters+bodies), `get_user_events`, `get_events` (merged), `get_screenshots/frames`, `get_metadata`; "paste Pangash link" flow; keeps stdio option | ⚠️ (6 basic stdio tools) | 2–3 | Cursor MCP is a headline requirement + "Effective use of AI" |
| 9 | **Domain-8 evidence**: resource monitor in UI (CPU/RAM/time via `docker stats`), kill-on-limit demo, restricted network egress option, isolation doc | ⚠️ (limits set; no UI; docs yes) | 1–2 | |
| 10 | **Submission pack**: architecture diagram, setup docs, demo video (≤5 min), repo on **company GitHub**, merge branches to `main` | ⚠️ | 2–3 | |

### P1 — Strong differentiators if time permits (aim to include 2–3)
| # | Feature | Effort |
|---|---|---|
| 11 | **Live co-debug**: teammates open the session while it's running — live screencast + live console/network tail + presence avatars (SSE/WS/Ably/Supabase Realtime; Vercel has no WS) | 3–4 |
| 12 | **AI summary + title + repro steps** (LLM over the event stream) — mirrors Jam AI, boosts "Effective use of AI" | 1–2 |
| 13 | **Screenshot mode + annotation** (crop, arrows, text, blur) | 2 |
| 14 | **Timestamped comments** on the viewer | 1–2 |
| 15 | **MCP control tools in the sandbox** (navigate/click/type/screenshot) — reuses the input-forwarding channel from #1; strong Domain-8 "computer-use" story | 2 |
| 16 | **Slack/GitHub issue push** (one integration) | 1 |
| 17 | **Instant-Replay-style "last 2 minutes" buffer** (always-on ring buffer in sandbox/extension) | 2 |

### P2 — Nice-to-have / skip for hackathon
Recording Links for non-users, auto-blur/sanitizers beyond header redaction, Jira/Linear/Asana etc., SSO/audit logs, Mac/iOS apps, SDK `jam.metadata()` equivalent (cheap: `window.pangash.metadata()`), GraphQL error detection (cheap, nice demo detail), Sentry/FullStory links, billing.

---

## 6. Recommended architecture (decision needed on #1)

```
            ┌────────────── capture sources (same event schema) ──────────────┐
            │ A. Sandbox: Docker Chromium ⇄ CDP (screencast, Input, Network…) │
            │ B. Chrome extension (MV3): chrome.debugger + tabCapture         │
            └───────────────┬─────────────────────────────────────────────────┘
                            ▼
   Ingest API (Next route handlers / Hono) → Postgres (sessions, events[t_ms], requests, actions)
                                           → Object storage (video.webm, screenshots, bodies)
                            ▼
   Viewer (video + synced DevTools panel) · Workspace/auth · Share · Live view (SSE/WS)
                            ▼
   Remote MCP (HTTP, token auth) ← Cursor      (+ optional control tools into sandbox)
```
Recommendation: **build A first (already ~40% there, directly satisfies Domain 8), design the event schema so B plugs in later**; do B only if Gopaal wants real "my own tab" capture (Open Question 1).

---

## 7. Recommended build plan (today Wed 2 Dec → submit Thu 17 Dec, buffer to Fri 18 Dec 1 PM)

| Phase | Dates (BDT) | Goal | Done when |
|---|---|---|---|
| **0. Reset & decisions** | 2–3 Dec | Merge phase branches → `main`; answer Open Questions; freeze event schema + viewer wireframe (Jam/Crikket-style); pick hosting (DB, storage, realtime, sandbox host) | Schema + deploy target agreed; `main` has all code; empty app deployed to a live URL |
| **1. Data + deploy foundation** | 3–6 Dec | Postgres + object storage; auth + workspace; ingest API; unified timestamped event model; deploy pipeline | Sign in on live URL; seed a fake Jam and see it in DB |
| **2. Capture that feels like Jam** | 5–10 Dec | Interactive live view of sandbox (screencast + input), video recording, user-action capture, merged network w/ bodies+timing, screenshots; (optional) extension MVP | Click "Record" → use a real site in the sandbox → Stop → a Jam with video + console + network + actions exists |
| **3. Jam viewer** | 8–13 Dec | Video-synced panels, click-to-seek, filters, request detail, repro-steps list, device info, share/visibility, dashboard list with thumbnails | Side-by-side with Jam, the viewer looks and behaves recognizably the same |
| **4. Team + live + MCP + AI** | 11–15 Dec | Workspace invites; live view for teammates; remote MCP with Jam-equivalent tools + token auth; AI summary/repro steps; (stretch) control tools | Teammate sees live session; Cursor on another machine answers "why did this fail?" from a pasted link |
| **5. Domain-8 hardening** | 14–16 Dec | Resource monitor UI, kill-on-limit, egress restrictions, isolation doc, perms | Demo of limit kill + read-only perms |
| **6. Ship** | 15–17 Dec | Architecture diagram, setup docs, **cold-start test**, demo video recorded (Dec 16), submit on company GitHub + live URL | All 5 submission artifacts uploaded **by Thu 17 Dec**; Fri morning = buffer |

Cut-line if behind: drop P1 except live view or AI summary; never drop viewer, video, actions, remote MCP, deploy.

Orchestration suggestion: run **2–3 parallel Cursor agents** on disjoint areas (capture pipeline / viewer UI / MCP+auth+deploy) against a shared written schema (`docs/EVENT_SCHEMA.md`), since the schema is the integration contract.

---

## 8. Open questions for Gopaal (only he can decide)

1. **Primary capture model:** (A) keep the Docker sandbox as the thing you record (interactive in-app browser, fits Domain 8, can't capture your real logged-in tab) — or (B) also build a Chrome extension that records your *own* tab (true Jam UX, matches "teammates see what's in my local session", but a thinner sandbox story)? Recommendation: A first, B only if time remains — but this is his call because it changes what "Pangash" is.
2. **Live co-debug meaning:** must teammates see the *live running* session (like a screen share with logs), or is a fast shareable replay link + comments enough for the demo? (Live is P1 and costs ~3–4 days.)
3. **Hosting/accounts available at SJ:** which of Vercel/Render/Netlify, a hosted Postgres (Neon/Supabase), object storage (S3/R2/Vercel Blob), and an LLM API key can he use under the company account? Where can the Docker sandbox worker run for the live demo (Render Docker service, a VPS, or local-only with the deployed viewer)?
4. **Auth & audience for the demo:** simple company-email/Google sign-in with workspace invites, or is anonymous "anyone with link" acceptable for v1?
5. **Scope appetite:** agent browser-control via MCP (navigate/click/type) and AI auto-summary — are they in (they strengthen the Domain 8 + AI judging story) or explicitly out to protect the deadline? Also confirm the sandbox may show a real site (e.g., a demo app Gopaal controls) for the demo, rather than only the canned fixture.

---

## 9. Access / freshness notes
- GitHub repo: private; `git clone` over HTTPS failed (no creds on box) but the **cursor-github connector could read it** (tree, commits, file contents) — nothing was written or changed.
- Latest commit seen: `048750e` on `cursor/pangash-phase-3-mcp`, 1 Dec 2026 15:56 BDT. `main` is at Phase 0 (1 Dec 14:40 BDT). Local PC may be newer (not touched).
- Local analysis scratch: `/workspace/pangash/` (`transcript.md`, `t2.md` extracts; `crikket-ref/` shallow clone for reference only — AGPL, do not copy code).
