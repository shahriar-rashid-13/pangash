import { rmSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { loadEnv, repoRoot } from "./load-env.mjs";

loadEnv();
const arg = process.argv.find((item) => item.startsWith("--older-than"));
const inline = process.argv.find((item) => /^\d+d$/.test(item));
const spec = arg?.includes("=") ? arg.split("=")[1] : inline ?? process.argv[process.argv.indexOf("--older-than") + 1];
const match = /^(\d+)d$/.exec(spec ?? "");
if (!match) {
  console.error("Usage: npm run cleanup -- --older-than 30d");
  process.exit(1);
}
const days = Number(match[1]);
const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const rows = await client.query("SELECT id FROM recordings WHERE created_at < $1", [cutoff]);
const blobRoot = path.resolve(repoRoot, process.env.BLOB_DIR || path.join("data", "blobs"));
for (const row of rows.rows) {
  await client.query("DELETE FROM recordings WHERE id = $1", [row.id]);
  rmSync(path.join(blobRoot, "rec", row.id), { recursive: true, force: true });
  console.log(`deleted ${row.id}`);
}
await client.end();
console.log(`Removed ${rows.rowCount} recording(s) older than ${days} days.`);
