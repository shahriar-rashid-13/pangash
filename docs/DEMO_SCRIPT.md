# Pangash demo script (3 minutes)

**Before recording:** start Docker Desktop. Then run `docker compose up -d`, `npm run dev:all` and `npm run mcp:build`, and confirm the Pangash MCP shows as connected in Cursor. Load the extension and set its `INGEST_KEY`. Open the demo shop at <http://localhost:4010>. Use a clean browser profile and close unrelated tabs. Have the golden replay <http://localhost:3847/r/goldenSandbox0000000001> open in a backup tab.

## 0:00–0:25 — Problem and intro

**Screen:** Pangash home page.
**Say:** "When someone reports 'checkout is broken', the developer gets a sentence and no evidence. Pangash — Sandboxed browser debug agent with team replay + Cursor MCP — records the video together with the DevTools console, network, actions and errors on one timeline. It turns that into a replay link the team can comment on, and lets Cursor read the same evidence through MCP."

## 0:25–1:15 — Capture the checkout bug

**Screen:** Extension path (or sandbox, see the alternative below).
1. On the demo shop, click the Pangash extension icon and choose **Record tab**.
2. Click **Place order**. Nothing completes. Point out the error text on the page.
3. Click **Stop**. The replay opens automatically.

**Say:** "I'm recording my tab with the Pangash extension. It uses Chrome's debugger protocol, so it captures the same console and network data DevTools sees. I press Place order, it fails, and I stop."

**Alternative (sandbox):** open <http://localhost:3847/sandbox>, enter `http://host.docker.internal:4010`, click **Start sandbox**, press **Place order**, click **Flag moment**, then **Stop**. **Say:** "The sandbox runs the page in headless Chromium inside a locked-down Docker container, with an egress proxy, so untrusted pages never touch my machine."

## 1:15–2:05 — Synced replay, share, comment

**Screen:** The replay at `/r/<id>`.
1. Play the video. Open the **Console** tab and click the `TypeError`; the video jumps to that moment.
2. Open the **Network** tab, click the failed `POST /api/orders` (500), and show the response body `coupon_service_unavailable`. Mention the 404 promo image.
3. Open **Actions** to show the "Place order" click as a plain-language step.
4. Click **Copy link** and open the link in another browser profile.
5. In **Comments**, add a comment at the failure time, e.g. "Order fails here: coupons service 500". Click it to jump back.

**Say:** "Video, console, network and actions share one clock, so clicking any event seeks the video. The network tab shows the order request failed with a 500 from the coupon service, and right after that the script throws. Anyone with this link can watch the replay, and my teammate can leave a comment pinned to the exact moment."

## 2:05–2:50 — Diagnose with Cursor via MCP

**Screen:** Cursor chat with the Pangash MCP enabled.
1. Click **Copy MCP prompt** on the replay and paste it into Cursor, or ask:
   > Here is a Pangash recording: http://localhost:3847/r/<id> — find why Place order does nothing and propose a fix.
2. Let Cursor call tools such as `get_recording`, `get_console_logs`, `get_network_requests` and `get_network_request_body`.
3. Show the answer pointing at the 500 `coupon_service_unavailable` and the following `TypeError`.

**Say:** "Now I hand the same recording to Cursor. Through the Pangash MCP server it reads the console, the failed request and its body, and the user steps, then explains the root cause and suggests a fix, all from recorded evidence. The MCP tools are read-only."

## 2:50–3:00 — Wrap-up

**Screen:** Architecture diagram from [ARCHITECTURE.md](ARCHITECTURE.md), or the replay.
**Say:** "Pangash captures bugs from a Docker sandbox or your own Chrome tab, replays them in sync for the team, and gives AI coding agents the evidence they need. It's local-first, free to run, and built for developers who are tired of 'it doesn't work'."

**Fallback:** if a live capture misbehaves, switch to the golden replay <http://localhost:3847/r/goldenSandbox0000000001> and continue from 1:15.
