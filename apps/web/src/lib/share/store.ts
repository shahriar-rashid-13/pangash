import { nanoid } from "nanoid";
import { getConfig } from "../config";
import { getSession } from "../db";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export interface ShareLink {
  token: string;
  sessionId: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

type GlobalDb = { pangashDb?: Database.Database };

function openDb(): Database.Database {
  const g = globalThis as typeof globalThis & GlobalDb;
  if (g.pangashDb) {
    ensureShareTable(g.pangashDb);
    return g.pangashDb;
  }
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
  `);
  ensureShareTable(db);
  g.pangashDb = db;
  return db;
}

function ensureShareTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS share_links (
      token TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_share_session ON share_links(session_id);
  `);
}

function rowToShare(row: Record<string, unknown>): ShareLink {
  return {
    token: String(row.token),
    sessionId: String(row.session_id),
    createdAt: String(row.created_at),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
  };
}

export function createShareLink(opts: {
  sessionId: string;
  expiresInSec?: number | null;
}): ShareLink {
  if (!getSession(opts.sessionId)) {
    throw new Error("Session not found");
  }
  const token = nanoid(24);
  const createdAt = new Date().toISOString();
  const expiresAt =
    opts.expiresInSec == null
      ? null
      : new Date(Date.now() + opts.expiresInSec * 1000).toISOString();

  const link: ShareLink = {
    token,
    sessionId: opts.sessionId,
    createdAt,
    expiresAt,
    revokedAt: null,
  };

  openDb()
    .prepare(
      `INSERT INTO share_links (token, session_id, created_at, expires_at, revoked_at)
       VALUES (@token, @sessionId, @createdAt, @expiresAt, @revokedAt)`,
    )
    .run(link);

  return link;
}

export function listShareLinks(sessionId: string): ShareLink[] {
  const rows = openDb()
    .prepare(
      `SELECT * FROM share_links WHERE session_id = ? ORDER BY created_at DESC`,
    )
    .all(sessionId) as Record<string, unknown>[];
  return rows.map(rowToShare);
}

export function revokeShareLink(token: string): ShareLink | null {
  const existing = getShareLink(token);
  if (!existing) return null;
  const revokedAt = new Date().toISOString();
  openDb()
    .prepare(`UPDATE share_links SET revoked_at = ? WHERE token = ?`)
    .run(revokedAt, token);
  return { ...existing, revokedAt };
}

export function getShareLink(token: string): ShareLink | null {
  const row = openDb()
    .prepare(`SELECT * FROM share_links WHERE token = ?`)
    .get(token) as Record<string, unknown> | undefined;
  return row ? rowToShare(row) : null;
}

export function resolveValidShare(token: string): ShareLink | null {
  const link = getShareLink(token);
  if (!link) return null;
  if (link.revokedAt) return null;
  if (link.expiresAt && Date.parse(link.expiresAt) < Date.now()) return null;
  return link;
}
