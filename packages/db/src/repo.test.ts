import { emptyCounts } from "@pangash/schema";
import { describe, expect, it } from "vitest";
import { countEvents, findRecording, insertEvents, insertRecording } from "./repo";
import { createTestDb } from "./testing";

const device = {
  userAgent: "ua",
  browser: { name: "Chrome", version: "1" },
  os: { name: "Windows" },
  viewport: { width: 800, height: 600, dpr: 1 },
  language: "en-US",
  timezone: "UTC",
};

describe("repo", () => {
  it("stores a recording and an event", async () => {
    const db = await createTestDb();
    await insertRecording(db, {
      id: "rec-test-00000000000001",
      kind: "video",
      source: "sandbox",
      status: "recording",
      title: "Test",
      createdAt: "2026-12-02T00:00:00.000Z",
      startedAtEpochMs: 1,
      durationMs: 0,
      page: { url: "https://example.com" },
      device,
      metadata: {},
      counts: emptyCounts(),
      screenshots: [],
      editTokenHash: "abc",
      schemaVersion: "1.0.0",
    });
    await insertEvents(db, "rec-test-00000000000001", [
      {
        seq: 0,
        t: 0,
        type: "console",
        level: "log",
        text: "hi",
        origin: "console-api",
      },
    ]);
    const row = await findRecording(db, "rec-test-00000000000001");
    expect(row?.title).toBe("Test");
    expect(await countEvents(db, "rec-test-00000000000001")).toBe(1);
  });
});
