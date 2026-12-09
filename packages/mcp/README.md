# @pangash/mcp

Read-only MCP tools so Cursor (or any MCP client) can inspect Pangash recordings by id or `/r/{id}` link.

## Tools

`get_recording`, `get_console_logs`, `get_network_requests`, `get_network_request_body`, `get_user_events`, `get_events`, `get_metadata`, `get_screenshots`, `get_frames` (not available yet), `list_recordings` (needs token).

## Build

```powershell
npm run mcp:build
```

## Cursor (Windows)

Project file: [docs/mcp.json](../../docs/mcp.json) or `%USERPROFILE%\.cursor\mcp.json`:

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

Use forward slashes in `args`. Restart Cursor / toggle MCP after editing.

## Demo prompt

> Here is a Pangash recording: http://localhost:3847/r/goldenSandbox0000000001 — find why Place order does nothing and propose a fix.

With fixture mode (`npm run dev:fixture`) the golden recording answers that story without Docker.
