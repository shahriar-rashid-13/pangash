# `@pangash/web`

The Next.js 16 web app for Pangash. It serves the UI and the backend API.

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Home page |
| `/sandbox` | Sandbox desk: drive the Docker Chromium worker and record a session |
| `/library` | Recording library (unlock with the team passphrase `TEAM_PASSPHRASE`) |
| `/r/<id>` | Synced replay viewer: video + Info / Console / Network / Actions / Comments |

## API

- `/api/v1/*`: recordings, events, event bodies, assets (signed upload + complete), finalize, comments, screenshots, blob serving (HTTP Range), sandbox sessions, unlock, health.
- `/api/mcp`: stateless Streamable HTTP endpoint for the read-only Pangash MCP server. Requires `Authorization: Bearer <MCP_TOKEN>`.

The app uses `@pangash/db` (Postgres), `@pangash/storage` (`BlobStore`) and `@pangash/schema` (event contract).

## Scripts

Run these from the repo root:

```powershell
npm run dev            # next dev on http://localhost:3847 (binds 0.0.0.0)
npm run dev:fixture    # same, with PANGASH_FIXTURE_MODE=1 (golden fixture, no Docker needed)
npm run build
npm start
```

Workspace scripts (`npm run <script> -w @pangash/web`): `dev`, `dev:fixture`, `build`, `start`, `lint`, `typecheck`, `test`.
