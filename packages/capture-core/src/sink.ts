import {
  LIMITS,
  SCHEMA_VERSION,
  redactEvent,
  type ClockAnchor,
  type EventBatch,
  type EventDraft,
  type EventSink,
  type NetworkBody,
  type PangashEvent,
} from "@pangash/schema";
import { utf8Size } from "./bytes";
import { isPermanentIngestError, type IngestClient } from "./ingest";

export interface EventSinkOptions {
  ingest: Pick<IngestClient, "postEvents" | "initAsset" | "uploadToSignedUrl" | "completeAsset">;
  clock: ClockAnchor;
  recordingId: string;
  onError?: (error: unknown) => void;
  /** Test hook. Production flushes every 1 second. */
  flushIntervalMs?: number;
}

const RETRY_BUDGET_MS = 60_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  const started = Date.now();
  let delay = 200;
  let last: unknown;
  for (;;) {
    try {
      return await run();
    } catch (error) {
      last = error;
      if (isPermanentIngestError(error)) break;
      const elapsed = Date.now() - started;
      if (elapsed >= RETRY_BUDGET_MS) break;
      await sleep(Math.min(delay, RETRY_BUDGET_MS - elapsed));
      delay = Math.min(delay * 2, 10_000);
    }
  }
  throw last instanceof Error ? last : new Error("Ingest retry budget exceeded");
}

function batchBytes(events: PangashEvent[]): number {
  return utf8Size(JSON.stringify(events));
}

interface PendingBody {
  eventSeq: number;
  which: "request" | "response";
  bytes: Uint8Array;
}

function detachLargeBody(body: NetworkBody | undefined, eventSeq: number, which: "request" | "response", uploads: PendingBody[]): NetworkBody | undefined {
  if (!body?.text) return body;
  const size = utf8Size(body.text);
  if (size <= LIMITS.inlineBodyBytes) return { ...body, sizeBytes: body.sizeBytes || size };
  uploads.push({ eventSeq, which, bytes: new TextEncoder().encode(body.text) });
  const { text: _text, ...rest } = body;
  return { ...rest, sizeBytes: body.sizeBytes || size };
}

async function uploadBodies(ingest: EventSinkOptions["ingest"], recordingId: string, uploads: PendingBody[]): Promise<void> {
  for (const upload of uploads) {
    const init = await withRetry(() =>
      ingest.initAsset(recordingId, {
        kind: "network-body",
        contentType: "text/plain; charset=utf-8",
        sizeBytes: upload.bytes.byteLength,
      }),
    );
    await withRetry(() => ingest.uploadToSignedUrl(init.upload.url, upload.bytes, init.upload.headers));
    await withRetry(() =>
      ingest.completeAsset(recordingId, init.assetId, {
        kind: "network-body",
        eventSeq: upload.eventSeq,
        which: upload.which,
      }),
    );
  }
}

export function createEventSink(options: EventSinkOptions): EventSink {
  const pending: PangashEvent[] = [];
  let seq = 0;
  let batchSeq = 0;
  let capped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flushing: Promise<void> = Promise.resolve();

  const schedule = () => {
    if (timer || options.flushIntervalMs === 0) return;
    timer = setTimeout(() => {
      timer = undefined;
      flushing = flushing.then(() => drain()).catch((error) => options.onError?.(error));
    }, options.flushIntervalMs ?? 1000);
  };

  const takeBatch = (): PangashEvent[] => {
    const batch: PangashEvent[] = [];
    while (pending.length > 0 && batch.length < LIMITS.maxEventsPerBatch) {
      const next = pending[0]!;
      const candidate = [...batch, next];
      if (batch.length > 0 && batchBytes(candidate) > LIMITS.maxBatchBytes) break;
      batch.push(pending.shift()!);
    }
    return batch;
  };

  const detach = (events: PangashEvent[], uploads: PendingBody[]): PangashEvent[] =>
    events.map((event) => {
      if (event.type !== "network") return event;
      return {
        ...event,
        request: { ...event.request, body: detachLargeBody(event.request.body, event.seq, "request", uploads) },
        response: event.response
          ? { ...event.response, body: detachLargeBody(event.response.body, event.seq, "response", uploads) }
          : undefined,
      };
    });

  const drain = async (): Promise<void> => {
    while (pending.length > 0) {
      const uploads: PendingBody[] = [];
      const raw = takeBatch();
      const events = detach(raw, uploads);
      if (events.length === 0) return;
      const batch: EventBatch = {
        schemaVersion: SCHEMA_VERSION,
        recordingId: options.recordingId,
        batchSeq,
        events,
      };
      let posted = false;
      try {
        await withRetry(() => options.ingest.postEvents(options.recordingId, batch));
        posted = true;
        await uploadBodies(options.ingest, options.recordingId, uploads);
        batchSeq += 1;
      } catch (error) {
        options.onError?.(error);
        // A rejected (4xx) batch will never be accepted. Drop it so later events and finalize still go through.
        if (isPermanentIngestError(error)) {
          if (posted) batchSeq += 1;
          continue;
        }
        if (!posted) pending.unshift(...raw);
        throw error;
      }
    }
  };

  return {
    emit(event: EventDraft): number {
      if (capped || seq >= LIMITS.maxEventsPerRecording) {
        capped = true;
        return Math.max(0, seq - 1);
      }
      const stamped = redactEvent({ ...event, seq } as PangashEvent);
      if (stamped.t < 0) stamped.t = options.clock.toT(options.clock.startedAtEpochMs + stamped.t);
      pending.push(stamped);
      const assigned = seq;
      seq += 1;
      if (pending.length >= LIMITS.maxEventsPerBatch || batchBytes(pending) >= LIMITS.maxBatchBytes) {
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
        flushing = flushing.then(() => drain()).catch((error) => options.onError?.(error));
      } else {
        schedule();
      }
      return assigned;
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      flushing = flushing.then(() => drain());
      await flushing;
    },
  };
}
