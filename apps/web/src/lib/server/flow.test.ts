import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTestDb } from "@pangash/db/testing";
import { LIMITS } from "@pangash/schema";
import { createFsBlobStore } from "@pangash/storage";
import { afterAll, describe, expect, it } from "vitest";
import { assertIngest } from "./auth";
import { handleBlobRequest } from "./blob-http";
import type { AppEnv } from "./env";
import { HttpError } from "./errors";
import { fixtureEvents, fixtureRecording } from "./fixture";
import { createRecordingService, takeWithinCap } from "./service";

const secret = "test-secret-test-secret";
const env: AppEnv = {
  ingestKey: "ingest-key-ingest-key",
  mcpToken: "mcp-token-mcp-token",
  publicWebUrl: "http://localhost:3847",
  teamPassphrase: "pangash",
  blobSigningSecret: secret,
  deployMode: false,
};

const device = {
  userAgent: "ua",
  browser: { name: "Chrome", version: "1" },
  os: { name: "Windows" },
  viewport: { width: 1280, height: 720, dpr: 1 },
  language: "en-US",
  timezone: "Asia/Dhaka",
};

describe("fixture mode data", () => {
  it("serves the golden recording and a type filter", () => {
    const recording = fixtureRecording("goldenSandbox0000000001");
    expect(recording?.video?.segments[0]?.asset.url).toBe("/fixtures/golden.mp4");
    const page = fixtureEvents("goldenSandbox0000000001", { limit: 50, types: ["error"] });
    expect(page.total).toBeGreaterThan(0);
    expect(page.events.every((event) => event.type === "error")).toBe(true);
  });
});

describe("ingest flow", () => {
  const roots: string[] = [];
  afterAll(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  it("creates, dedupes, uploads, finalizes, and serves a byte range", async () => {
    const db = await createTestDb();
    const root = await mkdtemp(path.join(tmpdir(), "pangash-flow-"));
    roots.push(root);
    const blobs = createFsBlobStore({ root, secret });
    const service = createRecordingService({ db, blobs, env, now: () => Date.parse("2026-12-02T00:00:00.000Z") });
    const created = await service.createRecording(
      {
        schemaVersion: "1.0.0",
        kind: "video",
        source: "sandbox",
        startedAtEpochMs: 10,
        page: { url: "https://example.com/orders?token=secret" },
        device,
      },
      "BD",
    );
    const batch = {
      schemaVersion: "1.0.0",
      recordingId: created.id,
      batchSeq: 0,
      events: [
        {
          seq: 0,
          t: 1,
          type: "network",
          requestId: "r1",
          phase: "complete",
          method: "POST",
          url: "https://example.com/orders?token=secret",
          host: "example.com",
          resourceType: "fetch",
          status: 500,
          request: {
            headers: { authorization: "Bearer nope" },
            body: {
              mimeType: "application/json",
              sizeBytes: 20,
              encoding: "utf8",
              truncated: false,
              text: '{"password":"hunter2"}',
            },
          },
          timing: { durationMs: 10 },
        },
      ],
    };
    expect((await service.appendEvents(created.id, batch)).accepted).toBe(1);
    expect((await service.appendEvents(created.id, batch)).duplicate).toBe(true);
    const events = await service.getEvents(created.id, { limit: 10 });
    const network = events.events[0];
    expect(network?.type).toBe("network");
    if (network?.type === "network") {
      expect(network.request.headers.authorization).toBe("[redacted]");
      expect(network.url).toContain("token=");
      expect(network.request.body?.text).toContain("[redacted]");
    }

    const bytes = Buffer.from("0123456789abcdef");
    const asset = await service.initAsset(created.id, {
      kind: "video-segment",
      contentType: "video/mp4",
      sizeBytes: bytes.length,
    });
    const upload = new URL(asset.upload.url, "http://localhost:3847");
    const put = await handleBlobRequest(
      new Request(upload, { method: "PUT", headers: { "content-type": "video/mp4" }, body: bytes }),
      asset.key.split("/"),
      { secret, root, store: blobs },
    );
    expect(put.status).toBe(204);
    await service.completeAsset(created.id, asset.assetId, {
      kind: "video-segment",
      segment: {
        index: 0,
        mimeType: "video/mp4",
        startOffsetMs: 0,
        durationMs: 1000,
        width: 320,
        height: 180,
        fps: 15,
        hasAudio: false,
        sizeBytes: bytes.length,
      },
    });
    const ready = await service.finalize(created.id, { endedAtEpochMs: 2000, durationMs: 1000 });
    expect(ready.status).toBe("ready");
    expect(ready.device.geo?.country).toBe("BD");
    const media = new URL(ready.video?.segments[0]?.asset.url || "", "http://localhost:3847");
    const range = await handleBlobRequest(
      new Request(media, { headers: { range: "bytes=0-3" } }),
      asset.key.split("/"),
      { secret, root, store: blobs },
    );
    expect(range.status).toBe(206);
    expect(range.headers.get("content-range")).toBe(`bytes 0-3/${bytes.length}`);
    expect(Buffer.from(await range.arrayBuffer()).toString()).toBe("0123");

    const forged = new URL(media);
    forged.searchParams.set("sig", "forged");
    const denied = await handleBlobRequest(new Request(forged), asset.key.split("/"), { secret, root, store: blobs });
    expect(denied.status).toBe(403);
    const escaped = await handleBlobRequest(new Request("http://localhost/api/v1/blob/x"), ["..", "secret"], {
      secret,
      root,
      store: blobs,
    });
    expect(escaped.status).toBe(400);
  });

  it("rejects a bad ingest key and enforces the event cap helper", () => {
    expect(() => assertIngest(new Request("http://localhost"), env)).toThrow(HttpError);
    expect(takeWithinCap(LIMITS.maxEventsPerRecording, [1, 2], LIMITS.maxEventsPerRecording).kept).toEqual([]);
    expect(takeWithinCap(0, [1, 2, 3], 2)).toEqual({ kept: [1, 2], truncated: true });
  });
});
