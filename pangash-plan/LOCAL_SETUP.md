# Pangash — Local Setup (Windows, 100% free, no card)

For: Gopaal's PC, `C:\Users\Alif\Documents\pangash`, Cursor desktop, PowerShell. Everything below is free. Nothing here asks for a card. (Commands are PowerShell; use **PowerShell 7** if you can: `winget install Microsoft.PowerShell`, then run `pwsh`.)

**What runs where:** Postgres + the sandbox worker run in **Docker Desktop**; the Next.js web app, the MCP server and the demo shop run **on Windows via Node**; the extension is **loaded unpacked** in Chrome; video/screenshots are stored as plain files in `data\blobs`. AI is **not** part of the core setup (it is the last optional item — see §9).

> Items marked **(verify)** are things I could not test on your machine (I never touch it) — if one fails, the troubleshooting section says what to try, and `npm run doctor` (after Track 01 lands) checks most of them for you.

---

## 1. Check your machine (2 min)
```powershell
winget --version                         # App Installer; if missing: update "App Installer" in Microsoft Store
Get-ComputerInfo | Select-Object OsName, OsVersion, CsTotalPhysicalMemory
```
Needs: Windows 10 22H2 or Windows 11 (64-bit), **≥ 8 GB RAM (16 GB recommended)**, ~15 GB free disk, virtualization enabled in BIOS/UEFI (Task Manager → Performance → CPU → "Virtualization: Enabled"). If it says Disabled, enable "Intel VT-x / AMD-V (SVM)" in BIOS first.

## 2. Install the tools (all free)
Run in an **Administrator** PowerShell for steps that say so; the rest in a normal one. Close and reopen the terminal after installs so PATH updates.
```powershell
# 2.1 Git, Node.js LTS, Chrome (skip any you already have)
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e          # Node 22+ required
winget install --id Google.Chrome -e

# 2.2 WSL2 (Administrator PowerShell) — required by Docker Desktop
wsl --install                                      # then REBOOT when asked
wsl --update

# 2.3 Docker Desktop (Administrator PowerShell or normal; reboot/sign-out may be requested)
winget install --id Docker.DockerDesktop -e
```
Then: start **Docker Desktop** from the Start menu → accept the terms (**Docker Personal is free for personal use and for companies with < 250 employees AND < $10 M revenue**; if SJ Innovation is above that, use Rancher Desktop or Podman Desktop instead — tell me and I'll adjust the compose notes) → *Settings → General → "Use the WSL 2 based engine" = on* → you can skip the sign-in (not required). Wait until the whale icon says "Engine running".
```powershell
docker version
docker compose version                    # must be v2.20+ (the compose file uses `include`)
docker run --rm hello-world               # pulls a tiny image; proves containers work
node --version; npm --version; git --version
```
Optional installs you'll want later:
```powershell
winget install --id Gyan.FFmpeg -e        # only needed if the fixture generator can't use its bundled ffmpeg-static
winget install --id Cloudflare.cloudflared -e   # ONLY for the optional deploy phase (Track 08)
winget install --id Ollama.Ollama -e      # ONLY for the optional AI stretch (§9)
```
Cursor is already installed. Recommended Cursor settings: allow terminal commands for agents you trust; keep **MCP** enabled (Settings → MCP).

**Git setup (once):**
```powershell
git config --global core.autocrlf input
git config --global core.longpaths true
git config --global init.defaultBranch main
```

**Optional but recommended — cap WSL memory** so Docker doesn't eat the PC: create/edit `%UserProfile%\.wslconfig`:
```ini
[wsl2]
memory=6GB
processors=4
```
then `wsl --shutdown` and restart Docker Desktop.

**Windows Firewall (one-time, Administrator PowerShell)** — the sandbox container must reach the web app on your PC at `host.docker.internal:3847`. Windows may prompt "Allow Node.js…" the first time `npm run dev` starts: tick **Private networks** and Allow. If `npm run doctor` still says the container can't reach the host **(verify)**:
```powershell
New-NetFirewallRule -DisplayName "Pangash web 3847 (local only)" -Direction Inbound -Protocol TCP -LocalPort 3847 `
  -Action Allow -Profile Any -RemoteAddress 172.16.0.0/12,192.168.0.0/16,10.0.0.0/8
```
(Limits access to private network ranges. Remove later with `Remove-NetFirewallRule -DisplayName "Pangash web 3847 (local only)"`.)

## 3. Get the code on `main` (Track 01 does the merge; you can also do it by hand)
```powershell
cd C:\Users\Alif\Documents\pangash
git status                    # should be clean
git fetch --all --prune
git log --oneline --graph --all -n 15
```
The existing phase 1→3 branches are one linear chain on top of `main`. **Do not force anything.** The simplest path is to paste `agent-briefs\paste\01-foundation-merge-schema-db.md` into a Cursor Agent chat — its Step A does the fast-forward merge, the `v0-phase3` tag and the safety push (it will push `main`, the tag and a `local-snapshot-*` branch to your private GitHub repo; that is part of the brief you're approving by pasting it).

## 4. First run (after Track 01 reaches G0)
```powershell
cd C:\Users\Alif\Documents\pangash
npm run setup          # creates .env with generated secrets, data\blobs, installs deps, applies DB migrations when Postgres is up
npm run doctor         # PASS/WARN/FAIL checklist with the exact fix for each failure
docker compose up -d   # Postgres (localhost:55432) + sandbox worker (localhost:8787) — first build takes a few minutes
docker compose ps      # both should be "running"/"healthy"
npm run dev            # web app on http://localhost:3847 (listens on 0.0.0.0 so the worker container can reach it)
```
Quick checks (new terminal):
```powershell
curl.exe http://localhost:3847/api/v1/health                      # use curl.exe — plain `curl` is an alias in Windows PowerShell 5.1
Invoke-RestMethod http://localhost:3847/api/v1/recordings/goldenSandbox0000000001
node scripts/ingest-smoke.mjs                                      # full ingest round trip incl. video upload
```
**No Docker yet?** The viewer still works from the golden fixture: `npm run dev:fixture` → open `http://localhost:3847/r/goldenSandbox0000000001`.

Useful ports: web **3847**, worker **8787**, Postgres **55432**, demo shop **4010**. Check what's using a port: `Get-NetTCPConnection -LocalPort 3847 | Select-Object LocalPort, State, OwningProcess` then `Get-Process -Id <pid>`.

Stop everything (data kept): `docker compose stop` (never `docker compose down -v` — that deletes the database volume).

## 5. Use it — Phase 1 flow
1. **Demo target:** `npm run dev:demo` (shop with a deliberate checkout bug on `http://localhost:4010`).
2. **Sandbox source:** open `http://localhost:3847/sandbox` → URL `http://host.docker.internal:4010` (inside the container, `localhost` means the container itself) or any public site → *Start sandbox* → click around (try *Place order*) → *Flag moment* → *Stop*. You land on `http://localhost:3847/r/<id>`: video + Console / Network / Actions / Info, synced; click any entry to seek. **Copy link** gives the local share link (works in any browser profile on this PC).
3. **Extension source:** `npm run build:extension` → Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → choose `C:\Users\Alif\Documents\pangash\apps\extension\.output\chrome-mv3` → pin it → open its **Options**: Server URL `http://localhost:3847`, Ingest key = `INGEST_KEY` from your `.env` (open it with `notepad .env`) → *Test connection*. Open the demo shop in a normal tab → click the Pangash icon → **Record tab** → reproduce the bug → **Stop** → the recording opens in the viewer. Chrome will show "Pangash started debugging this browser" — expected (that's how DevTools-grade data is captured). Use a separate Chrome profile for demos.
4. **Cursor MCP (after Track 05):** add to `%USERPROFILE%\.cursor\mcp.json` (or `.cursor\mcp.json` in the repo) — forward slashes in the path:
```json
{ "mcpServers": {
    "pangash": { "command": "node",
                 "args": ["C:/Users/Alif/Documents/pangash/packages/mcp/dist/bin.js"],
                 "env": { "PANGASH_URL": "http://localhost:3847", "PANGASH_TOKEN": "<MCP_TOKEN from .env>" } },
    "pangash-http": { "url": "http://localhost:3847/api/mcp", "headers": { "Authorization": "Bearer <MCP_TOKEN from .env>" } } } }
```
Run `npm run build:mcp` once, restart Cursor (or toggle the server in Settings → MCP). Then ask the agent: *"Here is a Pangash recording: http://localhost:3847/r/<id> — find why Place order does nothing."*
5. **Optional Slack / GitHub push (free):** Slack → your workspace → *Apps → Incoming Webhooks* (create one; free) → put the URL in `.env` as `SLACK_WEBHOOK_URL`. GitHub → *Settings → Developer settings → Fine-grained tokens* (free) with *Issues: read & write* on one repo → `GITHUB_TOKEN`, `GITHUB_REPO=owner/name`. Nothing is sent unless you click the button.

## 6. Running several Cursor agents at once (git worktrees)
One checkout can't have several branches at once, so each track gets its own worktree:
```powershell
cd C:\Users\Alif\Documents\pangash
git worktree add ..\pangash-wt-02 -b track/02-sandbox-worker main
cd ..\pangash-wt-02
npm install                       # one worktree at a time (CPU/disk)
Copy-Item ..\pangash\.env .env    # reuse the same secrets
cursor .                          # new Cursor window → paste the track brief into an Agent chat
```
All worktrees share the same Docker Postgres and worker. Each web dev server needs its own port (`npm run dev -- -p 3804`) — except when the sandbox is involved (must be 3847). List/remove worktrees: `git worktree list`, `git worktree remove ..\pangash-wt-02` (only after the branch is merged).

## 7. Troubleshooting
| Symptom | Fix |
| --- | --- |
| `docker: error during connect` / engine not running | Start Docker Desktop; wait for "Engine running". `wsl --status`; `wsl --update`; reboot. |
| Docker Desktop says "WSL 2 installation is incomplete" / "Virtualization disabled" | `wsl --install` (admin) + reboot; enable VT-x/SVM in BIOS. |
| Docker/WSL eats RAM, PC slow | `%UserProfile%\.wslconfig` limits (§2); `wsl --shutdown`; fewer parallel agents. |
| Container exits with `exec format error` or `\r: command not found` | CRLF line endings leaked into a `.sh`/Dockerfile. `git config --global core.autocrlf input`, then `git add --renormalize .` and re-checkout the file; `.gitattributes` forces LF. |
| Sandbox page says worker unreachable | `docker compose ps`, `docker compose logs --tail 100 worker`, `curl.exe http://localhost:8787/healthz`. |
| Worker can't upload / "ECONNREFUSED host.docker.internal:3847" | The web app must be running with `npm run dev` (binds 0.0.0.0); allow it in Windows Firewall (§2); `docker compose exec worker sh -c "wget -qO- http://host.docker.internal:3847/api/v1/health"`. |
| Sandbox can't open `http://localhost:4010` | Inside the container use `http://host.docker.internal:4010` (it's on the default allowlist). |
| Port already in use | `Get-NetTCPConnection -LocalPort <port>` → `Get-Process -Id <pid>` → stop it, or change the port in `.env`. A local PostgreSQL install on 5432 is fine — we use 55432. |
| `npm install` fails with `gyp`/Visual Studio errors | We deliberately avoid native modules; if one slips in, tell the owning agent the package name (or install "Visual Studio Build Tools" with the C++ workload as a last resort). |
| Path too long / `ENAMETOOLONG` | `git config --global core.longpaths true`; keep the repo at the short path above. |
| Extension: "Could not load manifest" | Load the **`.output\chrome-mv3`** folder (after `npm run build:extension`), not the repo root. |
| Extension: network blocked / CORS errors in its console | Re-check Options → Server URL = `http://localhost:3847`; the web app must be running. |
| Video won't seek / plays from start | Blob route must support HTTP Range (Track 01 test covers it) — try `curl.exe -I -H "Range: bytes=0-99" <video url>` → expect `206`. |
| Recording shows no video from the extension | Chrome shows a tab-capture permission only on user gesture: click the toolbar icon (not the shortcut) the first time. |
| Antivirus/Defender makes `npm install`/Docker slow | Optionally exclude `C:\Users\Alif\Documents\pangash\node_modules` (Windows Security → Virus & threat protection → Exclusions). |
| Lost/rotated secrets | Edit `.env`; restart `npm run dev`; reload the extension Options with the new `INGEST_KEY`. `npm run setup` never overwrites an existing `.env`. |
| Want a clean slate | `docker compose stop`; delete the `data\` folder and drop the DB only if you really want to lose recordings: `docker compose down -v` (**destroys all recordings in Postgres**). |

## 8. Daily commands cheat sheet
```powershell
docker compose up -d        # start Postgres + worker
npm run dev                 # web (3847)
npm run dev:demo            # demo shop (4010)
npm run doctor              # health checklist
npm test; npm run typecheck; npm run lint
docker compose logs -f worker
docker compose stop         # end of day
```
(`npm run dev:all` — from Track 06 — starts everything above in one terminal.)

## 9. Optional, LAST: AI (not needed for anything above)
Only after everything else works (planned for ~15 Dec at the earliest). Free & local: `winget install --id Ollama.Ollama -e`, then `ollama pull llama3.2:3b` (small; needs ~4 GB RAM) or `qwen2.5:7b` (needs ≥ 8 GB free RAM/VRAM) and in `.env` set `AI_PROVIDER=ollama`, `AI_BASE_URL=http://localhost:11434`, `AI_MODEL=<model>`. Or free API tiers with **no card**: Google AI Studio (Gemini) or Groq — create an API key in their console and set `AI_PROVIDER=gemini|groq`, `AI_API_KEY=…` (Gemini may ask for phone verification). With `AI_PROVIDER=none` (default) the product is unchanged.

## 10. Optional, LAST: public URL for the hackathon (Track 08)
Needs free, **no-card** accounts: **Vercel** (Hobby), **Neon** (or Supabase), **Supabase** (Storage), plus `cloudflared` (no account). Track 08 writes the click-by-click runbook in `infra\deploy\README.md`. **If any sign-up asks for a card, stop** — the plan has a documented fallback.
