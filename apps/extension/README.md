# Pangash extension

Unpacked Manifest V3 extension. It records the current tab into the local web app at `http://localhost:3847`.

## Build

From the repo root:

```powershell
npm install
npm run build -w @pangash/extension
npm run zip -w @pangash/extension
```

Load the unpacked folder:

1. Open `chrome://extensions`.
2. Turn on Developer mode.
3. Choose Load unpacked.
4. Select `apps\extension\.output\chrome-mv3`.

A root script named `build:extension` is not added. Root `package.json` belongs to Track 01.

## Configure

Open the extension options.

- `WEB_URL` defaults to `http://localhost:3847`.
- Paste `INGEST_KEY` from the repo `.env`.
- Test connection calls `GET /api/v1/health` and creates one screenshot recording.

Use a separate Chrome profile for demos so the debugger infobar stays out of your daily profile.

## Record

Open an `http` or `https` tab. Choose Record tab, Screenshot, or Full page. Stop opens `{shareUrl}#edit={editToken}`.

`Alt+Shift+R` toggles tab recording.

The test page is `apps/extension/dev/test-app.html`. Open it from disk or any static server. The button logs `pangash-click`, fetches `/missing`, and throws `pangash-boom`.

## Limits

- Chrome shows "Pangash started debugging this browser" while the debugger is attached. That infobar is required for console and network capture.
- One recording at a time.
- `chrome://` pages, the Chrome Web Store, and the Pangash viewer (`/r/`) are refused.
- Cross-origin iframes are best-effort through `Target.setAutoAttach`.
- The service worker is kept awake by debugger events and an offscreen heartbeat every 20 seconds.
- Audio, a countdown, and a rolling replay buffer are not in this build.
