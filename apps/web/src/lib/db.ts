import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { getConfig } from "./config";
import type { SessionRecord, SessionStatus } from "./types";

type GlobalDb = {
  pangashDb?: Database.Database;
};

function openDb(): Database.Database {
  const g = globalThis as typeof globalThis & GlobalDb;
  if (g.pangashDb) return g.pangashDb;

  const { dbPath, storagePath } = getConfig();
  fs.mkdirSync(storagePath, { recursive: true });
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      target_url TEXT NOT NULL,
      status TEXT NOT NULL,
      container_id TEXT,
      container_name TEXT,
      cdp_port INTEGER,
      error TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      stopped_at TEXT,
      expires_at TEXT
    );
    CREATE TABLE IF NOT EXISTS share_links (
      token TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_share_session ON share_links(session_id);
  `);

  g.pangashDb = db;
  return db;
}

function rowToSession(row: Record<string, unknown>): SessionRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    targetUrl: String(row.target_url),
    status: row.status as SessionStatus,
    containerId: row.container_id ? String(row.container_id) : null,
    containerName: row.container_name ? String(row.container_name) : null,
    cdpPort: typeof row.cdp_port === "number" ? row.cdp_port : row.cdp_port != null ? Number(row.cdp_port) : null,
    error: row.error ? String(row.error) : null,
    createdAt: String(row.created_at),
    startedAt: row.started_at ? String(row.started_at) : null,
    stoppedAt: row.stopped_at ? String(row.stopped_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
  };
}

export function insertSession(session: SessionRecord): SessionRecord {
  const db = openDb();
  db.prepare(
    `INSERT INTO sessions (
      id, title, target_url, status, container_id, container_name, cdp_port,
      error, created_at, started_at, stopped_at, expires_at
    ) VALUES (
      @id, @title, @targetUrl, @status, @containerId, @containerName, @cdpPort,
      @error, @createdAt, @startedAt, @stoppedAt, @expiresAt
    )`,
  ).run(session);
  return session;
}

export function getSession(id: string): SessionRecord | null {
  const db = openDb();
  const row = db.prepare(`SELECT * FROM sessions WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToSession(row) : null;
}

export function listSessions(): SessionRecord[] {
  const db = openDb();
  const rows = db
    .prepare(`SELECT * FROM sessions ORDER BY created_at DESC`)
    .all() as Record<string, unknown>[];
  return rows.map(rowToSession);
}

export function updateSession(
  id: string,
  patch: Partial<
    Pick<
      SessionRecord,
      | "title"
      | "status"
      | "containerId"
      | "containerName"
      | "cdpPort"
      | "error"
      | "startedAt"
      | "stoppedAt"
      | "expiresAt"
    >
  >,
): SessionRecord | null {
  const current = getSession(id);
  if (!current) return null;

  const next: SessionRecord = {
    ...current,
    ...patch,
  };

  openDb()
    .prepare(
      `UPDATE sessions SET
        title = @title,
        status = @status,
        container_id = @containerId,
        container_name = @containerName,
        cdp_port = @cdpPort,
        error = @error,
        started_at = @startedAt,
        stopped_at = @stoppedAt,
        expires_at = @expiresAt
      WHERE id = @id`,
    )
    .run(next);

  return next;
}
