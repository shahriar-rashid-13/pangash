import { describe, expect, it } from "vitest";
import { clampDuration } from "./env";
import { idleExceeded, memoryPressure, timeCapReached } from "./limits";

describe("session limits", () => {
  it("stops a 301 second session and not a 300 second one at the default cap", () => {
    expect(timeCapReached(300_000, 300)).toBe(true);
    expect(timeCapReached(299_999, 300)).toBe(false);
    expect(timeCapReached(301_000, 300)).toBe(true);
    expect(clampDuration(301)).toBe(300);
  });

  it("trips only after memory stays at 90 percent for 5 seconds", () => {
    const first = memoryPressure({ memoryMb: 1800, memoryLimitMb: 2000, highSinceMs: null, nowMs: 1000 });
    expect(first.tripped).toBe(false);
    const held = memoryPressure({ memoryMb: 1800, memoryLimitMb: 2000, highSinceMs: first.highSinceMs, nowMs: 6000 });
    expect(held.tripped).toBe(true);
    const recovered = memoryPressure({ memoryMb: 100, memoryLimitMb: 2000, highSinceMs: 1000, nowMs: 9000 });
    expect(recovered.tripped).toBe(false);
  });

  it("idles after 120 seconds without input", () => {
    expect(idleExceeded(0, 119_999)).toBe(false);
    expect(idleExceeded(0, 120_000)).toBe(true);
  });
});
