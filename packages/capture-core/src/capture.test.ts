import { createClockAnchor, LIMITS, redactEvent, SENSITIVE_FIELD_PATTERNS } from "@pangash/schema";
import { describe, expect, it } from "vitest";
import { networkEventEpochMs, networkStartEpochMs } from "./clock";
import { createCdpNormalizer } from "./cdp/normalizer";
import { IngestHttpError, resolveSignedUrl } from "./ingest";
import { SENSITIVE_SOURCE } from "./page/action-recorder";
import { createEventSink } from "./sink";
import type { CdpTransport, EventDraft, EventSink, PangashEvent } from "@pangash/schema";

const T0 = 1_700_000_000_000;

function collector(): { events: EventDraft[]; sink: EventSink } {
  const events: EventDraft[] = [];
  return {
    events,
    sink: {
      emit(event) {
        events.push(event);
        return events.length - 1;
      },
      async flush() {},
    },
  };
}

describe("clock", () => {
  it("maps network monotonic time through the request wall pair", () => {
    const clock = createClockAnchor(T0);
    const reqMono = 100;
    const reqWall = T0 / 1000 + 2;
    const finishMono = 100.24;
    expect(clock.toT(networkStartEpochMs(reqWall))).toBe(2000);
    expect(networkEventEpochMs(reqMono, reqWall, finishMono) - networkStartEpochMs(reqWall)).toBeCloseTo(240, 5);
  });
});

describe("redaction and page patterns", () => {
  it("uses the schema sensitive patterns", () => {
    expect(SENSITIVE_SOURCE).toEqual(SENSITIVE_FIELD_PATTERNS.map((pattern) => pattern.source));
  });

  it("redacts headers, query tokens, and password JSON keys", () => {
    const redacted = redactEvent({
      seq: 0,
      t: 0,
      type: "network",
      phase: "complete",
      requestId: "r",
      method: "POST",
      url: "https://shop.example/api?token=abc&q=1",
      host: "shop.example",
      resourceType: "fetch",
      request: {
        headers: { authorization: "secret", "content-type": "application/json" },
        body: {
          mimeType: "application/json",
          sizeBytes: 20,
          encoding: "utf8",
          truncated: false,
          text: '{"password":"hunter2","q":"ok"}',
        },
      },
      response: { headers: {} },
      timing: {},
    });
    if (redacted.type !== "network") throw new Error("expected network");
    expect(redacted.request.headers.authorization).toBe("[redacted]");
    expect(decodeURIComponent(redacted.url)).toContain("token=[redacted]");
    expect(redacted.request.body?.text).toContain('"password":"[redacted]"');
    const names = (redacted as { redactions?: string[] }).redactions ?? [];
    expect(names).toEqual(expect.arrayContaining(["authorization", "query:token", "body:password"]));
  });
});

describe("cdp normalizer", () => {
  it("merges a GraphQL call, keeps timings, and flags error-in-200", async () => {
    const { events, sink } = collector();
    const transport: CdpTransport = {
      async send<T>(method: string): Promise<T> {
        if (method === "Network.getResponseBody") {
          return { body: '{"data":null,"errors":[{"message":"Cart expired"}]}', base64Encoded: false } as T;
        }
        throw new Error(method);
      },
    };
    const normalizer = createCdpNormalizer({
      clock: createClockAnchor(T0),
      transport,
      sink,
      options: { captureBodies: true, captureInputValues: "safe", redactHeaders: [], redactQueryParams: [] },
    });
    const wall = T0 / 1000;
    normalizer.handle("Network.requestWillBeSent", {
      requestId: "g1",
      timestamp: 10,
      wallTime: wall,
      type: "Fetch",
      request: {
        method: "POST",
        url: "https://demo-shop.example.com/graphql",
        headers: { "Content-Type": "application/json", Authorization: "Bearer x" },
        postData: '{"operationName":"CartTotals","query":"query CartTotals { cart { total } }"}',
      },
    });
    normalizer.handle("Network.responseReceived", {
      requestId: "g1",
      timestamp: 10.2,
      type: "Fetch",
      response: {
        status: 200,
        statusText: "OK",
        mimeType: "application/json",
        protocol: "h2",
        headers: { "content-type": "application/json" },
        timing: { sendEnd: 5, receiveHeadersEnd: 200 },
      },
    });
    normalizer.handle("Network.loadingFinished", { requestId: "g1", timestamp: 10.24, encodedDataLength: 118 });
    await normalizer.close();
    const network = events.find((event) => event.type === "network" && event.type === "network");
    expect(network && network.type === "network" ? network.graphql : undefined).toMatchObject({
      operationName: "CartTotals",
      operationType: "query",
      hasErrors: true,
      errorMessages: ["Cart expired"],
    });
    if (network?.type === "network") {
      expect(network.t).toBe(0);
      expect(network.timing.durationMs).toBe(240);
      expect(network.timing.waitMs).toBe(195);
      expect(network.response?.body?.text).toContain("Cart expired");
    }
  });

  it("truncates oversized textual bodies", async () => {
    const { events, sink } = collector();
    const transport: CdpTransport = {
      async send<T>(): Promise<T> {
        return { body: "x".repeat(LIMITS.maxBodyBytes + 50), base64Encoded: false } as T;
      },
    };
    const normalizer = createCdpNormalizer({
      clock: createClockAnchor(T0),
      transport,
      sink,
      options: { captureBodies: true, captureInputValues: "safe", redactHeaders: [], redactQueryParams: [] },
    });
    normalizer.handle("Network.requestWillBeSent", {
      requestId: "b1",
      timestamp: 1,
      wallTime: T0 / 1000,
      type: "XHR",
      request: { method: "GET", url: "https://example.com/big", headers: {} },
    });
    normalizer.handle("Network.responseReceived", {
      requestId: "b1",
      timestamp: 1.1,
      type: "XHR",
      response: { status: 200, mimeType: "text/plain", headers: {} },
    });
    normalizer.handle("Network.loadingFinished", { requestId: "b1", timestamp: 1.2 });
    await normalizer.close();
    const event = events[0];
    expect(event?.type).toBe("network");
    if (event?.type === "network") {
      expect(event.response?.body?.truncated).toBe(true);
      expect(event.response?.body?.sizeBytes).toBe(LIMITS.maxBodyBytes + 50);
      expect(new TextEncoder().encode(event.response?.body?.text ?? "").byteLength).toBeLessThanOrEqual(LIMITS.maxBodyBytes);
    }
  });

  it("emits pending for a request that is still open", async () => {
    const { events, sink } = collector();
    const normalizer = createCdpNormalizer({
      clock: createClockAnchor(T0),
      transport: { async send<T>(): Promise<T> { return {} as T; } },
      sink,
      options: { captureBodies: true, captureInputValues: "safe", redactHeaders: [], redactQueryParams: [] },
    });
    normalizer.handle("Network.requestWillBeSent", {
      requestId: "open",
      timestamp: 3,
      wallTime: T0 / 1000 + 1,
      type: "Fetch",
      request: { method: "GET", url: "https://example.com/slow", headers: {} },
    });
    await normalizer.close();
    expect(events[0]).toMatchObject({ type: "network", phase: "pending", requestId: "open" });
  });

  it("maps console warnings and browser log lines", async () => {
    const { events, sink } = collector();
    const normalizer = createCdpNormalizer({
      clock: createClockAnchor(T0),
      transport: { async send<T>(): Promise<T> { return {} as T; } },
      sink,
      options: { captureBodies: false, captureInputValues: "safe", redactHeaders: [], redactQueryParams: [] },
    });
    normalizer.handle("Runtime.consoleAPICalled", {
      type: "warning",
      timestamp: T0 + 40,
      args: [{ type: "string", value: "careful" }],
      stackTrace: { callFrames: [{ functionName: "fn", url: "https://example.com/app.js", lineNumber: 4, columnNumber: 1 }] },
    });
    normalizer.handle("Log.entryAdded", {
      entry: { source: "violation", level: "error", text: "Content Security Policy blocked a script", timestamp: T0 + 80, url: "https://example.com" },
    });
    await normalizer.close();
    expect(events[0]).toMatchObject({ type: "console", level: "warn", origin: "console-api", text: "careful" });
    expect(events[1]).toMatchObject({ type: "console", origin: "browser" });
    expect(events[2]).toMatchObject({ type: "error", source: "csp" });
  });
});

describe("event sink", () => {
  it("assigns seq, batches, retries, and uploads a large body", async () => {
    const posted: PangashEvent[][] = [];
    let attempts = 0;
    const assets: string[] = [];
    const ingest = {
      async postEvents(_id: string, batch: { events: PangashEvent[] }) {
        attempts += 1;
        if (attempts === 1) throw new Error("temporary");
        posted.push(batch.events);
        return { accepted: batch.events.length, duplicate: false };
      },
      async initAsset() {
        assets.push("body");
        return {
          assetId: "asset1",
          key: "rec/x/bodies/asset1.txt",
          upload: { method: "PUT" as const, url: "/api/v1/blob/rec/x/bodies/asset1.txt", headers: {}, expiresAt: "2026-01-01T00:00:00.000Z" },
        };
      },
      async uploadToSignedUrl() {},
      async completeAsset() {
        return { assetId: "asset1", key: "rec/x/bodies/asset1.txt" };
      },
    };
    const sink = createEventSink({
      ingest,
      clock: createClockAnchor(T0),
      recordingId: "rec1",
      flushIntervalMs: 0,
    });
    sink.emit({ type: "marker", t: 5, label: "flag", actor: "user" });
    const big = "y".repeat(LIMITS.inlineBodyBytes + 10);
    sink.emit({
      type: "network",
      t: 8,
      requestId: "n",
      phase: "complete",
      method: "GET",
      url: "https://example.com/a",
      host: "example.com",
      resourceType: "fetch",
      request: { headers: {} },
      response: { headers: {}, body: { mimeType: "text/plain", sizeBytes: big.length, encoding: "utf8", truncated: false, text: big } },
      timing: { durationMs: 3 },
    });
    await sink.flush();
    expect(attempts).toBe(2);
    expect(posted).toHaveLength(1);
    expect(posted[0]?.[0]).toMatchObject({ seq: 0, type: "marker" });
    expect(posted[0]?.[1]).toMatchObject({ seq: 1, type: "network" });
    const network = posted[0]?.[1];
    if (network?.type === "network") expect(network.response?.body?.text).toBeUndefined();
    expect(assets).toEqual(["body"]);
  });

  it("drops a batch the server rejects (4xx) instead of retrying it forever", async () => {
    const posted: PangashEvent[][] = [];
    const errors: unknown[] = [];
    let attempts = 0;
    const ingest = {
      async postEvents(_id: string, batch: { events: PangashEvent[] }) {
        attempts += 1;
        if (attempts === 1) throw new IngestHttpError("Ingest failed (400)", 400);
        posted.push(batch.events);
        return { accepted: batch.events.length, duplicate: false };
      },
      async initAsset(): Promise<never> {
        throw new Error("not used");
      },
      async uploadToSignedUrl() {},
      async completeAsset(): Promise<never> {
        throw new Error("not used");
      },
    };
    const sink = createEventSink({
      ingest,
      clock: createClockAnchor(T0),
      recordingId: "rec1",
      flushIntervalMs: 0,
      onError: (error) => errors.push(error),
    });
    sink.emit({ type: "marker", t: 1, label: "bad", actor: "user" });
    await sink.flush();
    sink.emit({ type: "marker", t: 2, label: "good", actor: "user" });
    await sink.flush();
    expect(attempts).toBe(2);
    expect(errors).toHaveLength(1);
    expect(posted).toHaveLength(1);
    expect(posted[0]?.[0]).toMatchObject({ type: "marker", label: "good" });
  });
});

describe("signed urls", () => {
  it("resolves relative blob urls and leaves absolute urls alone", () => {
    expect(resolveSignedUrl("http://localhost:3847", "/api/v1/blob/a?sig=1")).toBe("http://localhost:3847/api/v1/blob/a?sig=1");
    expect(resolveSignedUrl("http://localhost:3847", "https://s3.example/bucket/a?X-Amz-Signature=1")).toBe(
      "https://s3.example/bucket/a?X-Amz-Signature=1",
    );
  });
});
