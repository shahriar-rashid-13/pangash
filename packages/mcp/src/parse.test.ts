import { describe, expect, it } from "vitest";
import { parseRecordingRef } from "./parse.js";
import { buildTimelineDigest } from "./digest.js";
import type { PangashEvent, Recording } from "./client.js";

describe("parseRecordingRef", () => {
  it("parses bare ids and /r/ links", () => {
    expect(parseRecordingRef("goldenSandbox0000000001")).toBe("goldenSandbox0000000001");
    expect(parseRecordingRef("http://localhost:3847/r/goldenSandbox0000000001")).toBe("goldenSandbox0000000001");
    expect(parseRecordingRef("http://localhost:3847/r/abc123XYZ_-?edit=1")).toBe("abc123XYZ_-");
  });
});

describe("buildTimelineDigest", () => {
  it("prefers errors and failed network", () => {
    const recording = { id: "x", counts: { errors: 1 } } as Recording;
    const events: PangashEvent[] = [
      { seq: 1, t: 10, type: "console", level: "log", text: "hi" },
      { seq: 2, t: 20, type: "network", method: "POST", status: 500, url: "https://demo-shop.example.com/api/orders" },
      { seq: 3, t: 30, type: "error", message: "TypeError at checkout.js:88" },
      { seq: 4, t: 40, type: "action", action: "click", text: "Place order" },
    ];
    const lines = buildTimelineDigest(recording, events);
    expect(lines.some((l) => l.includes("500"))).toBe(true);
    expect(lines.some((l) => l.includes("TypeError"))).toBe(true);
    expect(lines.some((l) => l.includes("Place order"))).toBe(true);
  });
});
