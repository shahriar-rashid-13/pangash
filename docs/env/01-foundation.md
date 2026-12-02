# Track 01 environment

No new public environment variables. Names and local defaults are the contract in `docs/EVENT_SCHEMA.md` section 9 and `.env.example`.

Internal details that are not env vars:

- Library cookie name: `pangash_library` (HMAC, httpOnly, signed with `BLOB_SIGNING_SECRET`).
- `comments.ip_hash` stores a SHA-256 of the client IP for the 10 posts / 5 minutes limit. The raw IP is not stored.
- `recordings.video` and `recordings.screenshots` are jsonb columns so the read API can return `Recording` without a second join. The public event schema is unchanged.
