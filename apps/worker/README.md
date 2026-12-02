# Sandbox worker

Local Docker container. One headless Chromium. The browser at `http://localhost:3847/sandbox` drives it. Video, console, network, actions, and resource samples share one clock and are stored through the web ingest API.

Chromium runs with `--no-sandbox` because the container is the security boundary (`cap_drop: ALL`, read-only root, no host mounts, no Docker socket). Do not set `privileged: true`.

## Run

From the repo root, with Docker Desktop running and the web app on port 3847:

```powershell
docker compose build worker
docker compose up -d worker
docker compose logs -f worker
```

Open `http://localhost:3847/sandbox`.

Postgres must already be up (`docker compose up -d postgres`). The worker reaches the web app at `WEB_URL_INTERNAL` (`http://host.docker.internal:3847`).

## Host debug

Docker is the supported path. To run the worker on Windows instead:

```powershell
npm run build -w @pangash/capture-core
$env:PORT = "8080"
$env:CHROMIUM_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$env:WEB_URL_INTERNAL = "http://localhost:3847"
npm run dev -w @pangash/worker
```

Publish port 8080 yourself if you do this. The web app still calls `WORKER_URL` (`http://localhost:8787`) unless you change it.

## Windows

- Docker Desktop uses the WSL2 VM. Give that VM at least 4 GB. The worker limit is 2 GB plus Postgres.
- `host.docker.internal` must reach port 3847. `npm run doctor` checks that.
- If a page is blocked, the egress proxy denied a private or link-local address. `SANDBOX_ALLOWLIST` (default `host.docker.internal:4010`) is the exception list.
- ffmpeg on the Windows PATH is optional. The container has its own ffmpeg.

## Logs

Structured JSON. Secrets and page bodies are not logged.
