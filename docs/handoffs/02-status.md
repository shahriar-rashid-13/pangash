# Track 02 status

G2 reached @ 4cfcaad. A follow-up on this branch fixes egress-proxy shutdown so `stop` returns while a public page is open.

## Live clock session

Recording `HYbXgHdlq0Fxp7CBcWpNn0-2`. Target `http://host.docker.internal:4010/`.

- 119 frames over 8 s, 14.9 fps, at 1280×720.
- Click `t` 1918. Console `t` 1919. Delta 1 ms. Console skew against `startedAtEpochMs` is -1 ms.
- Event types: action, console, marker, navigation, network, resource.
- Video is a real MP4 (`ftyp`), 8017 bytes, duration 8559 ms, `startOffsetMs` 0, fps 15. One screenshot. Document response body present. Device Chromium 1280×720.

## Limits

A session with `maxDurationSec` 3 reached `ready` and emitted `error` source `sandbox-limit`.

A 301 s live session was not run. `timeCapReached(300000, 300)` and `timeCapReached(301000, 300)` are true in `apps/worker/src/limits.test.ts`. `299999` is false.

A live memory bomb was not run. The smoke server exposes `/bomb`. `memoryPressure` trips after 90% for 5000 ms in the unit test.

## Public page

`https://example.com/` reached `ready` after the proxy close fix. Navigation URLs included `https://example.com/` and `https://example.com/s.js`. Stop returned in about 8 s.

## Desk

`http://localhost:3847/sandbox` reaches state `idle` when the worker health route returns `{ ok: true }`. Start moves the desk to `recording`. Stop redirects to `/r/{id}#edit={token}`. That route is 404 until Track 04.

`npm run doctor` reported no failures. ffmpeg is a warning on the Windows PATH. The container has ffmpeg.

## Not in this delivery

Agent control (`POST /v1/sessions/:id/actions`, `POST /v1/frames`, `AGENT_CONTROL_ENABLED`) is not built. The brief schedules that after G2, about 11 Dec 2026.
