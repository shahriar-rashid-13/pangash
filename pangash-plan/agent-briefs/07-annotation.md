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
