# Track 01 status

G0 and G1 reached. Phase 3 is on `main` as tag `v0-phase3` (`048750e`). This branch replaces that prototype with the v1 contract, Postgres, filesystem blobs, and the ingest/read API.

Done:

- Schema package, zod validators, golden fixture, fixture-mode read API
- `docker compose` Postgres on `127.0.0.1:55432`
- `npm run setup`, `npm run doctor`, `npm run db:migrate`, `npm run db:seed`
- Ingest/read API v1, signed blob PUT/GET with HTTP Range
- `node scripts/ingest-smoke.mjs` and `node scripts/mock-ingest-server.mjs`

The commit SHA is filled in by the status commit that follows the implementation commit.
