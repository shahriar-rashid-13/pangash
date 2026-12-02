import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import type { PangashDatabase } from "./repo";

export * from "./schema";
export * from "./repo";

export type DbDriver = "pg" | "neon";

export function createDb(options?: { driver?: string; url?: string }): PangashDatabase {
  const driver = options?.driver ?? process.env.DB_DRIVER ?? "pg";
  const url = options?.url ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  if (driver === "neon") {
    const sql = neon(url);
    return drizzleNeon(sql, { schema }) as unknown as PangashDatabase;
  }
  if (driver !== "pg") throw new Error(`Unknown DB_DRIVER ${driver}`);
  const pool = new Pool({ connectionString: url });
  return drizzlePg(pool, { schema });
}
