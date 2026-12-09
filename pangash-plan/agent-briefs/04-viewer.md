# TRACK 04 — Viewer: the Jam-like replay UI, comments, library
Branch: `track/04-viewer` (worktree `..\pangash-wt-04`; dev server on its own port, e.g. `npm run dev -- -p 3804`). Read `_shared.md` first (local-first, free-only, Windows). Start when G0 lands (or now against types) — you work entirely against the **fixture-mode API** (`PANGASH_FIXTURE_MODE=1`, recording id `goldenSandbox0000000001`, video `/fixtures/golden.mp4`), then switch to the live local API at G1 with no code change (same endpoints; video bytes come from the local blob route with HTTP Range).

## Mission
Make recordings look and feel like Jam's viewer: a video-centred page where the DevTools data is synced to the playhead. This is the single biggest "feels like Jam" lever. Design inspiration: jam.dev (video left, DevTools panel right, click an entry to seek) and Crikket's sidebar tabs (Details/Console/Network/Actions) — **do not copy their code**.

## Phasing (order of work)
**Stage 1 — BASIC REPLAY (Phase 1 priority; by Mon 7 Dec on the fixture, live by Thu 10 Dec = G4):** `/r/[id]` with the video player and synced **Console, Network (table + simple detail), Actions (deterministic step descriptions), Info** tabs; click-to-seek both ways; error/failed-request markers on the scrubber; follow-playhead; recording states (processing/failed/404); **Copy link** (built from `PUBLIC_WEB_URL`, e.g. `http://localhost:3847/r/{id}`) and creator `#edit=` handling. Make this solid and fast before anything below.
**Stage 2 — DEPTH (P2, by Fri 11 Dec):** network drawer polish (Payload/Response/Timing/Initiator, cURL copy), filters/search, comments, library + unlock, resource chart, header chips, keyboard shortcuts, a11y.
**Out of scope for you: anything AI** (no summary card, no AI tab, no AI placeholders). Do not add AI code.

## Scope
**Routes (`apps/web/src/app/(viewer)/`):**
- `/r/[id]` — the viewer (server component fetches `Recording`; client component loads events via `GET /api/v1/recordings/:id/events` paged by `after`, 2000 per page, typed filtering). Reads `#edit=<token>` from the URL fragment into `sessionStorage` (creator mode: rename, delete).
- `/` — home: product blurb, two CTAs ("Record in sandbox" → `/sandbox`, "Get the extension" → `/extension` docs anchor), recent recordings if library is unlocked.
- `/library` + `/unlock` — grid/list of recordings (thumbnail = poster/screenshot, title, source badge Extension/Sandbox, duration, error counts, createdAt) gated by the passphrase cookie (`POST /api/v1/unlock`). Search by title, filter by source/status.
- Root `app/layout.tsx`, `globals.css`, theme (light/dark toggle exists from phase 3; keep), nav, toasts.

**Viewer layout (desktop first, usable at 1024px; graceful on mobile):**
- Header: editable title (creator), source badge, status badge (recording/processing/failed), duration, created time, device chips (browser, OS, viewport, country), **Copy link**, delete (creator), `IntegrationsMenu` (imported stub from `components/integrations`, Track 05 fills it), "Open in Cursor"-style "Copy MCP prompt" button (copies "Use the Pangash MCP: investigate {url}").
- Left: **video player** — custom controls over `<video>` (play/pause, scrubber with **event markers**: red = error/console error, orange = failed network, blue dot = click, grey = navigation; hover tooltip with the event text; click marker seeks), speed 0.5–2×, time `t` display, fullscreen, keyboard (space, ←/→ 5 s, `j`/`k` prev/next error, `c` focus comment box). Implements the **clock mapping** from EVENT_SCHEMA.md §2 exactly (`t = segment.startOffsetMs + currentTime*1000`, multiple segments supported, gaps shown as black with message). `kind:"screenshot"` → image viewer with zoom/pan and `<AnnotationLayer/>` (stub from `components/annotation`). No-video recordings (extension tier T1) show the screenshot or an events-only view.
- Right: tabs with counts — **Info · Console · Network · Actions · Comments** (no AI card).
  - **Console:** virtualized list (`@tanstack/react-virtual`), level toggles (error/warn/info/log/debug), text search, stack trace expander, repeated-message grouping (×N), relative timestamp (`00:27.9`), **click → seek**, **follow playhead** (auto-scroll + highlight current/last entry, toggle), copy line, "Errors only" quick toggle.
  - **Network:** virtualized table (Method, Status badge colored, Name/path, Type, Size, Time, mini waterfall bar relative to recording), filters (All/Fetch-XHR/Doc/JS/CSS/Img/WS, status class 2xx/3xx/4xx/5xx/failed, "GraphQL errors"), search by URL/body text, row click → **detail drawer** with tabs Headers / Payload / Response (pretty-printed JSON with collapsible tree, text, "body in storage" → fetch via `/events/:seq/body`) / Timing (DNS, connect, TLS, wait, receive breakdown bar) / Initiator; badges for `redacted`, GraphQL `operationName`, and **"200 with GraphQL errors"**; **Copy as cURL / Copy response**; failed (pending/failed phase) rows clearly marked; click → seek to request start; highlight in-flight requests at the playhead.
  - **Actions:** deterministic **step list** (plain-language descriptions of what was recorded — formatting, not AI) generated from `ActionEvent`/`NavigationEvent` ("Navigated to /checkout", "Clicked 'Place order' button", "Typed in 'Coupon code': WELCOME10", masked inputs shown as "Typed in 'Email' (hidden)"), markers ("Flag: …"), agent actions labelled with a robot icon; click → seek; export as numbered Markdown ("Copy steps"). Put the generator in `apps/web/src/components/viewer/steps.ts` with unit tests.
  - **Info:** URL, device/OS/browser/viewport/dpr/locale/timezone/network, sandbox info (region, limits, egress policy, agent-controlled) and a small **resource chart** (CPU%/RAM from `resource` events) for sandbox recordings, metadata JSON, schema version, recording id, counts.
  - **Comments:** list ordered by time (general comments at the top), each with author, relative time, timestamp chip (click → seek), reply (one level via `parentId`), delete (creator only). Composer pinned at the bottom: "Comment at 00:27" (current playhead, toggle to make it general), prompts for a **display name once** (stored in `localStorage`), optimistic insert, rate-limit error handling. Poll comments every 10 s.
- A "Jump to first error" button; errors summary strip above the tabs (counts of console errors, failed requests, exceptions — click filters the tab).
- States: loading skeletons, 404 ("This recording doesn't exist or was deleted"), `processing` (poll every 2 s until `ready`), `failed`, very long recordings (virtualization; memory sane at 20k events), empty tabs.
- Accessibility basics: focus rings, aria labels on controls, color-contrast OK in both themes, keyboard operable tabs/lists.

**Quality:** Tailwind (already in repo) + a tiny set of primitives in `components/ui/`; no heavy UI kit. Clean, dense, "dev-tool" aesthetic. Performance: first paint < 1.5 s on the fixture; list scrolling 60 fps with 20k events. Snapshot/unit tests for: clock mapping, marker computation, step generation, filters, cURL builder. One Playwright-free component smoke test is enough (Track 06 owns e2e).

## Files you own
`apps/web/src/app/(viewer)/**`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/app/page.tsx`, `apps/web/src/components/{viewer,comments,ui}/**`, `apps/web/src/lib/viewer/**`, `apps/web/src/lib/client/**` (typed API client + hooks), `apps/web/public/` assets except `fixtures/`, `docs/env/04-viewer.md`, `docs/handoffs/04-*.md`.

## Do NOT touch
`packages/*`, `apps/worker`, `apps/extension`, `app/api/**`, `components/{annotation,integrations,sandbox}/**` (use the stubs Track 01 created; they are replaced by 05/07/02 without you changing imports), `app/(capture)/**`, CI/infra/docs owned by 06.

## Done criteria
- **By Mon 7 Dec (Stage 1 on fixture):** viewer renders the golden fixture end-to-end with video + all five tabs, markers on the scrubber, click-to-seek in all directions, follow-playhead, network detail drawer, comments (fixture-mode in-memory), `/library` gate.
- **G4 (Thu 10 Dec) — Phase 1 complete:** wired to the live local API with real recordings from both sources (G2/G3): sync verified within ±200 ms on a sandbox and an extension recording; Range-seeking works; processing/failed states; Copy link opens correctly in a second browser profile. **By Fri 11 Dec (Stage 2):** comments (local Postgres), library, drawer polish, resource chart.
- Lighthouse a11y ≥ 90 on `/r/[id]`; no console errors on happy path; works in latest Chrome/Edge/Firefox/Safari for playback (MP4 and WebM).
- Screenshots of the viewer (light + dark) saved to `docs/screenshots/` for Track 06's docs.

## Order / dependencies
Start as soon as G0 is on `main` (needs fixture-mode API and the golden video). Provides the UI that Tracks 05 (integrations menu) and 07 (annotation layer) plug into via the stubs at agreed paths. If a stub's props are insufficient, handoff note to the owning track (don't edit their files).
