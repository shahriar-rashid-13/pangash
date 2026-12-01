# Pangash isolation model

Pangash keeps **host filesystem and secrets outside** the browser sandbox.

## Boundaries

| Layer | Trust | Notes |
| --- | --- | --- |
| Docker Chromium | Untrusted page under test | Per-session container; CPU/RAM/TTL caps; CDP only on `127.0.0.1` host port |
| Capture / web API | Local operator | Talks to Docker + stores artifacts under `PANGASH_STORAGE_PATH` |
| Share links | Read-only guests | Console/network/DOM/screenshots only; revoke/expiry enforced |
| MCP (`@pangash/mcp`) | Read-only agent | Lists sessions + artifacts via HTTP API; **no** host FS tools; **no** navigate/click/type |

## Resource limits

- `PANGASH_SESSION_MAX_CPU` / `PANGASH_SESSION_MAX_MEMORY` applied to each session container
- `PANGASH_SESSION_MAX_DURATION_SEC` auto-stops collectors + container
- CDP published only to loopback host ports in `PANGASH_CDP_PORT_START`–`END`

## Redaction

Network header capture redacts `Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key`, and `Proxy-Authorization` before persistence.

## Out of scope (by design)

- Chrome extension / full PC remote desktop
- Public multi-tenant SaaS
- MCP browser-control tools (stretch only)
