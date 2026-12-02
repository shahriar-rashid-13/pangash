import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { loadEnv, repoRoot } from "./load-env.mjs";

loadEnv();
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is missing. Run npm run setup.");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query(
  "CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at text NOT NULL)",
);
const dir = path.join(repoRoot, "packages", "db", "migrations");
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
for (const file of files) {
  const applied = await client.query("SELECT id FROM schema_migrations WHERE id = $1", [file]);
  if (applied.rowCount) {
    console.log(`skip ${file}`);
    continue;
  }
  const sql = readFileSync(path.join(dir, file), "utf8");
  const statements = sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const statement of statements) await client.query(statement);
  await client.query("INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2)", [
    file,
    new Date().toISOString(),
  ]);
  console.log(`applied ${file}`);
}
await client.end();
