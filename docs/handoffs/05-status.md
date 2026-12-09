# Track 05 status (Part 1 — MCP read tools)

Part 1 landed on the working tree: `@pangash/mcp` recording tools, stdio bin, and `POST/GET/DELETE /api/mcp` (Streamable HTTP, Bearer `MCP_TOKEN`).

## Tools

`get_recording`, `get_console_logs`, `get_network_requests`, `get_network_request_body`, `get_user_events`, `get_events`, `get_metadata`, `get_screenshots`, `list_recordings`, `get_frames` (explicit not-available).

## Check

```powershell
npm run mcp:build
npm test -w @pangash/mcp
# with npm run dev:fixture already up:
curl.exe -s -X POST http://localhost:3847/api/mcp -H "Authorization: Bearer <MCP_TOKEN>" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2025-03-26\",\"capabilities\":{},\"clientInfo\":{\"name\":\"curl\",\"version\":\"0\"}}}"
```

Cursor config sample: `docs/mcp.json`.

## Not in this delivery

Copy-as-Markdown, sandbox control tools, Slack/GitHub push, AI (`packages/ai`).
