import { randomUUID } from "node:crypto";
import type { PangashDatabase, RecordingRow } from "@pangash/db";
import {
  allEvents,
  countComments,
  countEvents,
  countRecentCommentsByIp,
  deleteRecording,
  existingSeqs,
  findAnnotation,
  findAsset,
  findBatch,
  findComment,
  findEvent,
  findRecording,
  insertAsset,
  insertBatch,
  insertComment,
  insertEvents,
  insertRecording,
  listAnnotations,
  listAssetKeys,
  listComments,
  listEvents,
  listRecordings,
  markCommentDeleted,
  patchAsset,
  patchRecording,
  recordingsOlderThan,
  saveAnnotation,
  saveEvent,
  type EventQuery,
} from "@pangash/db";
import {
  LIMITS,
  SCHEMA_VERSION,
  completeAssetRequestSchema,
  createCommentRequestSchema,
  createRecordingRequestSchema,
  deriveCounts,
  emptyCounts,
  eventBatchSchema,
  finalizeRecordingRequestSchema,
  initAssetRequestSchema,
  newEditToken,
  newRecordingId,
  putAnnotationsRequestSchema,
  redactEvent,
  updateRecordingRequestSchema,
  type AnnotationDoc,
  type AssetRef,
  type Comment,
  type CompleteAssetResponse,
  type CreateCommentRequest,
  type CreateRecordingResponse,
  type EventBatchResponse,
  type EventCounts,
  type InitAssetResponse,
  type ListCommentsResponse,
  type ListEventsResponse,
  type ListRecordingsResponse,
  type NetworkBody,
  type NetworkEvent,
  type PangashEvent,
  type Recording,
  type ScreenshotAsset,
  type VideoInfo,
  type VideoSegment,
} from "@pangash/schema";
import type { BlobStore } from "@pangash/storage";
import { assetObjectKey, maxBytesFor } from "./assets";
import { sha256Hex } from "./auth";
import type { AppEnv } from "./env";
import { HttpError } from "./errors";

const ABANDON_MS = 15 * 60 * 1000;

export interface ServiceDeps {
  db: PangashDatabase;
  blobs: BlobStore;
  env: AppEnv;
  now?: () => number;
}

function mergeCounts(base: EventCounts, extra: EventCounts): EventCounts {
  return {
    console: base.console + extra.console,
    consoleErrors: base.consoleErrors + extra.consoleErrors,
    errors: base.errors + extra.errors,
    network: base.network + extra.network,
    networkFailed: base.networkFailed + extra.networkFailed,
    actions: base.actions + extra.actions,
    navigations: base.navigations + extra.navigations,
  };
}

export function takeWithinCap<T>(existing: number, items: T[], max: number): { kept: T[]; truncated: boolean } {
  const room = Math.max(0, max - existing);
  return { kept: items.slice(0, room), truncated: items.length > room };
}

function videoOf(row: RecordingRow): VideoInfo | undefined {
  return (row.video as VideoInfo | null) ?? undefined;
}

function shotsOf(row: RecordingRow): ScreenshotAsset[] {
  return (row.screenshots as ScreenshotAsset[]) ?? [];
}

export function createRecordingService(deps: ServiceDeps) {
  const { db, blobs, env } = deps;
  const now = deps.now ?? Date.now;

  async function signRef(ref: AssetRef | undefined): Promise<AssetRef | undefined> {
    if (!ref) return undefined;
    return { key: ref.key, url: await blobs.presignGet(ref.key, 60 * 60) };
  }

  async function present(row: RecordingRow): Promise<Recording> {
    const docs = await listAnnotations(db, row.id);
    const byShot = new Map(docs.map((doc) => [doc.screenshotId, doc]));
    const screenshots = await Promise.all(
      shotsOf(row).map(async (shot) => {
        const doc = byShot.get(shot.id);
        const annotations: AnnotationDoc | undefined = doc
          ? {
              screenshotId: doc.screenshotId,
              revision: doc.revision,
              shapes: doc.shapes,
              updatedAt: doc.updatedAt,
            }
          : shot.annotations;
        return {
          ...shot,
          asset: (await signRef(shot.asset)) ?? shot.asset,
          thumb: await signRef(shot.thumb),
          rendered: await signRef(shot.rendered),
          annotations,
        };
      }),
    );
    const storedVideo = videoOf(row);
    const video = storedVideo
      ? {
          segments: await Promise.all(
            storedVideo.segments.map(async (segment) => ({
              ...segment,
              asset: (await signRef(segment.asset)) ?? segment.asset,
              poster: await signRef(segment.poster),
            })),
          ),
        }
      : undefined;
    return {
      schemaVersion: SCHEMA_VERSION,
      id: row.id,
      kind: row.kind as Recording["kind"],
      source: row.source as Recording["source"],
      status: row.status as Recording["status"],
      failureReason: row.failureReason ?? undefined,
      title: row.title,
      description: row.description ?? undefined,
      createdAt: row.createdAt,
      startedAtEpochMs: row.startedAtEpochMs,
      endedAtEpochMs: row.endedAtEpochMs ?? undefined,
      durationMs: row.durationMs,
      page: row.page,
      device: row.device,
      sandbox: row.sandbox ?? undefined,
      extension: row.extension ?? undefined,
      video,
      screenshots,
      counts: row.counts,
      metadata: row.metadata,
      ai: row.ai ?? undefined,
      commentCount: await countComments(db, row.id),
    };
  }

  async function requireRow(id: string): Promise<RecordingRow> {
    const row = await findRecording(db, id);
    if (!row) throw new HttpError(404, "not_found", "Recording not found");
    return row;
  }

  async function abandonIfStale(row: RecordingRow): Promise<RecordingRow> {
    if (row.status !== "recording") return row;
    const age = now() - Date.parse(row.createdAt);
    if (age <= ABANDON_MS) return row;
    if ((await countEvents(db, row.id)) > 0) return row;
    await patchRecording(db, row.id, {
      status: "failed",
      failureReason: "No events for 15 minutes",
    });
    return (await findRecording(db, row.id)) ?? row;
  }

  async function signEvent(event: PangashEvent): Promise<PangashEvent> {
    if (event.type !== "network") return event;
    const signBody = async (body: NetworkBody | undefined) => {
      if (!body?.asset) return body;
      return { ...body, asset: await signRef(body.asset) };
    };
    return {
      ...event,
      request: { ...event.request, body: await signBody(event.request.body) },
      response: event.response
        ? { ...event.response, body: await signBody(event.response.body) }
        : undefined,
    };
  }

  return {
    async createRecording(input: unknown, country?: string): Promise<CreateRecordingResponse> {
      const body = createRecordingRequestSchema.parse(input);
      if (body.metadata && Buffer.byteLength(JSON.stringify(body.metadata)) > LIMITS.maxMetadataBytes) {
        throw new HttpError(400, "invalid_body", "metadata is too large");
      }
      const id = newRecordingId();
      const editToken = newEditToken();
      const device = { ...body.device };
      delete device.geo;
      if (country) device.geo = { country };
      await insertRecording(db, {
        id,
        kind: body.kind,
        source: body.source,
        status: "recording",
        title: body.title?.trim() || body.page.title || "Untitled recording",
        createdAt: new Date(now()).toISOString(),
        startedAtEpochMs: body.startedAtEpochMs,
        durationMs: 0,
        page: body.page,
        device,
        sandbox: body.sandbox,
        extension: body.extension,
        metadata: body.metadata ?? {},
        counts: emptyCounts(),
        screenshots: [],
        editTokenHash: sha256Hex(editToken),
        schemaVersion: SCHEMA_VERSION,
      });
      return { id, shareUrl: `${env.publicWebUrl}/r/${id}`, editToken };
    },

    async appendEvents(id: string, input: unknown): Promise<EventBatchResponse> {
      const batch = eventBatchSchema.parse(input);
      if (batch.recordingId !== id) throw new HttpError(400, "invalid_body", "recordingId does not match the URL");
      if (Buffer.byteLength(JSON.stringify(batch)) > LIMITS.maxBatchBytes) {
        throw new HttpError(413, "payload_too_large", "Event batch is too large");
      }
      const row = await requireRow(id);
      if (row.status === "failed") throw new HttpError(409, "conflict", "Recording has failed");
      if (await findBatch(db, id, batch.batchSeq)) return { accepted: 0, duplicate: true };

      const seen = new Set<number>();
      const fresh: PangashEvent[] = [];
      for (const event of batch.events) {
        if (seen.has(event.seq)) continue;
        seen.add(event.seq);
        fresh.push(redactEvent(event));
      }
      const already = await existingSeqs(db, id, fresh.map((event) => event.seq));
      const novel = fresh.filter((event) => !already.has(event.seq));
      const capped = takeWithinCap(await countEvents(db, id), novel, LIMITS.maxEventsPerRecording);
      await insertEvents(db, id, capped.kept);
      const claimed = await insertBatch(db, id, batch.batchSeq);
      if (!claimed) return { accepted: 0, duplicate: true };
      if (capped.kept.length > 0 || capped.truncated) {
        const metadata = capped.truncated ? { ...row.metadata, pangashTruncated: true } : row.metadata;
        await patchRecording(db, id, {
          counts: mergeCounts(row.counts, deriveCounts(capped.kept)),
          metadata,
        });
      }
      return { accepted: capped.kept.length, duplicate: false };
    },

    async initAsset(id: string, input: unknown): Promise<InitAssetResponse> {
      const body = initAssetRequestSchema.parse(input);
      await requireRow(id);
      const limit = maxBytesFor(body.kind, env.deployMode);
      if (body.sizeBytes > limit) throw new HttpError(413, "payload_too_large", "Asset is larger than the limit");
      const assetId = newRecordingId();
      const key = assetObjectKey(id, body.kind, assetId, body.contentType);
      const createdAt = new Date(now()).toISOString();
      await insertAsset(db, {
        id: assetId,
        recordingId: id,
        kind: body.kind,
        key,
        contentType: body.contentType,
        sizeBytes: body.sizeBytes,
        meta: { status: "pending" },
        createdAt,
      });
      const upload = await blobs.presignPut(key, body.contentType, body.sizeBytes, 15 * 60);
      return { assetId, key, upload };
    },

    async completeAsset(id: string, assetId: string, input: unknown): Promise<CompleteAssetResponse> {
      const body = completeAssetRequestSchema.parse(input);
      const asset = await findAsset(db, assetId);
      if (!asset || asset.recordingId !== id) throw new HttpError(404, "not_found", "Asset not found");
      if (asset.kind !== body.kind) throw new HttpError(400, "invalid_body", "Asset kind does not match");
      const head = await blobs.head(asset.key);
      if (!head || head.size <= 0) throw new HttpError(400, "invalid_body", "Upload the asset before complete");
      await patchAsset(db, assetId, { sizeBytes: head.size, meta: { ...asset.meta, status: "complete" } });
      const row = await requireRow(id);

      if (body.kind === "video-segment") {
        const { posterAssetId, ...fields } = body.segment;
        const segment: VideoSegment = {
          ...fields,
          id: asset.id,
          sizeBytes: head.size,
          asset: { key: asset.key },
        };
        if (posterAssetId) {
          const poster = await findAsset(db, posterAssetId);
          if (!poster || poster.recordingId !== id) throw new HttpError(400, "invalid_body", "Poster asset not found");
          segment.poster = { key: poster.key };
        }
        const current = videoOf(row)?.segments ?? [];
        const segments = [...current.filter((item) => item.id !== segment.id), segment].sort(
          (a, b) => a.index - b.index,
        );
        await patchRecording(db, id, { video: { segments } });
      } else if (body.kind === "screenshot") {
        const { thumbAssetId, ...fields } = body.screenshot;
        const shot: ScreenshotAsset = {
          ...fields,
          id: asset.id,
          sizeBytes: head.size,
          asset: { key: asset.key },
        };
        if (thumbAssetId) {
          const thumb = await findAsset(db, thumbAssetId);
          if (!thumb || thumb.recordingId !== id) throw new HttpError(400, "invalid_body", "Thumb asset not found");
          shot.thumb = { key: thumb.key };
        }
        const shots = [...shotsOf(row).filter((item) => item.id !== shot.id), shot];
        await patchRecording(db, id, { screenshots: shots });
      } else if (body.kind === "screenshot-thumb" || body.kind === "screenshot-rendered") {
        const shots = shotsOf(row);
        const shot = shots.find((item) => item.id === body.screenshotId);
        if (!shot) throw new HttpError(404, "not_found", "Screenshot not found");
        const ref = { key: asset.key };
        const next = shots.map((item) =>
          item.id === shot.id
            ? { ...item, ...(body.kind === "screenshot-thumb" ? { thumb: ref } : { rendered: ref }) }
            : item,
        );
        await patchRecording(db, id, { screenshots: next });
      } else if (body.kind === "network-body") {
        const event = await findEvent(db, id, body.eventSeq);
        if (!event || event.type !== "network") throw new HttpError(404, "not_found", "Network event not found");
        const network = event as NetworkEvent;
        const slot = body.which === "request" ? network.request.body : network.response?.body;
        if (!slot) throw new HttpError(400, "invalid_body", "That body slot does not exist");
        const nextBody = { ...slot, asset: { key: asset.key } };
        const next: NetworkEvent =
          body.which === "request"
            ? { ...network, request: { ...network.request, body: nextBody } }
            : {
                ...network,
                response: { headers: network.response?.headers ?? {}, body: nextBody },
              };
        await saveEvent(db, id, next);
      }

      return { assetId: asset.id, key: asset.key };
    },

    async finalize(id: string, input: unknown): Promise<Recording> {
      const body = finalizeRecordingRequestSchema.parse(input);
      const row = await requireRow(id);
      if (row.status === "ready") return present(row);
      const events = await allEvents(db, id);
      await patchRecording(db, id, {
        status: "ready",
        endedAtEpochMs: body.endedAtEpochMs,
        durationMs: body.durationMs,
        title: body.title?.trim() || row.title,
        counts: deriveCounts(events),
      });
      return present(await requireRow(id));
    },

    async getRecording(id: string): Promise<Recording | null> {
      const row = await findRecording(db, id);
      if (!row) return null;
      return present(await abandonIfStale(row));
    },

    async getEvents(id: string, query: EventQuery): Promise<ListEventsResponse> {
      await requireRow(id);
      const page = await listEvents(db, id, query);
      return { ...page, events: await Promise.all(page.events.map((event) => signEvent(event))) };
    },

    async getEventBody(id: string, seq: number, which: "request" | "response"): Promise<NetworkBody> {
      const event = await findEvent(db, id, seq);
      if (!event || event.type !== "network") throw new HttpError(404, "not_found", "Network event not found");
      const body = which === "request" ? event.request.body : event.response?.body;
      if (!body) throw new HttpError(404, "not_found", "Body not captured");
      const signed = await signEvent(event);
      if (signed.type !== "network") throw new HttpError(404, "not_found", "Body not captured");
      const found = which === "request" ? signed.request.body : signed.response?.body;
      if (!found) throw new HttpError(404, "not_found", "Body not captured");
      return found;
    },

    async updateRecording(id: string, input: unknown): Promise<Recording> {
      const body = updateRecordingRequestSchema.parse(input);
      await requireRow(id);
      await patchRecording(db, id, {
        title: body.title,
        description: body.description,
      });
      return present(await requireRow(id));
    },

    async removeRecording(id: string): Promise<void> {
      const row = await requireRow(id);
      const keys = new Set(await listAssetKeys(db, id));
      for (const segment of videoOf(row)?.segments ?? []) {
        keys.add(segment.asset.key);
        if (segment.poster) keys.add(segment.poster.key);
      }
      for (const shot of shotsOf(row)) {
        keys.add(shot.asset.key);
        if (shot.thumb) keys.add(shot.thumb.key);
        if (shot.rendered) keys.add(shot.rendered.key);
      }
      await deleteRecording(db, id);
      await Promise.all([...keys].map((key) => blobs.delete(key).catch(() => undefined)));
    },

    async listLibrary(limit: number, before?: string): Promise<ListRecordingsResponse> {
      const bounded = Math.min(100, Math.max(1, limit));
      const rows = await listRecordings(db, bounded + 1, before);
      const page = rows.slice(0, bounded);
      const recordings = await Promise.all(page.map((row) => present(row)));
      const nextBefore = rows.length > bounded ? (page[page.length - 1]?.createdAt ?? null) : null;
      return { recordings, nextBefore };
    },

    async listComments(id: string): Promise<ListCommentsResponse> {
      await requireRow(id);
      const rows = await listComments(db, id);
      return {
        comments: rows.map((row) => ({
          id: row.id,
          recordingId: row.recordingId,
          t: row.t,
          authorName: row.authorName,
          body: row.body,
          createdAt: row.createdAt,
          parentId: row.parentId ?? undefined,
        })),
      };
    },

    async createComment(id: string, input: unknown, ipHash: string): Promise<Comment> {
      const body: CreateCommentRequest = createCommentRequestSchema.parse(input);
      await requireRow(id);
      const since = new Date(now() - 5 * 60 * 1000).toISOString();
      if ((await countRecentCommentsByIp(db, ipHash, since)) >= 10) {
        throw new HttpError(429, "rate_limited", "Too many comments. Wait a few minutes.");
      }
      if (body.parentId) {
        const parent = await findComment(db, body.parentId);
        if (!parent || parent.recordingId !== id || parent.deleted) {
          throw new HttpError(400, "invalid_body", "Parent comment not found");
        }
      }
      const comment: Comment = {
        id: randomUUID(),
        recordingId: id,
        t: body.t === undefined ? null : body.t,
        authorName: body.authorName.trim(),
        body: body.body.trim(),
        createdAt: new Date(now()).toISOString(),
        parentId: body.parentId,
      };
      await insertComment(db, {
        id: comment.id,
        recordingId: id,
        t: comment.t,
        authorName: comment.authorName,
        body: comment.body,
        parentId: comment.parentId,
        createdAt: comment.createdAt,
        deleted: false,
        ipHash,
      });
      return comment;
    },

    async deleteComment(id: string, commentId: string): Promise<void> {
      const comment = await findComment(db, commentId);
      if (!comment || comment.recordingId !== id) throw new HttpError(404, "not_found", "Comment not found");
      await markCommentDeleted(db, commentId);
    },

    async putAnnotations(id: string, screenshotId: string, input: unknown): Promise<AnnotationDoc> {
      const body = putAnnotationsRequestSchema.parse(input);
      const row = await requireRow(id);
      if (!shotsOf(row).some((shot) => shot.id === screenshotId)) {
        throw new HttpError(404, "not_found", "Screenshot not found");
      }
      const current = await findAnnotation(db, screenshotId);
      const currentRevision = current?.revision ?? 0;
      if (body.revision !== currentRevision) {
        throw new HttpError(409, "conflict", "Annotation revision is stale");
      }
      const doc: AnnotationDoc = {
        screenshotId,
        revision: currentRevision + 1,
        shapes: body.shapes,
        updatedAt: new Date(now()).toISOString(),
      };
      await saveAnnotation(db, {
        screenshotId,
        recordingId: id,
        revision: doc.revision,
        shapes: doc.shapes,
        updatedAt: doc.updatedAt,
      });
      return doc;
    },

    async cleanupOlderThan(cutoffIso: string): Promise<number> {
      const ids = await recordingsOlderThan(db, cutoffIso);
      for (const id of ids) await this.removeRecording(id);
      return ids.length;
    },

    editTokenHash: async (id: string) => (await requireRow(id)).editTokenHash,
  };
}

export type RecordingService = ReturnType<typeof createRecordingService>;
