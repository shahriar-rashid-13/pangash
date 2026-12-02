# Pangash

Local-first bug recorder. Postgres and the sandbox worker run in Docker. The web app runs on the host at <http://localhost:3847>. Blobs live in `data/blobs`.

Setup and the command list are in [LOCAL_SETUP.md](LOCAL_SETUP.md). The event contract is [docs/EVENT_SCHEMA.md](docs/EVENT_SCHEMA.md).

```powershell
npm run setup
npm run doctor
docker compose up -d postgres
npm run dev:fixture
curl.exe http://localhost:3847/api/v1/recordings/goldenSandbox0000000001
```

`AI_PROVIDER` stays `none` until the optional AI stretch is explicitly enabled.
