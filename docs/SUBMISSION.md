# Domain 8 submission checklist — Pangash

**Deadline:** 18 Dec 2026, 1:00 PM BDT

## Product claim

Sandboxed browser debug agent: reproduce bugs in Dockerized Chromium, capture DevTools telemetry, share sessions, expose read-only evidence to Cursor via MCP — host FS/secrets stay out.

## Checklist

- [ ] Cold start from README works on a clean machine
- [ ] `npm run docker:smoke` → HeadlessChrome JSON on CDP port
- [ ] Capture failing page → console + network + screenshot
- [ ] Share link (incognito) shows same console/network
- [ ] Cursor MCP answers “why did this fail?” from session evidence
- [ ] Isolation note present (`docs/ISOLATION.md`)
- [ ] Architecture / Domain 8 note in README or this file
- [ ] Demo video ≤ 3–5 min: capture → share → MCP
- [ ] No AGPL Crikket code; original Pangash implementation

## Architecture (Domain 8)

```
Cursor agent --MCP(stdio)--> @pangash/mcp --HTTP--> apps/web API
                                                      |        \
                                                      |         +--> SQLite + data/sessions artifacts
                                                      +--> Docker Chromium (CDP collectors)
```

## Demo script (≤5 min)

1. Start Docker smoke + `npm run dev`
2. `/sessions/new` → create & start against `/fixtures/fail.html` → stop
3. Show console error + 404 network + screenshot
4. Create share link → open in private window
5. Cursor: `get_session_summary` → cite failure evidence
