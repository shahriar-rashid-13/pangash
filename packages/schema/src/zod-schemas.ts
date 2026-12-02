import { z } from "zod";
import {
  LIMITS,
  SCHEMA_VERSION,
  type AgentAction,
  type CompleteAssetRequest,
  type CreateCommentRequest,
  type CreateRecordingRequest,
  type EventBatch,
  type FinalizeRecordingRequest,
  type InitAssetRequest,
  type PangashEvent,
  type PutAnnotationsRequest,
  type Recording,
  type SandboxClientMsg,
} from "./index";

/**
 * Compile-time check that a zod schema's output is mutually assignable with T.
 * Fails `tsc` when the validator drifts from the handwritten contract.
 */
function typed<T>(schema: z.ZodType<T>): z.ZodType<T> {
  return schema;
}

const jsonValueSchema: z.ZodType<import("./index").JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

const assetRefSchema = z.object({
  key: z.string(),
  url: z.string().optional(),
});

const rectSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

const stackFrameSchema = z.object({
  functionName: z.string().optional(),
  url: z.string(),
  line: z.number(),
  column: z.number(),
});

const headerMapSchema = z.record(z.string(), z.string());

const pointSchema = z.object({ x: z.number(), y: z.number() });
const nRectSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});

const shapeBase = {
  id: z.string(),
  color: z.string(),
  strokeWidth: z.number().optional(),
};

export const annotationShapeSchema = z.discriminatedUnion("type", [
  z.object({ ...shapeBase, type: z.literal("arrow"), from: pointSchema, to: pointSchema }),
  z.object({ ...shapeBase, type: z.literal("rect"), rect: nRectSchema }),
  z.object({ ...shapeBase, type: z.literal("ellipse"), rect: nRectSchema }),
  z.object({
    ...shapeBase,
    type: z.literal("text"),
    at: pointSchema,
    text: z.string(),
    fontSize: z.number(),
  }),
  z.object({ ...shapeBase, type: z.literal("pen"), points: z.array(pointSchema) }),
  z.object({ ...shapeBase, type: z.literal("highlight"), rect: nRectSchema }),
  z.object({ ...shapeBase, type: z.literal("blur"), rect: nRectSchema }),
]);

const annotationDocSchema = z.object({
  screenshotId: z.string(),
  revision: z.number().int(),
  shapes: z.array(annotationShapeSchema),
  updatedAt: z.string(),
});

const networkBodySchema = z.object({
  mimeType: z.string().optional(),
  sizeBytes: z.number(),
  encoding: z.enum(["utf8", "base64"]),
  text: z.string().optional(),
  asset: assetRefSchema.optional(),
  truncated: z.boolean(),
  omittedReason: z.enum(["binary", "too-large", "streaming", "unavailable", "policy"]).optional(),
});

const networkTimingSchema = z.object({
  durationMs: z.number().optional(),
  queuedMs: z.number().optional(),
  dnsMs: z.number().optional(),
  connectMs: z.number().optional(),
  tlsMs: z.number().optional(),
  sendMs: z.number().optional(),
  waitMs: z.number().optional(),
  receiveMs: z.number().optional(),
});

const consoleEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("console"),
  level: z.enum(["log", "info", "warn", "error", "debug", "trace"]),
  text: z.string(),
  args: z
    .array(
      z.object({
        kind: z.enum([
          "string",
          "number",
          "boolean",
          "null",
          "undefined",
          "object",
          "array",
          "error",
          "function",
          "symbol",
          "bigint",
          "dom",
          "other",
        ]),
        preview: z.string(),
        json: jsonValueSchema.optional(),
        truncated: z.boolean().optional(),
      }),
    )
    .optional(),
  stack: z.array(stackFrameSchema).optional(),
  origin: z.enum(["console-api", "browser"]),
  url: z.string().optional(),
  truncated: z.boolean().optional(),
});

const networkEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("network"),
  requestId: z.string(),
  phase: z.enum(["complete", "failed", "pending"]),
  method: z.string(),
  url: z.string(),
  host: z.string(),
  resourceType: z.enum([
    "document",
    "stylesheet",
    "script",
    "image",
    "media",
    "font",
    "xhr",
    "fetch",
    "websocket",
    "other",
  ]),
  status: z.number().optional(),
  statusText: z.string().optional(),
  protocol: z.string().optional(),
  fromCache: z.boolean().optional(),
  mimeType: z.string().optional(),
  request: z.object({
    headers: headerMapSchema,
    body: networkBodySchema.optional(),
  }),
  response: z
    .object({
      headers: headerMapSchema,
      body: networkBodySchema.optional(),
    })
    .optional(),
  transferSizeBytes: z.number().optional(),
  timing: networkTimingSchema,
  failure: z
    .object({
      errorText: z.string(),
      canceled: z.boolean().optional(),
      blockedReason: z.string().optional(),
      corsError: z.string().optional(),
    })
    .optional(),
  initiator: z
    .object({
      type: z.enum(["parser", "script", "preload", "other"]),
      url: z.string().optional(),
      line: z.number().optional(),
      stack: z.array(stackFrameSchema).optional(),
    })
    .optional(),
  graphql: z
    .object({
      operationName: z.string().optional(),
      operationType: z.enum(["query", "mutation", "subscription"]).optional(),
      hasErrors: z.boolean(),
      errorMessages: z.array(z.string()).optional(),
    })
    .optional(),
  redactions: z.array(z.string()).optional(),
});

const actionEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("action"),
  kind: z.enum([
    "click",
    "dblclick",
    "contextmenu",
    "input",
    "change",
    "keypress",
    "scroll",
    "submit",
    "select",
    "resize",
  ]),
  actor: z.enum(["user", "agent"]),
  url: z.string(),
  target: z
    .object({
      selector: z.string(),
      tag: z.string(),
      id: z.string().optional(),
      text: z.string().optional(),
      role: z.string().optional(),
      label: z.string().optional(),
      name: z.string().optional(),
      href: z.string().optional(),
      inputType: z.string().optional(),
      rect: rectSchema.optional(),
      frameUrl: z.string().optional(),
    })
    .optional(),
  pointer: z
    .object({
      x: z.number(),
      y: z.number(),
      pageX: z.number(),
      pageY: z.number(),
      button: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    })
    .optional(),
  value: z
    .object({
      masked: z.boolean(),
      text: z.string().optional(),
      length: z.number(),
      checked: z.boolean().optional(),
      selectedLabel: z.string().optional(),
      inputType: z.string().optional(),
    })
    .optional(),
  key: z
    .object({
      key: z.string(),
      code: z.string(),
      modifiers: z.array(z.enum(["ctrl", "alt", "shift", "meta"])),
    })
    .optional(),
  scroll: z.object({ x: z.number(), y: z.number() }).optional(),
  viewport: z.object({ width: z.number(), height: z.number() }).optional(),
});

const navigationEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("navigation"),
  url: z.string(),
  title: z.string().optional(),
  navigationType: z.enum(["load", "reload", "history", "spa", "redirect"]),
  isMainFrame: z.boolean(),
  frameId: z.string().optional(),
  initiator: z.enum(["user", "agent", "page"]),
  status: z.number().optional(),
});

const errorEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("error"),
  source: z.enum(["exception", "unhandledrejection", "csp", "resource", "crash", "sandbox-limit", "capture"]),
  message: z.string(),
  name: z.string().optional(),
  stack: z.array(stackFrameSchema).optional(),
  url: z.string().optional(),
  line: z.number().optional(),
  column: z.number().optional(),
  fatal: z.boolean().optional(),
});

const resourceEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("resource"),
  cpuPercent: z.number(),
  memoryMb: z.number(),
  memoryLimitMb: z.number(),
  pids: z.number().optional(),
});

const markerEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("marker"),
  label: z.string().optional(),
  actor: z.enum(["user", "agent"]),
});

const customEventSchema = z.object({
  seq: z.number().int(),
  t: z.number(),
  type: z.literal("custom"),
  name: z.string(),
  data: jsonValueSchema,
});

export const pangashEventSchema = typed<PangashEvent>(
  z.discriminatedUnion("type", [
    consoleEventSchema,
    networkEventSchema,
    actionEventSchema,
    navigationEventSchema,
    errorEventSchema,
    resourceEventSchema,
    markerEventSchema,
    customEventSchema,
  ]),
);

const screenshotAssetSchema = z.object({
  id: z.string(),
  t: z.number(),
  kind: z.enum(["viewport", "fullpage", "crop", "frame"]),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  width: z.number(),
  height: z.number(),
  dpr: z.number(),
  asset: assetRefSchema,
  thumb: assetRefSchema.optional(),
  rendered: assetRefSchema.optional(),
  sizeBytes: z.number(),
  annotations: annotationDocSchema.optional(),
});

const videoSegmentSchema = z.object({
  id: z.string(),
  index: z.number().int(),
  mimeType: z.enum(["video/mp4", "video/webm"]),
  asset: assetRefSchema,
  poster: assetRefSchema.optional(),
  startOffsetMs: z.number(),
  durationMs: z.number(),
  width: z.number(),
  height: z.number(),
  fps: z.number(),
  hasAudio: z.boolean(),
  sizeBytes: z.number(),
});

const pageInfoSchema = z.object({
  url: z.string(),
  title: z.string().optional(),
  referrer: z.string().optional(),
});

const deviceInfoSchema = z.object({
  userAgent: z.string(),
  browser: z.object({ name: z.string(), version: z.string() }),
  os: z.object({ name: z.string(), version: z.string().optional() }),
  viewport: z.object({ width: z.number(), height: z.number(), dpr: z.number() }),
  screen: z.object({ width: z.number(), height: z.number() }).optional(),
  language: z.string(),
  timezone: z.string(),
  colorScheme: z.enum(["light", "dark"]).optional(),
  touch: z.boolean().optional(),
  hardwareConcurrency: z.number().optional(),
  deviceMemoryGb: z.number().optional(),
  network: z
    .object({
      effectiveType: z.string().optional(),
      downlinkMbps: z.number().optional(),
      rttMs: z.number().optional(),
      saveData: z.boolean().optional(),
    })
    .optional(),
  geo: z.object({ country: z.string().optional() }).optional(),
});

const sandboxInfoSchema = z.object({
  targetUrl: z.string(),
  image: z.string().optional(),
  region: z.string().optional(),
  machineId: z.string().optional(),
  limits: z.object({
    memoryMb: z.number(),
    cpus: z.number(),
    maxDurationSec: z.number(),
  }),
  egressPolicy: z.enum(["public-only", "allowlist"]),
  agentControlled: z.boolean(),
});

const extensionInfoSchema = z.object({
  version: z.string(),
  captureMode: z.enum(["tab-video", "tab-screenshot", "fullpage-screenshot"]),
});

const aiSummarySchema = z.object({
  status: z.enum(["pending", "ready", "failed"]),
  model: z.string().optional(),
  generatedAt: z.string().optional(),
  title: z.string().optional(),
  summary: z.string().optional(),
  severity: z.enum(["low", "medium", "high", "critical"]).optional(),
  reproSteps: z
    .array(
      z.object({
        t: z.number(),
        text: z.string(),
        eventSeq: z.number().optional(),
      }),
    )
    .optional(),
  suspectedCause: z.string().optional(),
  evidenceSeqs: z.array(z.number()).optional(),
});

export const recordingSchema = typed<Recording>(
  z.object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: z.string(),
    kind: z.enum(["video", "screenshot"]),
    source: z.enum(["extension", "sandbox"]),
    status: z.enum(["recording", "processing", "ready", "failed"]),
    failureReason: z.string().optional(),
    title: z.string(),
    description: z.string().optional(),
    createdAt: z.string(),
    startedAtEpochMs: z.number(),
    endedAtEpochMs: z.number().optional(),
    durationMs: z.number(),
    page: pageInfoSchema,
    device: deviceInfoSchema,
    sandbox: sandboxInfoSchema.optional(),
    extension: extensionInfoSchema.optional(),
    video: z.object({ segments: z.array(videoSegmentSchema) }).optional(),
    screenshots: z.array(screenshotAssetSchema),
    counts: z.object({
      console: z.number(),
      consoleErrors: z.number(),
      errors: z.number(),
      network: z.number(),
      networkFailed: z.number(),
      actions: z.number(),
      navigations: z.number(),
    }),
    metadata: z.record(z.string(), jsonValueSchema),
    ai: aiSummarySchema.optional(),
    commentCount: z.number(),
  }),
);

export const eventBatchSchema = typed<EventBatch>(
  z.object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    recordingId: z.string().min(1),
    batchSeq: z.number().int().nonnegative(),
    events: z.array(pangashEventSchema).max(LIMITS.maxEventsPerBatch),
  }),
);

export const createRecordingRequestSchema = typed<CreateRecordingRequest>(
  z.object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    kind: z.enum(["video", "screenshot"]),
    source: z.enum(["extension", "sandbox"]),
    title: z.string().max(LIMITS.maxTitleLength).optional(),
    startedAtEpochMs: z.number(),
    page: pageInfoSchema,
    device: deviceInfoSchema,
    sandbox: sandboxInfoSchema.optional(),
    extension: extensionInfoSchema.optional(),
    metadata: z.record(z.string(), jsonValueSchema).optional(),
  }),
);

const assetKindSchema = z.enum([
  "video-segment",
  "video-poster",
  "screenshot",
  "screenshot-thumb",
  "screenshot-rendered",
  "network-body",
]);

export const initAssetRequestSchema = typed<InitAssetRequest>(
  z.object({
    kind: assetKindSchema,
    contentType: z.string().min(1),
    sizeBytes: z.number().int().nonnegative(),
  }),
);

export const completeAssetRequestSchema = typed<CompleteAssetRequest>(
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("video-segment"),
      segment: z.object({
        index: z.number().int(),
        mimeType: z.enum(["video/mp4", "video/webm"]),
        startOffsetMs: z.number(),
        durationMs: z.number(),
        width: z.number(),
        height: z.number(),
        fps: z.number(),
        hasAudio: z.boolean(),
        sizeBytes: z.number(),
        posterAssetId: z.string().optional(),
      }),
    }),
    z.object({ kind: z.literal("video-poster") }),
    z.object({
      kind: z.literal("screenshot"),
      screenshot: z.object({
        t: z.number(),
        kind: z.enum(["viewport", "fullpage", "crop", "frame"]),
        mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
        width: z.number(),
        height: z.number(),
        dpr: z.number(),
        sizeBytes: z.number(),
        thumbAssetId: z.string().optional(),
      }),
    }),
    z.object({
      kind: z.literal("screenshot-thumb"),
      screenshotId: z.string(),
    }),
    z.object({
      kind: z.literal("screenshot-rendered"),
      screenshotId: z.string(),
    }),
    z.object({
      kind: z.literal("network-body"),
      eventSeq: z.number().int(),
      which: z.enum(["request", "response"]),
    }),
  ]),
);

export const finalizeRecordingRequestSchema = typed<FinalizeRecordingRequest>(
  z.object({
    endedAtEpochMs: z.number(),
    durationMs: z.number().nonnegative(),
    title: z.string().max(LIMITS.maxTitleLength).optional(),
  }),
);

export const createCommentRequestSchema = typed<CreateCommentRequest>(
  z.object({
    authorName: z.string().min(1).max(LIMITS.maxAuthorNameLength),
    body: z.string().min(1).max(LIMITS.maxCommentLength),
    t: z.number().nullable().optional(),
    parentId: z.string().optional(),
  }),
);

export const putAnnotationsRequestSchema = typed<PutAnnotationsRequest>(
  z.object({
    revision: z.number().int().nonnegative(),
    shapes: z.array(annotationShapeSchema),
  }),
);

export const agentActionSchema = typed<AgentAction>(
  z.discriminatedUnion("action", [
    z.object({ action: z.literal("navigate"), url: z.string() }),
    z.object({
      action: z.literal("click"),
      selector: z.string().optional(),
      text: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
    }),
    z.object({
      action: z.literal("type"),
      selector: z.string().optional(),
      text: z.string(),
      submit: z.boolean().optional(),
    }),
    z.object({ action: z.literal("press"), key: z.string() }),
    z.object({
      action: z.literal("scroll"),
      dy: z.number(),
      dx: z.number().optional(),
    }),
    z.object({
      action: z.literal("wait"),
      ms: z.number().optional(),
      selector: z.string().optional(),
    }),
    z.object({
      action: z.literal("screenshot"),
      fullPage: z.boolean().optional(),
    }),
    z.object({ action: z.literal("snapshot") }),
  ]),
);

export const sandboxClientMsgSchema = typed<SandboxClientMsg>(
  z.discriminatedUnion("type", [
    z.object({
      type: z.literal("mouse"),
      kind: z.enum(["move", "down", "up", "wheel"]),
      x: z.number(),
      y: z.number(),
      button: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
      clickCount: z.number().optional(),
      deltaX: z.number().optional(),
      deltaY: z.number().optional(),
      modifiers: z.number().optional(),
    }),
    z.object({
      type: z.literal("key"),
      kind: z.enum(["down", "up"]),
      key: z.string(),
      code: z.string(),
      text: z.string().optional(),
      modifiers: z.number().optional(),
    }),
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("navigate"), url: z.string() }),
    z.object({
      type: z.literal("history"),
      direction: z.enum(["back", "forward", "reload"]),
    }),
    z.object({
      type: z.literal("resize"),
      width: z.number(),
      height: z.number(),
    }),
    z.object({ type: z.literal("marker"), label: z.string().optional() }),
    z.object({ type: z.literal("stop") }),
    z.object({ type: z.literal("ping") }),
  ]),
);

export const updateRecordingRequestSchema = z.object({
  title: z.string().min(1).max(LIMITS.maxTitleLength).optional(),
  description: z.string().max(8000).optional(),
});
