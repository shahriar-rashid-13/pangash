import { describe, expect, it } from "vitest";
import { formatClock, mediaTimeMs, seekSeconds } from "./clock";

describe("clock", () => {
  it("maps media time and seek time", () => {
    expect(mediaTimeMs(200, 1.5)).toBe(1700);
    expect(seekSeconds(1700, 200)).toBe(1.5);
    expect(seekSeconds(100, 200)).toBe(0);
  });

  it("formats the shared clock", () => {
    expect(formatClock(27900)).toBe("00:27.9");
  });
});
