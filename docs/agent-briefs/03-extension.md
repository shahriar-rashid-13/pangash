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
