/**
 * @pangash/schema — recording & event schema, v1.0.0
 * Single source of truth shared by: web (API + viewer), sandbox worker, Chrome extension, MCP, AI.
 * Only the foundation track edits this file. Everyone else files a request in docs/SCHEMA_CHANGE_REQUESTS.md.
 */

export const SCHEMA_VERSION = "1.0.0" as const;
export type SchemaVersion = typeof SCHEMA_VERSION;

/* ───────────────────────── primitives ───────────────────────── */

/** Integer milliseconds. When used as `t`: ms since recording start (t = 0 == startedAtEpochMs). */
export type Ms = number;
/** Integer milliseconds since Unix epoch, from the CAPTURE host's clock. */
export type EpochMs = number;
/** ISO-8601 UTC string, e.g. "2026-12-02T06:00:00.000Z". */
export type IsoDateTime = string;
/** 24-char URL-safe random id (nanoid(24), ~143 bits). Doubles as the unguessable share token: /r/{id}. */
export type RecordingId = string;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Reference to a blob in the BlobStore (local filesystem by default; any S3-compatible store in deploy mode).
 * `url` is added by the read API: a short-lived signed GET. **It MAY be relative** (e.g. "/api/v1/blob/rec/…?exp=…&sig=…"):
 * every consumer resolves it against ITS OWN base URL for the web app (browser: same origin; worker container: WEB_URL;
 * extension/MCP: the configured server URL). Never store absolute URLs in the database.
 */
export interface AssetRef {
  key: string;
  url?: string;
}

/** Lower-cased header names. Multi-value headers joined with ", ". Sensitive values already redacted ("[redacted]"). */
export type HeaderMap = Record<string, string>;

export interface StackFrame {
  functionName?: string;
  url: string;
  line: number;
  column: number;
}

/* ───────────────────────── recording ───────────────────────── */

export type RecordingKind = "video" | "screenshot";
export type CaptureSource = "extension" | "sandbox";
export type RecordingStatus = "recording" | "processing" | "ready" | "failed";

export interface PageInfo {
  /** URL at the moment capture started. Navigations are separate events. */
  url: string;
  title?: string;
  referrer?: string;
}

export interface DeviceInfo {
  userAgent: string;
  browser: { name: string; version: string };
  os: { name: string; version?: string };
  viewport: { width: number; height: number; dpr: number };
  screen?: { width: number; height: number };
  language: string;
  timezone: string;
  colorScheme?: "light" | "dark";
  touch?: boolean;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  network?: { effectiveType?: string; downlinkMbps?: number; rttMs?: number; saveData?: boolean };
  /** Filled by the server at ingest when a geo header is available (deploy mode, e.g. x-vercel-ip-country). Capture clients leave it empty. */
  geo?: { country?: string };
}

export interface SandboxInfo {
  targetUrl: string;
  image?: string;
  region?: string;
  machineId?: string;
  limits: { memoryMb: number; cpus: number; maxDurationSec: number };
  /** "public-only" = RFC1918/link-local/metadata addresses blocked (default). */
  egressPolicy: "public-only" | "allowlist";
  /** True when any MCP/agent control tool drove this session. */
  agentControlled: boolean;
}

export interface ExtensionInfo {
  version: string;
  captureMode: "tab-video" | "tab-screenshot" | "fullpage-screenshot";
}

/** One continuous playable media file. Normally exactly one per recording (more only if pause/resume is added). */
export interface VideoSegment {
  id: string;
  index: number;
  mimeType: "video/mp4" | "video/webm";
  asset: AssetRef;
  poster?: AssetRef;
  /**
   * Position of media time 0 on the shared clock.
   * Playback mapping:  t = startOffsetMs + video.currentTime * 1000
   * Seek mapping:      video.currentTime = (t - startOffsetMs) / 1000
   */
  startOffsetMs: Ms;
  durationMs: Ms;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
}

export interface VideoInfo {
  segments: VideoSegment[];
}

export interface EventCounts {
  console: number;
  consoleErrors: number;
  errors: number;
  network: number;
  networkFailed: number; // status >= 400, failed, or graphql.hasErrors
  actions: number;
  navigations: number;
}

export interface ReproStep {
  t: Ms;
  text: string;
  /** seq of the ActionEvent / NavigationEvent this step was derived from, if any. */
  eventSeq?: number;
}

/** RESERVED for the optional AI stretch phase (last item). Core phases never read or write it; keep the field optional everywhere. */
export interface AiSummary {
  status: "pending" | "ready" | "failed";
  model?: string;
  generatedAt?: IsoDateTime;
  title?: string;
  summary?: string;
  severity?: "low" | "medium" | "high" | "critical";
  reproSteps?: ReproStep[];
  suspectedCause?: string;
  /** seqs of events the summary cites as evidence. */
  evidenceSeqs?: number[];
}

export interface Recording {
  schemaVersion: SchemaVersion;
  id: RecordingId;
  kind: RecordingKind;
  source: CaptureSource;
  status: RecordingStatus;
  failureReason?: string;
  title: string;
  description?: string;
  createdAt: IsoDateTime;
  /** T0 of the shared clock (capture host's Date.now() when capture began). */
  startedAtEpochMs: EpochMs;
  endedAtEpochMs?: EpochMs;
  durationMs: Ms;
  page: PageInfo;
  device: DeviceInfo;
  sandbox?: SandboxInfo;
  extension?: ExtensionInfo;
  video?: VideoInfo;
  screenshots: ScreenshotAsset[];
  counts: EventCounts;
  /** Free-form key/values (feature flags, user id…), like jam.metadata(). Max 32 KiB serialized. */
  metadata: Record<string, JsonValue>;
  /** Optional, AI stretch phase only. */
  ai?: AiSummary;
  commentCount: number;
}

/* ───────────────────────── events (timeline) ───────────────────────── */

/**
 * Every event: `seq` = capture-assigned, 0-based, strictly increasing per recording, UNIQUE (ingest is idempotent on it).
 * `t` = ms since recording start (see clock rules in EVENT_SCHEMA.md §2). Events may arrive out of `t` order; consumers sort by (t, seq).
 */
export interface EventBase {
  seq: number;
  t: Ms;
}

export interface ConsoleArg {
  kind: "string" | "number" | "boolean" | "null" | "undefined" | "object" | "array" | "error" | "function" | "symbol" | "bigint" | "dom" | "other";
  /** Human-readable preview, what DevTools would print. Max 1,000 chars. */
  preview: string;
  json?: JsonValue;
  truncated?: boolean;
}

export type ConsoleLevel = "log" | "info" | "warn" | "error" | "debug" | "trace";

export interface ConsoleEvent extends EventBase {
  type: "console";
  level: ConsoleLevel;
  /** Args joined like DevTools. Max 8,000 chars (truncate + set `truncated`). */
  text: string;
  args?: ConsoleArg[];
  stack?: StackFrame[];
  /** "console-api" = console.* call; "browser" = browser-generated (CDP Log.entryAdded: deprecation, violation, network, security…). */
  origin: "console-api" | "browser";
  url?: string;
  truncated?: boolean;
}

export type ResourceType = "document" | "stylesheet" | "script" | "image" | "media" | "font" | "xhr" | "fetch" | "websocket" | "other";

export interface NetworkTiming {
  /** Wall duration from request start (`t`) to completion/failure. Undefined while phase = "pending". */
  durationMs?: Ms;
  queuedMs?: Ms;
  dnsMs?: Ms;
  connectMs?: Ms;
  tlsMs?: Ms;
  sendMs?: Ms;
  /** Time to first byte (waiting). */
  waitMs?: Ms;
  receiveMs?: Ms;
}

export interface NetworkBody {
  mimeType?: string;
  /** Size of the full body in bytes (decoded) when known, else of what was captured. */
  sizeBytes: number;
  encoding: "utf8" | "base64";
  /** Inline when <= LIMITS.inlineBodyBytes. Otherwise stored as an `asset` (<= LIMITS.maxBodyBytes). */
  text?: string;
  asset?: AssetRef;
  truncated: boolean;
  /** Why no body is present. Binary bodies (image/video/font/octet-stream) are never stored. */
  omittedReason?: "binary" | "too-large" | "streaming" | "unavailable" | "policy";
}

export interface GraphqlInfo {
  operationName?: string;
  operationType?: "query" | "mutation" | "subscription";
  /** True when response JSON has a non-empty `errors` array, even if HTTP status was 200. */
  hasErrors: boolean;
  errorMessages?: string[];
}

/**
 * ONE merged record per request. Emit when the request finishes/fails (phase "complete"/"failed").
 * Requests still open at stop are emitted with phase "pending". `t` = request start.
 */
export interface NetworkEvent extends EventBase {
  type: "network";
  requestId: string;
  phase: "complete" | "failed" | "pending";
  method: string;
  /** Full URL, query params in REDACTED_QUERY_PARAMS replaced with "[redacted]". */
  url: string;
  host: string;
  resourceType: ResourceType;
  status?: number;
  statusText?: string;
  protocol?: string;
  fromCache?: boolean;
  mimeType?: string;
  request: { headers: HeaderMap; body?: NetworkBody };
  response?: { headers: HeaderMap; body?: NetworkBody };
  /** Bytes over the wire / decoded size. */
  transferSizeBytes?: number;
  timing: NetworkTiming;
  failure?: { errorText: string; canceled?: boolean; blockedReason?: string; corsError?: string };
  initiator?: { type: "parser" | "script" | "preload" | "other"; url?: string; line?: number; stack?: StackFrame[] };
  graphql?: GraphqlInfo;
  /** Names of headers/params/fields that were redacted (for the viewer's "redacted" badge). */
  redactions?: string[];
}

export type ActionKind = "click" | "dblclick" | "contextmenu" | "input" | "change" | "keypress" | "scroll" | "submit" | "select" | "resize";

export interface ActionTarget {
  /** Stable-ish CSS selector (prefers data-testid / id / aria-label / nth-of-type path). */
  selector: string;
  tag: string;
  id?: string;
  /** Visible text or accessible name, max 80 chars. */
  text?: string;
  role?: string;
  /** Associated <label> / aria-label / placeholder, max 80 chars. */
  label?: string;
  name?: string;
  href?: string;
  inputType?: string;
  rect?: Rect;
  frameUrl?: string;
}

export interface ActionValue {
  /** True => `text` is omitted. Passwords, card/OTP/email/phone-like fields and anything matching SENSITIVE_FIELD_PATTERNS are always masked. */
  masked: boolean;
  text?: string;
  length: number;
  checked?: boolean;
  selectedLabel?: string;
  inputType?: string;
}

export interface ActionEvent extends EventBase {
  type: "action";
  kind: ActionKind;
  /** "agent" = performed through an MCP/agent control tool. */
  actor: "user" | "agent";
  url: string;
  target?: ActionTarget;
  pointer?: { x: number; y: number; pageX: number; pageY: number; button?: 0 | 1 | 2 };
  value?: ActionValue;
  /** Only for non-text keys & shortcuts (Enter, Escape, Tab, Ctrl+K…). Printable typing is represented by `input`. */
  key?: { key: string; code: string; modifiers: Array<"ctrl" | "alt" | "shift" | "meta"> };
  scroll?: { x: number; y: number };
  viewport?: { width: number; height: number };
}

export interface NavigationEvent extends EventBase {
  type: "navigation";
  url: string;
  title?: string;
  navigationType: "load" | "reload" | "history" | "spa" | "redirect";
  isMainFrame: boolean;
  frameId?: string;
  initiator: "user" | "agent" | "page";
  status?: number;
}

export interface ErrorEvent extends EventBase {
  type: "error";
  source: "exception" | "unhandledrejection" | "csp" | "resource" | "crash" | "sandbox-limit" | "capture";
  message: string;
  name?: string;
  stack?: StackFrame[];
  url?: string;
  line?: number;
  column?: number;
  fatal?: boolean;
}

/** Sandbox only (Domain 8 evidence): sampled every ~2 s from the container's cgroup. */
export interface ResourceSampleEvent extends EventBase {
  type: "resource";
  cpuPercent: number;
  memoryMb: number;
  memoryLimitMb: number;
  pids?: number;
}

/** A user/agent "flag this moment" press, or a custom log (like jam.metadata / custom logs). */
export interface MarkerEvent extends EventBase {
  type: "marker";
  label?: string;
  actor: "user" | "agent";
}

export interface CustomEvent extends EventBase {
  type: "custom";
  name: string;
  data: JsonValue;
}

export type PangashEvent =
  | ConsoleEvent
  | NetworkEvent
  | ActionEvent
  | NavigationEvent
  | ErrorEvent
  | ResourceSampleEvent
  | MarkerEvent
  | CustomEvent;

export type EventType = PangashEvent["type"];
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
/** What capture adapters produce; the sink assigns `seq`. */
export type EventDraft = DistributiveOmit<PangashEvent, "seq">;

/* ───────────────────────── screenshots & annotations ───────────────────────── */

/** Normalized coordinates: 0..1 of the screenshot's width/height (origin top-left). Resolution independent. */
export interface Point {
  x: number;
  y: number;
}
export interface NRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface ShapeBase {
  id: string;
  /** CSS color, e.g. "#ef4444". */
  color: string;
  /** Fraction of image width (e.g. 0.004). */
  strokeWidth?: number;
}
export type AnnotationShape =
  | (ShapeBase & { type: "arrow"; from: Point; to: Point })
  | (ShapeBase & { type: "rect"; rect: NRect })
  | (ShapeBase & { type: "ellipse"; rect: NRect })
  | (ShapeBase & { type: "text"; at: Point; text: string; /** fraction of image height */ fontSize: number })
  | (ShapeBase & { type: "pen"; points: Point[] })
  | (ShapeBase & { type: "highlight"; rect: NRect })
  /** Irreversible redaction: viewers/exports must render opaque or pixelated, and the ORIGINAL asset is replaced when "burn in" is chosen. */
  | (ShapeBase & { type: "blur"; rect: NRect });

export interface AnnotationDoc {
  screenshotId: string;
  /** Optimistic concurrency: PUT must send the current revision. */
  revision: number;
  shapes: AnnotationShape[];
  updatedAt: IsoDateTime;
}

export interface ScreenshotAsset {
  id: string;
  /** Position on the shared clock (for video recordings' mid-recording screenshots; 0 for screenshot-kind). */
  t: Ms;
  kind: "viewport" | "fullpage" | "crop" | "frame";
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  dpr: number;
  asset: AssetRef;
  thumb?: AssetRef;
  /** Flattened image with annotations burned in (for Slack/GitHub/MCP). Produced client-side by the annotation editor. */
  rendered?: AssetRef;
  sizeBytes: number;
  annotations?: AnnotationDoc;
}

/* ───────────────────────── comments (no accounts) ───────────────────────── */

export interface Comment {
  id: string; // uuid
  recordingId: RecordingId;
  /** Position on the shared clock, or null for a general comment. */
  t: Ms | null;
  authorName: string;
  body: string;
  createdAt: IsoDateTime;
  parentId?: string;
  deleted?: boolean;
}
export interface CreateCommentRequest {
  authorName: string; // 1..40 chars
  body: string; // 1..2000 chars
  t?: Ms | null;
  parentId?: string;
}
export interface ListCommentsResponse {
  comments: Comment[];
}

/* ───────────────────────── HTTP API v1 (web app) ─────────────────────────
 * Base: {WEB_URL}/api/v1
 * Auth:
 *   WRITE (ingest)   Authorization: Bearer <INGEST_KEY>            — extension + worker
 *   READ recording   none; the unguessable id is the capability
 *   EDIT actions     header x-edit-token: <editToken> (returned at create) or INGEST_KEY
 *   LIBRARY / list   cookie set by POST /api/v1/unlock {passphrase} or INGEST_KEY
 *   MCP              Authorization: Bearer <MCP_TOKEN>  on /api/mcp
 * Errors: HTTP status + { error: { code: string; message: string } }.
 * ───────────────────────────────────────────────────────────────────────── */

export interface ApiError {
  error: { code: string; message: string };
}

/** POST /recordings */
export interface CreateRecordingRequest {
  schemaVersion: SchemaVersion;
  kind: RecordingKind;
  source: CaptureSource;
  title?: string;
  startedAtEpochMs: EpochMs;
  page: PageInfo;
  device: DeviceInfo;
  sandbox?: SandboxInfo;
  extension?: ExtensionInfo;
  metadata?: Record<string, JsonValue>;
}
export interface CreateRecordingResponse {
  id: RecordingId;
  /** {WEB_URL}/r/{id} */
  shareUrl: string;
  /** Secret for the creator: rename, delete, annotate, push to Slack/GitHub. Open the viewer as {shareUrl}#edit={editToken}. */
  editToken: string;
}

/** POST /recordings/:id/events — body size <= LIMITS.maxBatchBytes. Idempotent per (id, batchSeq) AND per event seq. */
export interface EventBatch {
  schemaVersion: SchemaVersion;
  recordingId: RecordingId;
  /** 0-based, +1 per batch, per recording. */
  batchSeq: number;
  events: PangashEvent[];
}
export interface EventBatchResponse {
  accepted: number;
  duplicate: boolean;
}

export type AssetKind = "video-segment" | "video-poster" | "screenshot" | "screenshot-thumb" | "screenshot-rendered" | "network-body";

/**
 * POST /recordings/:id/assets — returns a signed PUT target. Clients upload bytes to `upload.url` (NOT through the JSON API).
 * `upload.url` MAY be relative (local filesystem driver → the web app's own /api/v1/blob route); resolve it against your web base URL.
 * With the S3 driver it is an absolute presigned URL. Behaviour is identical for the client either way.
 */
export interface InitAssetRequest {
  kind: AssetKind;
  contentType: string;
  sizeBytes: number;
}
export interface InitAssetResponse {
  assetId: string;
  key: string;
  upload: { method: "PUT"; url: string; headers: Record<string, string>; expiresAt: IsoDateTime };
}

/** POST /recordings/:id/assets/:assetId/complete — registers the uploaded blob in the recording. */
export type CompleteAssetRequest =
  | { kind: "video-segment"; segment: Omit<VideoSegment, "asset" | "poster" | "id"> & { posterAssetId?: string } }
  | { kind: "video-poster" }
  | { kind: "screenshot"; screenshot: Omit<ScreenshotAsset, "asset" | "thumb" | "rendered" | "annotations" | "id"> & { thumbAssetId?: string } }
  | { kind: "screenshot-thumb" | "screenshot-rendered"; screenshotId: string }
  | { kind: "network-body"; eventSeq: number; which: "request" | "response" };
export interface CompleteAssetResponse {
  assetId: string;
  key: string;
}

/** POST /recordings/:id/finalize */
export interface FinalizeRecordingRequest {
  endedAtEpochMs: EpochMs;
  durationMs: Ms;
  title?: string;
}
/** Response: Recording (status "processing" → "ready" once AI summary hook returned/skipped). */

/** GET /recordings/:id → Recording (asset urls signed, `blobKey`s present). Never contains the editToken. */
/** GET /recordings/:id/events?types=console,network&after=<seq>&limit=<=2000&tFrom=&tTo=&q=  */
export interface ListEventsResponse {
  events: PangashEvent[];
  /** Pass as `after` for the next page; null when exhausted. */
  nextAfterSeq: number | null;
  total: number;
}
/** GET /recordings/:id/events/:seq/body?which=request|response → NetworkBody (with signed asset url if stored as a blob) */

/** PATCH /recordings/:id (edit token) */
export interface UpdateRecordingRequest {
  title?: string;
  description?: string;
}
/** DELETE /recordings/:id (edit token) */

/** GET|POST /recordings/:id/comments · DELETE /recordings/:id/comments/:commentId (edit token only). Rate limit: 10 posts / 5 min / IP. */
/** PUT /recordings/:id/screenshots/:screenshotId/annotations (edit token) */
export interface PutAnnotationsRequest {
  revision: number;
  shapes: AnnotationShape[];
}

/** GET /recordings?limit&before — requires library cookie or INGEST_KEY */
export interface ListRecordingsResponse {
  recordings: Recording[];
  nextBefore: IsoDateTime | null;
}

/* ───────────────────────── sandbox worker (local Docker container) ─────────────────────────
 * Base: {WORKER_URL}/v1   Auth (REST): Authorization: Bearer <WORKER_SECRET> — called ONLY by the web app server-side.
 * Browser ↔ worker WebSocket: ws://localhost:8787/ws/{sessionId}?token=<short-lived HMAC token minted by web, 5 min>
 *   (wss://… when the worker sits behind a tunnel in the optional deploy phase). Never rely on SSE — only WebSocket + plain HTTP.
 * The browser never receives WORKER_SECRET. The worker never touches Postgres or blob-store credentials: it talks to the web ingest API.
 * ───────────────────────────────────────────────────────────────────────── */

export interface CreateSandboxSessionRequest {
  targetUrl: string; // http(s) only
  title?: string;
  viewport?: { width: number; height: number }; // default 1280x720
  maxDurationSec?: number; // <= LIMITS.maxSandboxDurationSec
  agentControl?: boolean;
}
export interface CreateSandboxSessionResponse {
  sessionId: string;
  recordingId: RecordingId;
  shareUrl: string;
  editToken: string;
  wsUrl: string; // includes token
}
export interface SandboxSessionStatus {
  sessionId: string;
  recordingId: RecordingId;
  state: "starting" | "recording" | "stopping" | "ready" | "failed";
  elapsedMs: Ms;
  error?: string;
}

/** Client → worker (WS text frames, JSON). Coordinates are viewport CSS pixels. */
export type SandboxClientMsg =
  | { type: "mouse"; kind: "move" | "down" | "up" | "wheel"; x: number; y: number; button?: 0 | 1 | 2; clickCount?: number; deltaX?: number; deltaY?: number; modifiers?: number }
  | { type: "key"; kind: "down" | "up"; key: string; code: string; text?: string; modifiers?: number }
  | { type: "text"; text: string }
  | { type: "navigate"; url: string }
  | { type: "history"; direction: "back" | "forward" | "reload" }
  | { type: "resize"; width: number; height: number }
  | { type: "marker"; label?: string }
  | { type: "stop" }
  | { type: "ping" };

/** Worker → client. Text frames = JSON below. Binary frames = screencast: [u8 0x01][u32be t_ms][JPEG bytes]. */
export type SandboxServerMsg =
  | { type: "status"; state: SandboxSessionStatus["state"]; recordingId: RecordingId; shareUrl?: string }
  | { type: "frame-meta"; width: number; height: number }
  | { type: "stats"; cpuPercent: number; memoryMb: number; memoryLimitMb: number; elapsedMs: Ms; maxDurationSec: number }
  | { type: "page"; url: string; title?: string }
  | { type: "event"; event: PangashEvent } // optional live tail (stretch)
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

/** POST /sessions/:id/actions — agent control (MCP). Every action is recorded as ActionEvent/NavigationEvent with actor "agent". No arbitrary JS eval, by design. */
export type AgentAction =
  | { action: "navigate"; url: string }
  | { action: "click"; selector?: string; text?: string; x?: number; y?: number }
  | { action: "type"; selector?: string; text: string; submit?: boolean }
  | { action: "press"; key: string }
  | { action: "scroll"; dy: number; dx?: number }
  | { action: "wait"; ms?: number; selector?: string }
  | { action: "screenshot"; fullPage?: boolean }
  /** Compact text snapshot for LLMs: URL, title, visible text, interactive elements with selectors. */
  | { action: "snapshot" };
export interface AgentActionResult {
  ok: boolean;
  error?: string;
  url: string;
  title?: string;
  screenshot?: AssetRef;
  snapshot?: string;
}
/** POST /sessions/:id/stop → SandboxSessionStatus ; GET /sessions/:id ; GET /healthz ;
 *  POST /frames { videoUrl: string; timestampsMs: number[]; width?: number } → { frames: Array<{ t: Ms; jpegBase64: string }> } (ffmpeg, used by MCP get_frames) */

/* ───────────────────────── capture adapter contracts (@pangash/capture-core) ───────────────────────── */

export interface ClockAnchor {
  startedAtEpochMs: EpochMs;
  /** Convert capture-host epoch ms to `t`. Clamps to >= 0, rounds to integer. */
  toT(epochMs: EpochMs): Ms;
  now(): Ms;
}

/** Transport-agnostic CDP: chrome-remote-interface (worker) or chrome.debugger (extension). */
export interface CdpTransport {
  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
}

export interface EventSink {
  /** Assigns the next seq, batches (<= LIMITS.maxBatchBytes, flush every 1 s or 100 events), retries, uploads oversized bodies as assets. */
  emit(event: EventDraft): number;
  flush(): Promise<void>;
}

export interface CaptureOptions {
  captureBodies: boolean;
  /** "safe" (default): mask sensitive fields only. "none": mask every input. */
  captureInputValues: "safe" | "none";
  redactHeaders: string[];
  redactQueryParams: string[];
}

export interface CdpNormalizer {
  /** Feed every CDP event (Network.*, Runtime.*, Log.*, Page.*). */
  handle(method: string, params: unknown): void;
  /** Emit "pending" network events for still-open requests; flush sink. */
  close(): Promise<void>;
}
// export function createCdpNormalizer(opts: { clock: ClockAnchor; transport: CdpTransport; sink: EventSink; options: CaptureOptions }): CdpNormalizer;

/* ───────────────────────── limits & defaults ───────────────────────── */

export const LIMITS = {
  maxBatchBytes: 900_000,
  maxEventsPerBatch: 500,
  maxEventsPerRecording: 20_000,
  inlineBodyBytes: 16_384,
  maxBodyBytes: 1_048_576,
  maxVideoBytes: 150 * 1024 * 1024,
  /** Deploy mode on Supabase Storage free (50 MB per file): cap video at this and lower bitrate/duration accordingly. */
  deployMaxVideoBytes: 45 * 1024 * 1024,
  maxRecordingDurationSec: 600,
  maxSandboxDurationSec: 300,
  maxScreenshotBytes: 15 * 1024 * 1024,
  maxMetadataBytes: 32_768,
  maxCommentLength: 2_000,
  maxAuthorNameLength: 40,
  maxTitleLength: 200,
  consoleTextMaxChars: 8_000,
  consoleArgPreviewMaxChars: 1_000,
} as const;

export const REDACTED = "[redacted]" as const;
export const DEFAULT_REDACTED_HEADERS = ["authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key", "x-auth-token", "x-csrf-token", "x-xsrf-token"] as const;
export const DEFAULT_REDACTED_QUERY_PARAMS = ["token", "access_token", "id_token", "refresh_token", "api_key", "apikey", "key", "secret", "password", "pwd", "code", "session", "sig", "signature"] as const;
/** Field name/id/label/autocomplete/type patterns whose values are ALWAYS masked in ActionEvents and body JSON keys redacted. */
export const SENSITIVE_FIELD_PATTERNS: readonly RegExp[] = [
  /pass(word)?/i, /pwd/i, /secret/i, /token/i, /otp|one[-_ ]?time|2fa|mfa|totp/i, /card|cc[-_ ]?(num|number|csc|cvc|exp)|cvv|cvc/i, /ssn|social[-_ ]?security/i, /iban|routing|account[-_ ]?number/i, /e-?mail/i, /phone|tel/i,
];

export const EVENT_TYPES: readonly EventType[] = ["console", "network", "action", "navigation", "error", "resource", "marker", "custom"];

/* ───────────────────────── deploy mode only (optional last phase, Track 08) ─────────────────────────
 * When the web app is deployed (Vercel) but the sandbox worker stays on the owner's PC behind a Cloudflare quick tunnel
 * (hostname changes on every start), the worker announces itself. Stored in a single-row `worker_registry` table.
 * Auth: Authorization: Bearer <WORKER_SECRET>. Never used in local mode (WORKER_URL is static there).
 */

/** POST /api/v1/worker/register — called by the worker on start and every 60 s (heartbeat). */
export interface RegisterWorkerRequest {
  /** https base URL of the tunnel, e.g. "https://random-words.trycloudflare.com" (REST at /v1, WS at wss://same-host/ws/:id). */
  workerUrl: string;
  version: string;
  /** Free-form capability flags, e.g. ["agent-control"]. */
  features?: string[];
}

/** GET /api/v1/worker/status (public, no secrets) — lets the /sandbox page show "sandbox online/offline". */
export interface WorkerStatusResponse {
  online: boolean;
  /** Epoch ms of the last heartbeat, or null if never registered. */
  lastSeenEpochMs: number | null;
  /** Same-origin proxy is NOT used; browsers connect to the worker's wss URL directly. */
  wsBase: string | null;
}
