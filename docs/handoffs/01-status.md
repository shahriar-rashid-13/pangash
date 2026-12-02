# Track 01 status

G0 and G1 reached @ `3b23a6b`.

Phase 3 is tagged `v0-phase3` (`048750e`) and that tag is on `origin`. The implementation commit replaces the SQLite prototype with the v1 contract, Postgres on `127.0.0.1:55432`, filesystem blobs, and HTTP API v1.

Checked on this PC:

- `npm run doctor` — no failures (ffmpeg on PATH is a warning only; `golden.mp4` is already in the repo)
- `npm run dev:fixture` then `curl.exe http://localhost:3847/api/v1/recordings/goldenSandbox0000000001` returns the golden recording
- `docker compose up -d postgres` is healthy
- `npm run db:migrate` and `npm run db:seed`
- `node scripts/ingest-smoke.mjs` passed, including a Range GET `206`
- Seeded golden video Range GET returned `206` for `bytes 0-99/269524`

`packages/schema/src/index.ts` matches the contract. No schema change request.
