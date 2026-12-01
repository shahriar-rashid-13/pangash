# `@pangash/mcp`

Read-only Cursor MCP server for Pangash session evidence.

## Tools

| Tool | Purpose |
| --- | --- |
| `list_sessions` | List sessions + artifact counts |
| `get_console_logs` | Console artifacts for a session |
| `get_network_log` | Network artifacts (Authorization/cookies redacted upstream) |
| `get_dom_snapshot` | DOM snapshot index metadata |
| `get_screenshots` | Screenshot metadata + local API URLs |
| `get_session_summary` | Compact summary: errors + failed requests first |

No host filesystem tools. No browser control (navigate/click/type) — capture-only.

## Prerequisites

1. Pangash web API running (`npm run dev` → `http://127.0.0.1:3847`)
2. At least one captured session with artifacts

## Build & run

```bash
npm install
npm run mcp:build
# stdio server (Cursor launches this):
node packages/mcp/dist/index.js
```

Env:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PANGASH_API_BASE` | `http://127.0.0.1:3847` | Pangash web API origin |

## Cursor config

Copy from [`docs/mcp.json`](../../docs/mcp.json) into your Cursor MCP settings (paths relative to repo root):

```json
{
  "mcpServers": {
    "pangash": {
      "command": "node",
      "args": ["packages/mcp/dist/index.js"],
      "env": {
        "PANGASH_API_BASE": "http://127.0.0.1:3847"
      }
    }
  }
}
```

On Windows, prefer absolute paths for `args[0]` if Cursor cwd is not the repo root.

## Example agent question

> Why did session `<id>` fail? Use Pangash MCP only.

Expected: agent calls `get_session_summary` then cites console errors / failed requests from that session.
