# Track 03 environment

No new server variables. The extension stores these in `chrome.storage.local`:

| Name | Local value |
| --- | --- |
| `WEB_URL` | `http://localhost:3847` |
| `INGEST_KEY` | same value as the repo `.env` |

The unpacked build reads neither `.env` nor the worker. Options → Test connection checks the web app.
