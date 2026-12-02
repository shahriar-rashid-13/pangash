import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { EventQuery } from "@pangash/db";
import {
  createCommentRequestSchema,
  type Comment,
  type ListCommentsResponse,
  type ListEventsResponse,
  type NetworkBody,
  type PangashEvent,
  type Recording,
} from "@pangash/schema";
import { findRepoRoot } from "@pangash/storage";
import { HttpError } from "./errors";

export const GOLDEN_RECORDING_ID = "goldenSandbox0000000001";

let cached: { recording: Recording; events: PangashEvent[] } | null = null;
const comments: Comment[] = [];

function load(): { recording: Recording; events: PangashEvent[] } {
  if (cached) return cached;
  const root = findRepoRoot(process.cwd());
  const dir = path.join(root, "packages", "schema", "fixtures");
  const recording = JSON.parse(readFileSync(path.join(dir, "golden-sandbox.recording.json"), "utf8")) as Recording;
  const events = JSON.parse(readFileSync(path.join(dir, "golden-sandbox.events.json"), "utf8")) as PangashEvent[];
  if (recording.video?.segments[0]) {
    recording.video.segments[0] = {
      ...recording.video.segments[0],
      asset: { key: recording.video.segments[0].asset.key, url: "/fixtures/golden.mp4" },
    };
  }
  cached = { recording, events };
  return cached;
}

export function fixtureRecording(id: string): Recording | null {
  if (id !== GOLDEN_RECORDING_ID) return null;
  const recording = structuredClone(load().recording);
  recording.commentCount = comments.filter((comment) => !comment.deleted).length;
  return recording;
}

export function fixtureEvents(id: string, query: EventQuery): ListEventsResponse {
  if (id !== GOLDEN_RECORDING_ID) throw new HttpError(404, "not_found", "Recording not found");
  let items = load().events.filter((event) => {
    if (query.types && query.types.length > 0 && !query.types.includes(event.type)) return false;
    if (query.tFrom !== undefined && event.t < query.tFrom) return false;
    if (query.tTo !== undefined && event.t > query.tTo) return false;
    if (query.q && !JSON.stringify(event).toLowerCase().includes(query.q.toLowerCase())) return false;
    return true;
  });
  const total = items.length;
  if (query.after !== undefined) items = items.filter((event) => event.seq > (query.after as number));
  items = [...items].sort((a, b) => a.seq - b.seq);
  const page = items.slice(0, query.limit);
  return {
    events: page,
    total,
    nextAfterSeq: items.length > query.limit ? (page[page.length - 1]?.seq ?? null) : null,
  };
}

export function fixtureEventBody(id: string, seq: number, which: "request" | "response"): NetworkBody {
  if (id !== GOLDEN_RECORDING_ID) throw new HttpError(404, "not_found", "Recording not found");
  const event = load().events.find((item) => item.seq === seq);
  if (!event || event.type !== "network") throw new HttpError(404, "not_found", "Network event not found");
  const body = which === "request" ? event.request.body : event.response?.body;
  if (!body) throw new HttpError(404, "not_found", "Body not captured");
  return body;
}

export function fixtureListComments(id: string): ListCommentsResponse {
  if (id !== GOLDEN_RECORDING_ID) throw new HttpError(404, "not_found", "Recording not found");
  return { comments: comments.filter((comment) => comment.recordingId === id && !comment.deleted) };
}

export function fixtureAddComment(id: string, input: unknown): Comment {
  if (id !== GOLDEN_RECORDING_ID) throw new HttpError(404, "not_found", "Recording not found");
  const body = createCommentRequestSchema.parse(input);
  const comment: Comment = {
    id: randomUUID(),
    recordingId: id,
    t: body.t === undefined ? null : body.t,
    authorName: body.authorName.trim(),
    body: body.body.trim(),
    createdAt: new Date().toISOString(),
    parentId: body.parentId,
  };
  comments.push(comment);
  return comment;
}
