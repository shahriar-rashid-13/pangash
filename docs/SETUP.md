# Pangash setup (local)

Everything runs for free on one machine: Docker Desktop for Postgres and the sandbox worker, Node.js for the web app, MCP server and demo shop, and an unpacked Chrome extension. The commands are written for Windows PowerShell. On Windows PowerShell 5.1, use `curl.exe` instead of `curl`.

## Prerequisites

- **Node.js 22 or newer** (`node --version`)
- **Docker Desktop** with Compose v2.20+, **running**
- **Google Chrome** (for the extension)
- Optional for sharing: **ngrok** (default for `pangash-run --share`). Free account + one-time authtoken.

## 0. Fastest path: one command

```powershell
git clone <COMPANY_REPO_URL> pangash
cd pangash
npm install
npm link          # once; adds `pangash-run` (or use `npm run pangash-run`)
pangash-run       # add --demo for the demo shop on :4010
```

Already cloned? Just `pangash-run` from the repo folder.

`pangash-run` checks Docker, creates `.env` with generated secrets when missing, runs `docker compose up -d`, waits for Postgres, applies migrations, seeds the golden recording only if the database is empty, builds `packages/mcp` and the extension when they are missing (and prints the unpacked extension folder), then starts the web app on <http://localhost:3847> (bound to `0.0.0.0`, so Docker and tunnels both reach it). Ctrl+C stops the web app, demo shop and tunnel; Docker keeps running.

| Command | What it does |
| --- | --- |
| `pangash-run` | Start everything (preferred). |
| `pangash-run --share` | Start + **ngrok** public HTTPS URL. Copy link / Copy MCP prompt use it. |
| `pangash-run --share --demo` | Also start the demo shop on :4010. |
| `pangash stop` | `docker compose down`. Recordings stay in the Postgres volume. |
| `pangash stop --wipe --yes` | Also deletes the Postgres volume (every recording). Without `--yes` it asks you to type `WIPE`. |
| `pangash doctor` / `pangash status` | Run `scripts/doctor.mjs` / `scripts/status.mjs`. |
| `pangash help` | Usage. |

If Docker Desktop is off, `pangash-run` prints a short message and exits. Start Docker Desktop and run it again. The sections below describe each step by hand.

## 1. Install and check

```powershell
git clone <COMPANY_REPO_URL> pangash
cd pangash
npm run setup     # creates .env with generated secrets, creates data/blobs, installs dependencies
npm run doctor    # PASS/WARN/FAIL checklist with a fix for each failure
```

`npm run setup` never overwrites an existing `.env`. It applies database migrations only if Postgres is already reachable on port 55432.

## 2. Start the stack

```powershell
docker compose up -d      # Postgres (:55432) + sandbox worker (:8787); the first build takes a few minutes
docker compose ps         # both should be running/healthy
npm run db:migrate        # apply migrations (safe to re-run)
npm run dev:all           # starts docker compose up -d, the demo shop (:4010) and the web app (:3847)
```

To run things separately, use `npm run dev` (web) and `npm run dev:demo` (demo shop) in two terminals.

Check it:

```powershell
curl.exe http://localhost:3847/api/v1/health
curl.exe http://localhost:8787/healthz
```

| Service | URL |
| --- | --- |
| Web app, home | http://localhost:3847 |
| Sandbox desk | http://localhost:3847/sandbox |
| Library (team passphrase, default `pangash`) | http://localhost:3847/library |
| Replay | http://localhost:3847/r/&lt;id&gt; |
| Demo shop | http://localhost:4010 |
| Worker health | http://localhost:8787/healthz |
| Postgres | localhost:55432 |

**No Docker?** Run `npm run dev:fixture` and open <http://localhost:3847/r/goldenSandbox0000000001> to see the viewer with the golden fixture recording.

## 3. Record with the sandbox

1. Make sure the demo shop is running (`npm run dev:demo` or `npm run dev:all`).
2. Open <http://localhost:3847/sandbox> and enter `http://host.docker.internal:4010`. Inside the container, `localhost` means the container itself.
3. Click **Start sandbox**, press **Place order** on the shop, optionally click **Flag moment**, then click **Stop**.
4. You land on the replay at `/r/<id>`.

## 4. Record with the Chrome extension

```powershell
npm run build -w @pangash/extension
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select `apps\extension\.output\chrome-mv3`.
3. Pin Pangash and open its **Options**. Set the server URL to `http://localhost:3847` and paste `INGEST_KEY` from `.env` (`notepad .env`), then click **Test connection**.
4. Open <http://localhost:4010> in a normal tab, click the Pangash icon and choose **Record tab** (or **Screenshot** / **Full page**). Reproduce the bug, then **Stop**. The replay opens at `/r/<id>`. `Alt+Shift+R` toggles recording.

Chrome shows "Pangash started debugging this browser" while recording. That is expected, because CDP access is how console and network data are captured. A separate Chrome profile keeps this out of your daily profile.

## 5. Connect Cursor to the Pangash MCP

```powershell
npm run mcp:build
```

Add this to `%USERPROFILE%\.cursor\mcp.json`, or to `.cursor\mcp.json` in the repo. Replace the path with your clone location and use forward slashes. The same content is in [mcp.json](mcp.json).

```json
{
  "mcpServers": {
    "pangash": {
      "command": "node",
      "args": ["C:/Users/Alif/Documents/pangash/packages/mcp/dist/bin.js"],
      "env": {
        "PANGASH_URL": "http://localhost:3847",
        "PANGASH_TOKEN": "<MCP_TOKEN from .env>"
      }
    },
    "pangash-http": {
      "url": "http://localhost:3847/api/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_TOKEN from .env>"
      }
    }
  }
}
```

Restart Cursor or toggle the server under Settings → MCP. Then ask:

> Here is a Pangash recording: http://localhost:3847/r/goldenSandbox0000000001 — find why Place order does nothing and propose a fix.

The tools are `get_recording`, `get_console_logs`, `get_network_requests`, `get_network_request_body`, `get_user_events`, `get_events`, `get_metadata`, `get_screenshots`, `list_recordings` and `get_frames` (not implemented yet).

## 6. Share with a developer: ngrok + Cursor MCP (QA to developer)

### One-time ngrok setup (every machine that will share)

```powershell
winget install Ngrok.Ngrok
# Free signup → copy token from https://dashboard.ngrok.com/get-started/your-authtoken
ngrok config add-authtoken <YOUR_TOKEN>
```

You can also put `NGROK_AUTHTOKEN=<token>` in `.env` instead of the `ngrok config` step.

### Every share session

```powershell
pangash-run --share
# or:  pangash-run --share --demo
```

`--share` starts everything `pangash-run` starts, then opens an **ngrok** HTTPS tunnel to `http://localhost:3847` (default; use `--tunnel=cloudflared` only if you want Cloudflare instead):

1. ngrok must be on `PATH` and authenticated. The public URL is read from `http://127.0.0.1:4040/api/tunnels`.
2. If ngrok is missing or not authenticated, `pangash-run --share` exits with clear install steps (it does not silently stay local-only).
3. The tunnel URL is passed to the web app as `PANGASH_PUBLIC_URL`. `GET /api/v1/health` returns it as `publicUrl` (`null` when no tunnel), so the replay **Copy link** and **Copy MCP prompt** buttons use `https://<ngrok>/r/<id>` instead of `http://localhost:3847/r/<id>`. No Next.js rebuild is needed.
4. The terminal banner shows the local URL, the public replay URL and a ready-to-paste Cursor MCP snippet with `MCP_TOKEN` from `.env`.

Workflow:

1. QA records with the Chrome extension (server URL stays `http://localhost:3847`) or the Docker sandbox.
2. QA clicks **Copy link** or **Copy MCP prompt** in the replay and sends it, plus the snippet below, to the developer.
3. The developer opens `https://<ngrok>/r/<id>` in a browser and adds QA's endpoint to Cursor (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "pangash-qa": {
      "url": "https://<ngrok>/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_TOKEN from QA's .env>" }
    }
  }
}
```

Then ask Cursor to use `get_recording`, `get_console_logs`, `get_network_requests` and `get_user_events` on the recording id. A missing or wrong token returns a `401` JSON error that names the header to send.

Security notes:

- The tunnel works only while `pangash-run --share` and QA's PC stay up. ngrok URLs change on every start on the free plan.
- Anyone with `/r/<id>` can view that replay and comment. Anyone with the MCP token can read every recording on that machine, so send it privately and rotate `MCP_TOKEN` in `.env` afterwards.
- The library has no login. Anyone with the tunnel URL can list (and rename/delete) recordings while it is up — fine for an internal share link, so treat the URL as private.
- Free ngrok shows a one-time **Visit Site** interstitial in the browser. Click it once; it is not a Pangash login.
- While a tunnel is active, the sandbox desk (`/sandbox`) only works from QA's own machine. Requests that arrive through the tunnel get `403 local_only`.
- Extension uploads still use `INGEST_KEY` and keep working against `http://localhost:3847`, or a tunnel URL if you set one in the extension Options.
- Don't share `.env` or its other secrets.

## Checks

```powershell
npm run typecheck
npm run lint
npm test
node scripts/ingest-smoke.mjs   # ingest round trip including video upload
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `docker: error during connect` / engine not running | Start Docker Desktop and wait for "Engine running", then re-run `npm run doctor`. |
| Postgres not running | `docker compose up -d postgres`, then `npm run db:migrate`. |
| Sandbox says the worker is unreachable | `docker compose ps`, `docker compose logs --tail 100 worker`, `curl.exe http://localhost:8787/healthz`. |
| Worker can't upload to the web app | Keep the web app on 3847 (`npm run dev` binds `0.0.0.0`). Allow Node.js on private networks in Windows Firewall. `npm run doctor` checks container-to-host access. |
| Sandbox can't open `http://localhost:4010` | Use `http://host.docker.internal:4010` (on the default `SANDBOX_ALLOWLIST`). |
| A page in the sandbox is blocked | The egress proxy denied a private or link-local address. Add it to `SANDBOX_ALLOWLIST` if intended. |
| Port already in use | `Get-NetTCPConnection -LocalPort <port>` and stop the owning process. |
| `pangash-run`: "Docker engine is not running" | Start Docker Desktop, wait for "Engine running", run it again. |
| `pangash-run --share`: ngrok missing / auth error | `winget install Ngrok.Ngrok`, then `ngrok config add-authtoken <token>` from the ngrok dashboard. |
| Developer's Cursor gets `401` from the tunnel | Send `Authorization: Bearer <MCP_TOKEN>` with QA's `MCP_TOKEN` from `.env`. |
| Extension: "Could not load manifest" | Load `apps\extension\.output\chrome-mv3` after `npm run build -w @pangash/extension`. |
| Extension can't reach the server | Check Options: server URL `http://localhost:3847`, correct `INGEST_KEY`, and the web app running. |
| Extension recording has no video | Start recording from the toolbar icon click so tab capture is allowed, and always press **Stop** to finish it. Use the **Finish recording** button if the viewer says it was never finished. |
| MCP server not listed in Cursor | Run `npm run mcp:build`, check the path in `mcp.json`, and reload Cursor. |
| Secrets lost | Edit `.env` and restart the web app. `npm run setup` never overwrites existing values. |

## Stop

Press Ctrl+C in the `pangash run` terminal to stop the web app, demo shop and tunnel. Then, to stop the containers:

```powershell
pangash stop              # docker compose down; recordings are kept
# or: docker compose stop
```

Don't run `docker compose down -v` (or `pangash stop --wipe --yes`). It deletes the Postgres volume and every recording in it.
