import {
  LIMITS,
  type CaptureOptions,
  type CdpNormalizer,
  type CdpTransport,
  type ClockAnchor,
  type ConsoleArg,
  type ConsoleLevel,
  type EventDraft,
  type EventSink,
  type HeaderMap,
  type NetworkBody,
  type NetworkTiming,
  type ResourceType,
  type StackFrame,
} from "@pangash/schema";
import { clipUtf8 } from "../bytes";
import { networkStartEpochMs } from "../clock";

interface CdpTiming {
  dnsStart?: number;
  dnsEnd?: number;
  connectStart?: number;
  connectEnd?: number;
  sslStart?: number;
  sslEnd?: number;
  sendStart?: number;
  sendEnd?: number;
  receiveHeadersEnd?: number;
}

interface OpenRequest {
  requestId: string;
  reqMono: number;
  reqWall: number;
  method: string;
  url: string;
  headers: HeaderMap;
  postData?: string;
  resourceType: ResourceType;
  initiator?: NetworkInitiator;
  status?: number;
  statusText?: string;
  protocol?: string;
  fromCache?: boolean;
  mimeType?: string;
  responseHeaders?: HeaderMap;
  timing?: CdpTiming;
  encodedDataLength?: number;
  failure?: { errorText: string; canceled?: boolean; blockedReason?: string; corsError?: string };
  done: boolean;
}

interface NetworkInitiator {
  type: "parser" | "script" | "preload" | "other";
  url?: string;
  line?: number;
  stack?: StackFrame[];
}

const TEXTUAL_TYPES = new Set<ResourceType>(["xhr", "fetch", "document"]);

export function createCdpNormalizer(input: {
  clock: ClockAnchor;
  transport: CdpTransport;
  sink: EventSink;
  options: CaptureOptions;
  /** Main-frame navigations to skip. The session emits the opening navigation itself. */
  skipMainFrameNavigations?: number;
}): CdpNormalizer {
  const requests = new Map<string, OpenRequest>();
  const inflight = new Set<Promise<void>>();
  let skipNav = input.skipMainFrameNavigations ?? 0;
  let closed = false;

  const track = (work: Promise<void>) => {
    inflight.add(work);
    void work.finally(() => inflight.delete(work));
  };

  const finish = (requestId: string, phase: "complete" | "failed", finishMono: number) => {
    const request = requests.get(requestId);
    if (!request || request.done) return;
    request.done = true;
    track(emitNetwork(request, phase, finishMono));
  };

  async function emitNetwork(request: OpenRequest, phase: "complete" | "failed" | "pending", finishMono: number) {
    const durationMs = phase === "pending" ? undefined : Math.max(0, Math.round((finishMono - request.reqMono) * 1000));
    const requestBody = await requestBodyOf(request);
    const responseBody = phase === "complete" ? await responseBodyOf(request) : undefined;
    const graphql = graphqlInfo(request.method, requestBody?.text, responseBody?.text);
    const t = input.clock.toT(networkStartEpochMs(request.reqWall));
    input.sink.emit({
      type: "network",
      t,
      requestId: request.requestId,
      phase,
      method: request.method,
      url: request.url,
      host: hostOf(request.url),
      resourceType: request.resourceType,
      status: request.status,
      statusText: request.statusText,
      protocol: request.protocol,
      fromCache: request.fromCache,
      mimeType: request.mimeType,
      request: { headers: request.headers, body: requestBody },
      response: request.responseHeaders || responseBody ? { headers: request.responseHeaders ?? {}, body: responseBody } : undefined,
      transferSizeBytes: request.encodedDataLength,
      timing: timingOf(request.timing, durationMs),
      failure: request.failure,
      initiator: request.initiator,
      graphql,
    });
  }

  async function requestBodyOf(request: OpenRequest): Promise<NetworkBody | undefined> {
    let text = request.postData;
    if (!text && input.options.captureBodies && TEXTUAL_TYPES.has(request.resourceType)) {
      try {
        const result = await input.transport.send<{ postData?: string }>("Network.getRequestPostData", {
          requestId: request.requestId,
        });
        text = result.postData;
      } catch {
        text = undefined;
      }
    }
    if (!text) return undefined;
    return textualBody(text, headerMime(request.headers) ?? "text/plain");
  }

  async function responseBodyOf(request: OpenRequest): Promise<NetworkBody | undefined> {
    const mime = request.mimeType ?? "";
    if (!TEXTUAL_TYPES.has(request.resourceType)) {
      return binaryOrUndefined(mime);
    }
    if (!isTextualMime(mime) && mime !== "") {
      return { mimeType: mime, sizeBytes: 0, encoding: "utf8", truncated: false, omittedReason: "binary" };
    }
    if (!input.options.captureBodies) {
      return { mimeType: mime || undefined, sizeBytes: 0, encoding: "utf8", truncated: false, omittedReason: "policy" };
    }
    try {
      const result = await input.transport.send<{ body: string; base64Encoded: boolean }>("Network.getResponseBody", {
        requestId: request.requestId,
      });
      if (result.base64Encoded) {
        return { mimeType: mime || undefined, sizeBytes: result.body.length, encoding: "base64", truncated: false, omittedReason: "binary" };
      }
      return textualBody(result.body, mime || "text/plain");
    } catch {
      return { mimeType: mime || undefined, sizeBytes: 0, encoding: "utf8", truncated: false, omittedReason: "unavailable" };
    }
  }

  return {
    handle(method: string, params: unknown) {
      if (closed) return;
      const message = (params ?? {}) as Record<string, unknown>;
      if (method === "Network.requestWillBeSent") onRequest(message);
      else if (method === "Network.requestWillBeSentExtraInfo") onRequestExtra(message);
      else if (method === "Network.responseReceived") onResponse(message);
      else if (method === "Network.responseReceivedExtraInfo") onResponseExtra(message);
      else if (method === "Network.loadingFinished") {
        const id = String(message.requestId ?? "");
        const request = requests.get(id);
        if (request && typeof message.encodedDataLength === "number") request.encodedDataLength = message.encodedDataLength;
        finish(id, "complete", numberOr(message.timestamp, request?.reqMono ?? 0));
      } else if (method === "Network.loadingFailed") onFailed(message);
      else if (method === "Network.webSocketCreated") onSocket(message);
      else if (method === "Runtime.consoleAPICalled") onConsole(message);
      else if (method === "Runtime.exceptionThrown") onException(message);
      else if (method === "Runtime.bindingCalled") onBinding(message);
      else if (method === "Log.entryAdded") onLog(message);
      else if (method === "Page.frameNavigated" || method === "Page.navigatedWithinDocument") onNav(method, message);
      else if (method === "Inspector.targetCrashed") {
        input.sink.emit({
          type: "error",
          t: input.clock.now(),
          source: "crash",
          message: "Renderer crashed",
          fatal: true,
        });
      }
    },
    async close() {
      closed = true;
      await Promise.all([...inflight]);
      for (const request of requests.values()) {
        if (!request.done) {
          request.done = true;
          await emitNetwork(request, "pending", request.reqMono);
        }
      }
      await input.sink.flush();
    },
  };

  function onRequest(message: Record<string, unknown>) {
    const requestId = String(message.requestId ?? "");
    const existing = requests.get(requestId);
    if (existing && !existing.done) {
      existing.done = true;
      const redirect = message.redirectResponse as { status?: number; statusText?: string; headers?: unknown } | undefined;
      if (redirect) {
        existing.status = redirect.status;
        existing.statusText = redirect.statusText;
        existing.responseHeaders = headerMap(redirect.headers);
      }
      track(emitNetwork(existing, "complete", numberOr(message.timestamp, existing.reqMono)));
    }
    const raw = (message.request ?? {}) as { url?: string; method?: string; headers?: unknown; postData?: string };
    requests.set(requestId, {
      requestId,
      reqMono: numberOr(message.timestamp, 0),
      reqWall: numberOr(message.wallTime, numberOr(message.timestamp, 0)),
      method: raw.method ?? "GET",
      url: raw.url ?? "",
      headers: headerMap(raw.headers),
      postData: raw.postData,
      resourceType: mapResource(message.type),
      initiator: mapInitiator(message.initiator),
      done: false,
    });
  }

  function onRequestExtra(message: Record<string, unknown>) {
    const request = requests.get(String(message.requestId ?? ""));
    if (!request) return;
    request.headers = { ...request.headers, ...headerMap(message.headers) };
  }

  function onResponse(message: Record<string, unknown>) {
    const request = requests.get(String(message.requestId ?? ""));
    if (!request) return;
    const response = (message.response ?? {}) as {
      status?: number;
      statusText?: string;
      headers?: unknown;
      mimeType?: string;
      protocol?: string;
      fromDiskCache?: boolean;
      fromPrefetchCache?: boolean;
      timing?: CdpTiming;
      encodedDataLength?: number;
    };
    request.status = response.status;
    request.statusText = response.statusText;
    request.mimeType = response.mimeType;
    request.protocol = response.protocol;
    request.fromCache = Boolean(response.fromDiskCache || response.fromPrefetchCache);
    request.responseHeaders = headerMap(response.headers);
    request.timing = response.timing;
    if (typeof response.encodedDataLength === "number") request.encodedDataLength = response.encodedDataLength;
    if (message.type) request.resourceType = mapResource(message.type);
  }

  function onResponseExtra(message: Record<string, unknown>) {
    const request = requests.get(String(message.requestId ?? ""));
    if (!request) return;
    request.responseHeaders = { ...request.responseHeaders, ...headerMap(message.headers) };
    if (typeof message.statusCode === "number") request.status = message.statusCode;
  }

  function onFailed(message: Record<string, unknown>) {
    const request = requests.get(String(message.requestId ?? ""));
    if (!request) return;
    const cors = message.corsErrorStatus as { corsError?: string } | undefined;
    request.failure = {
      errorText: String(message.errorText ?? "net::ERR_FAILED"),
      canceled: message.canceled === true,
      blockedReason: typeof message.blockedReason === "string" ? message.blockedReason : undefined,
      corsError: cors?.corsError,
    };
    finish(String(message.requestId), "failed", numberOr(message.timestamp, request.reqMono));
  }

  function onSocket(message: Record<string, unknown>) {
    const requestId = String(message.requestId ?? "");
    requests.set(requestId, {
      requestId,
      reqMono: input.clock.now() / 1000,
      reqWall: (input.clock.startedAtEpochMs + input.clock.now()) / 1000,
      method: "GET",
      url: String(message.url ?? ""),
      headers: {},
      resourceType: "websocket",
      done: false,
    });
  }

  function onConsole(message: Record<string, unknown>) {
    const level = mapConsoleLevel(String(message.type ?? "log"));
    if (!level) return;
    const args = Array.isArray(message.args) ? message.args.map(consoleArg) : [];
    const text = clipUtf8(args.map((arg) => arg.preview).join(" "), LIMITS.consoleTextMaxChars);
    const stack = stackOf(message.stackTrace);
    input.sink.emit({
      type: "console",
      t: input.clock.toT(numberOr(message.timestamp, input.clock.startedAtEpochMs)),
      level,
      text: text.text,
      args,
      stack: level === "error" || level === "warn" ? stack : undefined,
      origin: "console-api",
      truncated: text.truncated || undefined,
    });
  }

  function onException(message: Record<string, unknown>) {
    const details = (message.exceptionDetails ?? {}) as {
      text?: string;
      url?: string;
      lineNumber?: number;
      columnNumber?: number;
      exception?: { description?: string; className?: string };
      stackTrace?: unknown;
    };
    const messageText = details.exception?.description || details.text || "Uncaught exception";
    input.sink.emit({
      type: "error",
      t: input.clock.toT(numberOr(message.timestamp, input.clock.startedAtEpochMs)),
      source: "exception",
      message: clipUtf8(messageText, LIMITS.consoleTextMaxChars).text,
      name: details.exception?.className,
      stack: stackOf(details.stackTrace),
      url: details.url,
      line: typeof details.lineNumber === "number" ? details.lineNumber + 1 : undefined,
      column: typeof details.columnNumber === "number" ? details.columnNumber + 1 : undefined,
    });
  }

  function onLog(message: Record<string, unknown>) {
    const entry = (message.entry ?? {}) as {
      source?: string;
      level?: string;
      text?: string;
      timestamp?: number;
      url?: string;
      stackTrace?: unknown;
    };
    const level = mapConsoleLevel(entry.level ?? "info") ?? "info";
    const text = clipUtf8(entry.text ?? "", LIMITS.consoleTextMaxChars);
    input.sink.emit({
      type: "console",
      t: input.clock.toT(numberOr(entry.timestamp, input.clock.startedAtEpochMs)),
      level,
      text: text.text,
      origin: "browser",
      url: entry.url,
      stack: level === "error" || level === "warn" ? stackOf(entry.stackTrace) : undefined,
      truncated: text.truncated || undefined,
    });
    if (entry.source === "violation" || /content security policy/i.test(entry.text ?? "")) {
      input.sink.emit({
        type: "error",
        t: input.clock.toT(numberOr(entry.timestamp, input.clock.startedAtEpochMs)),
        source: "csp",
        message: text.text,
        url: entry.url,
      });
    }
  }

  function onNav(method: string, message: Record<string, unknown>) {
    const frame = (message.frame ?? {}) as { id?: string; url?: string; name?: string; parentId?: string };
    const url = method === "Page.navigatedWithinDocument" ? String(message.url ?? "") : String(frame.url ?? "");
    const isMain = method === "Page.navigatedWithinDocument" ? true : !frame.parentId;
    if (isMain && skipNav > 0) {
      skipNav -= 1;
      return;
    }
    if (!isMain) return;
    input.sink.emit({
      type: "navigation",
      t: input.clock.now(),
      url,
      title: typeof frame.name === "string" ? frame.name : undefined,
      navigationType: method === "Page.navigatedWithinDocument" ? "spa" : "load",
      isMainFrame: true,
      frameId: frame.id,
      initiator: "page",
    });
  }

  function onBinding(message: Record<string, unknown>) {
    if (message.name !== "__pangashEmit" || typeof message.payload !== "string") return;
    let parsed: { epochMs?: number; event?: Record<string, unknown> };
    try {
      parsed = JSON.parse(message.payload) as { epochMs?: number; event?: Record<string, unknown> };
    } catch {
      return;
    }
    const event = parsed.event;
    if (!event || typeof event !== "object") return;
    const t = input.clock.toT(typeof parsed.epochMs === "number" ? parsed.epochMs : Date.now());
    if (event.type === "action" && typeof event.kind === "string") {
      input.sink.emit({ ...(event as object), type: "action", t, actor: "user" } as EventDraft);
      return;
    }
    if (event.type === "error") {
      input.sink.emit({
        type: "error",
        t,
        source: "unhandledrejection",
        message: clipUtf8(String(event.message ?? "Unhandled rejection"), LIMITS.consoleTextMaxChars).text,
        name: typeof event.name === "string" ? event.name : undefined,
        url: typeof event.url === "string" ? event.url : undefined,
      });
    }
  }
}

function textualBody(text: string, mimeType: string): NetworkBody {
  const clipped = clipUtf8(text, LIMITS.maxBodyBytes);
  return {
    mimeType,
    sizeBytes: clipped.sizeBytes,
    encoding: "utf8",
    text: clipped.text,
    truncated: clipped.truncated,
  };
}

function binaryOrUndefined(mime: string): NetworkBody | undefined {
  if (!mime) return undefined;
  if (isTextualMime(mime)) return undefined;
  return { mimeType: mime, sizeBytes: 0, encoding: "utf8", truncated: false, omittedReason: "binary" };
}

function isTextualMime(mime: string): boolean {
  const value = mime.toLowerCase();
  return (
    value.includes("json") ||
    value.startsWith("text/") ||
    value.includes("xml") ||
    value.includes("x-www-form-urlencoded") ||
    value.includes("graphql")
  );
}

function headerMime(headers: HeaderMap): string | undefined {
  return headers["content-type"];
}

function graphqlInfo(method: string, requestText?: string, responseText?: string) {
  if (method.toUpperCase() !== "POST" || !requestText) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(requestText);
  } catch {
    return undefined;
  }
  const op = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!op || typeof op !== "object" || typeof (op as { query?: unknown }).query !== "string") return undefined;
  const query = (op as { query: string; operationName?: string }).query;
  const named = (op as { operationName?: string }).operationName;
  const match = /^\s*(query|mutation|subscription)\b/i.exec(query);
  let hasErrors = false;
  const errorMessages: string[] = [];
  if (responseText) {
    try {
      const body = JSON.parse(responseText) as { errors?: Array<{ message?: string }> };
      if (Array.isArray(body.errors) && body.errors.length > 0) {
        hasErrors = true;
        for (const error of body.errors) {
          if (typeof error?.message === "string") errorMessages.push(error.message);
        }
      }
    } catch {
      hasErrors = false;
    }
  }
  return {
    operationName: named,
    operationType: match ? (match[1]!.toLowerCase() as "query" | "mutation" | "subscription") : undefined,
    hasErrors,
    errorMessages: errorMessages.length > 0 ? errorMessages : undefined,
  };
}

export function timingOf(timing: CdpTiming | undefined, durationMs: number | undefined): NetworkTiming {
  const span = (start?: number, end?: number) =>
    start !== undefined && end !== undefined && start >= 0 && end >= start ? Math.round(end - start) : undefined;
  const result: NetworkTiming = {};
  if (durationMs !== undefined) result.durationMs = Math.round(durationMs);
  if (!timing) return result;
  result.queuedMs = timing.connectStart !== undefined && timing.connectStart > 0 ? Math.round(timing.connectStart) : undefined;
  result.dnsMs = span(timing.dnsStart, timing.dnsEnd);
  result.connectMs = span(timing.connectStart, timing.connectEnd);
  result.tlsMs = span(timing.sslStart, timing.sslEnd);
  result.sendMs = span(timing.sendStart, timing.sendEnd);
  result.waitMs =
    timing.receiveHeadersEnd !== undefined && timing.sendEnd !== undefined && timing.receiveHeadersEnd >= 0 && timing.sendEnd >= 0
      ? Math.round(timing.receiveHeadersEnd - timing.sendEnd)
      : undefined;
  result.receiveMs =
    durationMs !== undefined && timing.receiveHeadersEnd !== undefined && timing.receiveHeadersEnd >= 0
      ? Math.max(0, Math.round(durationMs - timing.receiveHeadersEnd))
      : undefined;
  return result;
}

function mapResource(type: unknown): ResourceType {
  switch (String(type ?? "").toLowerCase()) {
    case "document":
      return "document";
    case "stylesheet":
      return "stylesheet";
    case "script":
      return "script";
    case "image":
      return "image";
    case "media":
      return "media";
    case "font":
      return "font";
    case "xhr":
      return "xhr";
    case "fetch":
      return "fetch";
    case "websocket":
      return "websocket";
    default:
      return "other";
  }
}

function mapConsoleLevel(type: string): ConsoleLevel | null {
  switch (type) {
    case "warning":
      return "warn";
    case "verbose":
      return "debug";
    case "assert":
      return "error";
    case "log":
    case "info":
    case "warn":
    case "error":
    case "debug":
    case "trace":
      return type;
    case "dir":
    case "dirxml":
    case "table":
      return "log";
    default:
      return null;
  }
}

function consoleArg(raw: unknown): ConsoleArg {
  const value = (raw ?? {}) as { type?: string; subtype?: string; value?: unknown; description?: string; preview?: { description?: string } };
  const kind = argKind(value.type, value.subtype);
  let preview = "";
  if (typeof value.value === "string" || typeof value.value === "number" || typeof value.value === "boolean") preview = String(value.value);
  else if (value.value === null || value.subtype === "null") preview = "null";
  else preview = value.description || value.preview?.description || value.type || "unknown";
  const clipped = clipUtf8(preview, LIMITS.consoleArgPreviewMaxChars);
  return { kind, preview: clipped.text, truncated: clipped.truncated || undefined };
}

function argKind(type?: string, subtype?: string): ConsoleArg["kind"] {
  if (subtype === "null") return "null";
  if (subtype === "node") return "dom";
  if (subtype === "array") return "array";
  switch (type) {
    case "string":
    case "number":
    case "boolean":
    case "undefined":
    case "function":
    case "symbol":
    case "bigint":
      return type;
    case "object":
      return "object";
    default:
      return "other";
  }
}

function stackOf(raw: unknown): StackFrame[] | undefined {
  const trace = raw as { callFrames?: Array<{ functionName?: string; url?: string; lineNumber?: number; columnNumber?: number }> } | undefined;
  const frames = trace?.callFrames?.flatMap((frame) => {
    if (!frame.url) return [];
    return [
      {
        functionName: frame.functionName || undefined,
        url: frame.url,
        line: (frame.lineNumber ?? 0) + 1,
        column: (frame.columnNumber ?? 0) + 1,
      },
    ];
  });
  return frames && frames.length > 0 ? frames : undefined;
}

function mapInitiator(raw: unknown): NetworkInitiator | undefined {
  const initiator = raw as { type?: string; url?: string; lineNumber?: number; stack?: unknown } | undefined;
  if (!initiator?.type) return undefined;
  const type = initiator.type === "parser" || initiator.type === "script" || initiator.type === "preload" ? initiator.type : "other";
  return {
    type,
    url: initiator.url,
    line: typeof initiator.lineNumber === "number" ? initiator.lineNumber + 1 : undefined,
    stack: stackOf(initiator.stack),
  };
}

function headerMap(raw: unknown): HeaderMap {
  const out: HeaderMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(value)) out[key.toLowerCase()] = value.map(String).join(", ");
    else if (value !== undefined && value !== null) out[key.toLowerCase()] = String(value);
  }
  return out;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
