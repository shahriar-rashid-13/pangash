# Schema change requests

`packages/schema/src/index.ts` and `docs/EVENT_SCHEMA.md` are the contract. Only Track 01 edits them.

Append a dated entry: who, what, why, proposed type diff. Track 01 reviews daily and lands accepted changes on `main`. Until then, build against a local workaround and mark it `TODO(schema-request)`.

Additive changes (new optional field, new event type) are a minor bump. Breaking changes are a major bump and need a migration note.

## Template

- Date:
- Who:
- What:
- Why:
- Proposed diff:

## Log

No requests yet.
