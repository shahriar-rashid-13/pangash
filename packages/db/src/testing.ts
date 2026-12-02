import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema";
import type { PangashDatabase } from "./repo";

/** In-memory Postgres for unit tests. Pure WASM, no Docker. */
export async function createTestDb(): Promise<PangashDatabase> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  const sqlPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations/0001_init.sql");
  await client.exec(readFileSync(sqlPath, "utf8"));
  return drizzle(client, { schema }) as unknown as PangashDatabase;
}
