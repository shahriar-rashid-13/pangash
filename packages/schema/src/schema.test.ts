import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createClockAnchor } from "./clock";
import { deriveCounts } from "./counts";
import { newRecordingId } from "./ids";
import { redactEvent, redactHeaders, redactJson, redactUrl } from "./redact";
import type { PangashEvent, Recording } from "./index";
import { pangashEventSchema, recordingSchema } from "./zod-schemas";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("golden fixture", () => {
  const recording = JSON.parse(
    readFileSync(path.join(root, "fixtures", "golden-sandbox.recording.json"), "utf8"),
  ) as Recording;
  const events = JSON.parse(
    readFileSync(path.join(root, "fixtures", "golden-sandbox.events.json"), "utf8"),
  ) as PangashEvent[];

  it("validates the recording and every event", () => {
    expect(recordingSchema.parse(recording).id).toBe("goldenSandbox0000000001");
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(pangashEventSchema.parse(event).seq).toBe(event.seq);
    }
  });

  it("matches derived counts", () => {
    expect(deriveCounts(events)).toEqual(recording.counts);
  });
});

describe("clock", () => {
  it("clamps and rounds", () => {
    const clock = createClockAnchor(1_000);
    expect(clock.toT(1_000)).toBe(0);
    expect(clock.toT(999)).toBe(0);
    expect(clock.toT(1_500.6)).toBe(501);
  });
});

describe("redaction", () => {
  it("redacts headers, query params, and json keys", () => {
    expect(redactHeaders({ Authorization: "Bearer secret" }).headers.authorization).toBe("[redacted]");
    expect(redactUrl("https://shop.example/api?token=abc&x=1").url).toContain("token=%5Bredacted%5D");
    expect(redactJson({ password: "hunter2", ok: true }).value).toEqual({
      password: "[redacted]",
      ok: true,
    });
  });

  it("masks sensitive action values and console length", () => {
    const masked = redactEvent({
      seq: 1,
      t: 0,
      type: "action",
      kind: "input",
      actor: "user",
      url: "https://example.com",
      target: { selector: "#email", tag: "input", inputType: "email" },
      value: { masked: false, text: "a@b.co", length: 6, inputType: "email" },
    });
    expect(masked.type === "action" && masked.value?.masked).toBe(true);
    expect(masked.type === "action" && masked.value?.text).toBeUndefined();
  });
});

describe("ids", () => {
  it("issues a 24 char recording id", () => {
    expect(newRecordingId()).toHaveLength(24);
  });
});
