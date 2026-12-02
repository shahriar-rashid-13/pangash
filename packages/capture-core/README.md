# @pangash/capture-core

Shared capture library for the sandbox worker (Node) and the Chrome extension (MV3 service worker). The core uses `fetch`, `crypto` is not required, and `TextEncoder`. It does not import Node built-ins.

## Public API

```ts
import {
  createClockAnchor,
  createCdpNormalizer,
  createEventSink,
  createIngestClient,
} from "@pangash/capture-core";
```

`createClockAnchor(startedAtEpochMs)` comes from `@pangash/schema`. `t` is `clock.toT(epochMs)`. Network timestamps use the per-request `(reqMono, reqWall)` pair from `Network.requestWillBeSent`. See `docs/EVENT_SCHEMA.md` section 2.

`createIngestClient({ baseUrl, ingestKey, fetch })` speaks HTTP API v1: create, events, init asset, signed PUT, complete, finalize. A relative signed URL is resolved against `baseUrl`. An absolute S3 URL is used as given.

`createEventSink({ ingest, clock, recordingId, onError })` assigns `seq`, redacts, batches (500 events, 900 KB, or 1 second), retries for 60 seconds, and uploads bodies larger than `LIMITS.inlineBodyBytes` as `network-body` assets.

`createCdpNormalizer({ clock, transport, sink, options })` accepts CDP events and emits `EventDraft` values. `transport.send` is `chrome-remote-interface` in the worker and `chrome.debugger.sendCommand` in the extension. Call `close()` on stop so open requests become `phase: "pending"`.

## Page action recorder

Sandbox: build `dist/action-recorder.iife.js` (`npm run build -w @pangash/capture-core`) and inject it with `Page.addScriptToEvaluateOnNewDocument` after `Runtime.addBinding({ name: "__pangashEmit" })`. The page calls that binding. Handle `Runtime.bindingCalled`.

Extension: import the ESM entry.

```ts
import { installActionRecorder } from "@pangash/capture-core/page";

installActionRecorder((payload) => {
  chrome.runtime.sendMessage(payload);
}, { captureInputValues: "safe" });
```

The recorder covers click, double-click, context menu, debounced input/change/select, non-text keys, throttled window scroll, submit, resize, and `unhandledrejection`. Selectors prefer `data-testid`, then a unique id, then `aria-label`, then a short `:nth-of-type` path. Shadow roots are walked through the host. The script runs in the top frame and in same-origin frames when injected into each document.

## Node and MV3

Do not add `fs`, `net`, or `child_process` to this package. The worker and the extension own their transports. Pass `fetch` in tests.
