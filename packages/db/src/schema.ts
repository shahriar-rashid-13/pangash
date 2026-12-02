import type {
  AiSummary,
  AnnotationShape,
  DeviceInfo,
  EventCounts,
  ExtensionInfo,
  JsonValue,
  PageInfo,
  PangashEvent,
  SandboxInfo,
  ScreenshotAsset,
  VideoInfo,
} from "@pangash/schema";
import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

export const recordings = pgTable(
  "recordings",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    source: text("source").notNull(),
    status: text("status").notNull(),
    failureReason: text("failure_reason"),
    title: text("title").notNull(),
    description: text("description"),
    createdAt: text("created_at").notNull(),
    startedAtEpochMs: bigint("started_at_epoch_ms", { mode: "number" }).notNull(),
    endedAtEpochMs: bigint("ended_at_epoch_ms", { mode: "number" }),
    durationMs: integer("duration_ms").notNull().default(0),
    page: jsonb("page").$type<PageInfo>().notNull(),
    device: jsonb("device").$type<DeviceInfo>().notNull(),
    sandbox: jsonb("sandbox").$type<SandboxInfo | null>(),
    extension: jsonb("extension").$type<ExtensionInfo | null>(),
    metadata: jsonb("metadata").$type<Record<string, JsonValue>>().notNull(),
    counts: jsonb("counts").$type<EventCounts>().notNull(),
    video: jsonb("video").$type<VideoInfo | null>(),
    screenshots: jsonb("screenshots").$type<ScreenshotAsset[]>().notNull().default([]),
    ai: jsonb("ai").$type<AiSummary | null>(),
    editTokenHash: text("edit_token_hash").notNull(),
    schemaVersion: text("schema_version").notNull(),
  },
  (table) => [index("recordings_created_at").on(table.createdAt)],
);

export const events = pgTable(
  "events",
  {
    recordingId: text("recording_id").notNull(),
    seq: integer("seq").notNull(),
    t: integer("t").notNull(),
    type: text("type").notNull(),
    data: jsonb("data").$type<PangashEvent>().notNull(),
    status: integer("status"),
    host: text("host"),
    level: text("level"),
  },
  (table) => [
    primaryKey({ columns: [table.recordingId, table.seq] }),
    index("events_recording_type_t").on(table.recordingId, table.type, table.t),
  ],
);

export const assets = pgTable("assets", {
  id: text("id").primaryKey(),
  recordingId: text("recording_id").notNull(),
  kind: text("kind").notNull(),
  key: text("key").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull(),
  createdAt: text("created_at").notNull(),
});

export const comments = pgTable(
  "comments",
  {
    id: text("id").primaryKey(),
    recordingId: text("recording_id").notNull(),
    t: integer("t"),
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    parentId: text("parent_id"),
    createdAt: text("created_at").notNull(),
    deleted: boolean("deleted").notNull().default(false),
    ipHash: text("ip_hash"),
  },
  (table) => [index("comments_ip_created").on(table.ipHash, table.createdAt)],
);

export const annotations = pgTable("annotations", {
  screenshotId: text("screenshot_id").primaryKey(),
  recordingId: text("recording_id").notNull(),
  revision: integer("revision").notNull(),
  shapes: jsonb("shapes").$type<AnnotationShape[]>().notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const uploadBatches = pgTable(
  "upload_batches",
  {
    recordingId: text("recording_id").notNull(),
    batchSeq: integer("batch_seq").notNull(),
  },
  (table) => [primaryKey({ columns: [table.recordingId, table.batchSeq] })],
);
