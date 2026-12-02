import type { AnnotationShape, EventCounts, JsonValue, PageInfo, PangashEvent } from "@pangash/schema";
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  annotations,
  assets,
  comments,
  events,
  recordings,
  uploadBatches,
} from "./schema";
import * as schema from "./schema";

export type PangashDatabase = NodePgDatabase<typeof schema>;
export type RecordingRow = typeof recordings.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;
export type AnnotationRow = typeof annotations.$inferSelect;

export type EventQuery = {
  types?: string[];
  after?: number;
  limit: number;
  tFrom?: number;
  tTo?: number;
  q?: string;
};

function eventFilters(recordingId: string, query: Omit<EventQuery, "limit" | "after">, after?: number) {
  const parts = [eq(events.recordingId, recordingId)];
  if (query.types && query.types.length > 0) parts.push(inArray(events.type, query.types));
  if (query.tFrom !== undefined) parts.push(gte(events.t, query.tFrom));
  if (query.tTo !== undefined) parts.push(lte(events.t, query.tTo));
  if (after !== undefined) parts.push(gt(events.seq, after));
  if (query.q) {
    const escaped = query.q.replace(/[\\%_]/g, (char) => `\\${char}`);
    parts.push(sql`${events.data}::text ILIKE ${"%" + escaped + "%"}`);
  }
  return and(...parts);
}

export async function insertRecording(
  db: PangashDatabase,
  row: typeof recordings.$inferInsert,
): Promise<void> {
  await db.insert(recordings).values(row);
}

export async function findRecording(db: PangashDatabase, id: string): Promise<RecordingRow | null> {
  const [row] = await db.select().from(recordings).where(eq(recordings.id, id)).limit(1);
  return row ?? null;
}

export async function patchRecording(
  db: PangashDatabase,
  id: string,
  patch: Partial<typeof recordings.$inferInsert>,
): Promise<void> {
  await db.update(recordings).set(patch).where(eq(recordings.id, id));
}

export async function listRecordings(
  db: PangashDatabase,
  limit: number,
  before?: string,
): Promise<RecordingRow[]> {
  const where = before ? lt(recordings.createdAt, before) : undefined;
  return db.select().from(recordings).where(where).orderBy(desc(recordings.createdAt)).limit(limit);
}

export async function countEvents(db: PangashDatabase, recordingId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(events)
    .where(eq(events.recordingId, recordingId));
  return Number(row?.n ?? 0);
}

export async function findBatch(
  db: PangashDatabase,
  recordingId: string,
  batchSeq: number,
): Promise<boolean> {
  const [row] = await db
    .select({ batchSeq: uploadBatches.batchSeq })
    .from(uploadBatches)
    .where(and(eq(uploadBatches.recordingId, recordingId), eq(uploadBatches.batchSeq, batchSeq)))
    .limit(1);
  return Boolean(row);
}

export async function insertBatch(
  db: PangashDatabase,
  recordingId: string,
  batchSeq: number,
): Promise<boolean> {
  const inserted = await db
    .insert(uploadBatches)
    .values({ recordingId, batchSeq })
    .onConflictDoNothing()
    .returning({ batchSeq: uploadBatches.batchSeq });
  return inserted.length > 0;
}

export async function existingSeqs(
  db: PangashDatabase,
  recordingId: string,
  seqs: number[],
): Promise<Set<number>> {
  if (seqs.length === 0) return new Set();
  const rows = await db
    .select({ seq: events.seq })
    .from(events)
    .where(and(eq(events.recordingId, recordingId), inArray(events.seq, seqs)));
  return new Set(rows.map((row) => row.seq));
}

export async function insertEvents(db: PangashDatabase, recordingId: string, items: PangashEvent[]): Promise<void> {
  if (items.length === 0) return;
  await db.insert(events).values(
    items.map((event) => ({
      recordingId,
      seq: event.seq,
      t: event.t,
      type: event.type,
      data: event,
      status: event.type === "network" ? (event.status ?? null) : null,
      host: event.type === "network" ? event.host : null,
      level: event.type === "console" ? event.level : null,
    })),
  );
}

export async function listEvents(
  db: PangashDatabase,
  recordingId: string,
  query: EventQuery,
): Promise<{ events: PangashEvent[]; total: number; nextAfterSeq: number | null }> {
  const filter = eventFilters(recordingId, query);
  const pageFilter = eventFilters(recordingId, query, query.after);
  const [countRow] = await db.select({ n: sql<number>`count(*)::int` }).from(events).where(filter);
  const rows = await db
    .select({ data: events.data, seq: events.seq })
    .from(events)
    .where(pageFilter)
    .orderBy(asc(events.seq))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const nextAfterSeq = rows.length > query.limit ? (page[page.length - 1]?.seq ?? null) : null;
  return {
    events: page.map((row) => row.data),
    total: Number(countRow?.n ?? 0),
    nextAfterSeq,
  };
}

export async function allEvents(db: PangashDatabase, recordingId: string): Promise<PangashEvent[]> {
  const rows = await db
    .select({ data: events.data })
    .from(events)
    .where(eq(events.recordingId, recordingId))
    .orderBy(asc(events.seq));
  return rows.map((row) => row.data);
}

export async function findEvent(
  db: PangashDatabase,
  recordingId: string,
  seq: number,
): Promise<PangashEvent | null> {
  const [row] = await db
    .select({ data: events.data })
    .from(events)
    .where(and(eq(events.recordingId, recordingId), eq(events.seq, seq)))
    .limit(1);
  return row?.data ?? null;
}

export async function saveEvent(db: PangashDatabase, recordingId: string, event: PangashEvent): Promise<void> {
  await db
    .update(events)
    .set({
      data: event,
      t: event.t,
      type: event.type,
      status: event.type === "network" ? (event.status ?? null) : null,
      host: event.type === "network" ? event.host : null,
      level: event.type === "console" ? event.level : null,
    })
    .where(and(eq(events.recordingId, recordingId), eq(events.seq, event.seq)));
}

export async function insertAsset(db: PangashDatabase, row: typeof assets.$inferInsert): Promise<void> {
  await db.insert(assets).values(row);
}

export async function findAsset(db: PangashDatabase, id: string): Promise<AssetRow | null> {
  const [row] = await db.select().from(assets).where(eq(assets.id, id)).limit(1);
  return row ?? null;
}

export async function patchAsset(
  db: PangashDatabase,
  id: string,
  patch: Partial<typeof assets.$inferInsert>,
): Promise<void> {
  await db.update(assets).set(patch).where(eq(assets.id, id));
}

export async function listAssetKeys(db: PangashDatabase, recordingId: string): Promise<string[]> {
  const rows = await db.select({ key: assets.key }).from(assets).where(eq(assets.recordingId, recordingId));
  return rows.map((row) => row.key);
}

export async function insertComment(db: PangashDatabase, row: typeof comments.$inferInsert): Promise<void> {
  await db.insert(comments).values(row);
}

export async function listComments(db: PangashDatabase, recordingId: string): Promise<CommentRow[]> {
  return db
    .select()
    .from(comments)
    .where(and(eq(comments.recordingId, recordingId), eq(comments.deleted, false)))
    .orderBy(asc(comments.createdAt));
}

export async function countComments(db: PangashDatabase, recordingId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(comments)
    .where(and(eq(comments.recordingId, recordingId), eq(comments.deleted, false)));
  return Number(row?.n ?? 0);
}

export async function countRecentCommentsByIp(
  db: PangashDatabase,
  ipHash: string,
  sinceIso: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(comments)
    .where(and(eq(comments.ipHash, ipHash), gte(comments.createdAt, sinceIso)));
  return Number(row?.n ?? 0);
}

export async function findComment(db: PangashDatabase, id: string): Promise<CommentRow | null> {
  const [row] = await db.select().from(comments).where(eq(comments.id, id)).limit(1);
  return row ?? null;
}

export async function markCommentDeleted(db: PangashDatabase, id: string): Promise<void> {
  await db.update(comments).set({ deleted: true }).where(eq(comments.id, id));
}

export async function findAnnotation(
  db: PangashDatabase,
  screenshotId: string,
): Promise<AnnotationRow | null> {
  const [row] = await db.select().from(annotations).where(eq(annotations.screenshotId, screenshotId)).limit(1);
  return row ?? null;
}

export async function listAnnotations(db: PangashDatabase, recordingId: string): Promise<AnnotationRow[]> {
  return db.select().from(annotations).where(eq(annotations.recordingId, recordingId));
}

export async function saveAnnotation(
  db: PangashDatabase,
  row: {
    screenshotId: string;
    recordingId: string;
    revision: number;
    shapes: AnnotationShape[];
    updatedAt: string;
  },
): Promise<void> {
  await db
    .insert(annotations)
    .values(row)
    .onConflictDoUpdate({
      target: annotations.screenshotId,
      set: {
        revision: row.revision,
        shapes: row.shapes,
        updatedAt: row.updatedAt,
        recordingId: row.recordingId,
      },
    });
}

export async function deleteRecording(db: PangashDatabase, id: string): Promise<void> {
  await db.delete(recordings).where(eq(recordings.id, id));
}

export async function recordingsOlderThan(db: PangashDatabase, cutoffIso: string): Promise<string[]> {
  const rows = await db
    .select({ id: recordings.id })
    .from(recordings)
    .where(lt(recordings.createdAt, cutoffIso));
  return rows.map((row) => row.id);
}

export type RecordingInsert = {
  id: string;
  kind: string;
  source: string;
  status: string;
  title: string;
  description?: string;
  createdAt: string;
  startedAtEpochMs: number;
  durationMs: number;
  page: PageInfo;
  device: Record<string, unknown>;
  sandbox?: Record<string, unknown>;
  extension?: Record<string, unknown>;
  metadata: Record<string, JsonValue>;
  counts: EventCounts;
  editTokenHash: string;
  schemaVersion: string;
};
