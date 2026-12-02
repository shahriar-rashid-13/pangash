import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { loadEnv, repoRoot } from "./load-env.mjs";

loadEnv();
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is missing.");
  process.exit(1);
}

const fixtureDir = path.join(repoRoot, "packages", "schema", "fixtures");
const recording = JSON.parse(readFileSync(path.join(fixtureDir, "golden-sandbox.recording.json"), "utf8"));
const events = JSON.parse(readFileSync(path.join(fixtureDir, "golden-sandbox.events.json"), "utf8"));
const id = recording.id;
const key = `rec/${id}/video/seg0.mp4`;
const blobRoot = path.resolve(repoRoot, process.env.BLOB_DIR || path.join("data", "blobs"));
const file = path.join(blobRoot, ...key.split("/"));
mkdirSync(path.dirname(file), { recursive: true });
const source = path.join(fixtureDir, "golden.mp4");
if (!existsSync(source)) {
  console.error("Missing packages/schema/fixtures/golden.mp4");
  process.exit(1);
}
copyFileSync(source, file);
const size = statSync(file).size;
writeFileSync(`${file}.meta.json`, JSON.stringify({ contentType: "video/mp4" }));
recording.video.segments[0].asset = { key };
recording.video.segments[0].sizeBytes = size;

const editToken = "golden-seed-edit-token";
const editTokenHash = createHash("sha256").update(editToken).digest("hex");
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query("DELETE FROM recordings WHERE id = $1", [id]);
await client.query(
  `INSERT INTO recordings (
     id, kind, source, status, title, created_at, started_at_epoch_ms, ended_at_epoch_ms,
     duration_ms, page, device, sandbox, extension, metadata, counts, video, screenshots,
     edit_token_hash, schema_version
   ) VALUES (
     $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,NULL,$13::jsonb,$14::jsonb,$15::jsonb,'[]'::jsonb,$16,$17
   )`,
  [
    id,
    recording.kind,
    recording.source,
    "ready",
    recording.title,
    recording.createdAt,
    recording.startedAtEpochMs,
    recording.endedAtEpochMs,
    recording.durationMs,
    JSON.stringify(recording.page),
    JSON.stringify(recording.device),
    JSON.stringify(recording.sandbox),
    JSON.stringify(recording.metadata),
    JSON.stringify(recording.counts),
    JSON.stringify(recording.video),
    editTokenHash,
    recording.schemaVersion,
  ],
);
for (const event of events) {
  await client.query(
    `INSERT INTO events (recording_id, seq, t, type, data, status, host, level)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)`,
    [
      id,
      event.seq,
      event.t,
      event.type,
      JSON.stringify(event),
      event.type === "network" ? (event.status ?? null) : null,
      event.type === "network" ? event.host : null,
      event.type === "console" ? event.level : null,
    ],
  );
}
await client.query(
  `INSERT INTO assets (id, recording_id, kind, key, content_type, size_bytes, meta, created_at)
   VALUES ($1,$2,'video-segment',$3,'video/mp4',$4,'{"status":"complete"}'::jsonb,$5)
   ON CONFLICT (id) DO UPDATE SET size_bytes = EXCLUDED.size_bytes, key = EXCLUDED.key`,
  ["seg0", id, key, size, recording.createdAt],
);
await client.end();
console.log(`Seeded ${id}`);
console.log(`Video bytes: ${size}`);
console.log(`Edit token: ${editToken}`);
console.log(`Open ${process.env.PUBLIC_WEB_URL || "http://localhost:3847"}/api/v1/recordings/${id}`);
