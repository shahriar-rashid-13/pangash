import { describe, expect, it } from "vitest";
import { createClient } from "./client.js";
import { buildTimelineDigest } from "./digest.js";
import { parseRecordingRef } from "./parse.js";

const BASE = process.env.PANGASH_URL ?? "http://localhost:3847";
const GOLDEN = "goldenSandbox0000000001";

async function fixtureUp(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/api/v1/health`);
    if (!res.ok) return false;
    const body = (await res.json()) as { fixtureMode?: boolean; ok?: boolean };
    return Boolean(body.ok);
  } catch {
    return false;
  }
}

describe("live fixture MCP client", () => {
  it("loads golden recording and finds the checkout failure story", async () => {
    if (!(await fixtureUp())) {
      console.warn("skip: web not reachable at", BASE);
      return;
    }
    const client = createClient({ baseUrl: BASE });
    const id = parseRecordingRef(`http://localhost:3847/r/${GOLDEN}`);
    const rec = await client.getRecording(id);
    expect(rec.title?.toLowerCase()).toContain("place order");
    const { events } = await client.getEvents(id, { limit: 2000 });
    const digest = buildTimelineDigest(rec, events).join("\n");
    expect(digest.toLowerCase()).toMatch(/orders|coupon|typeerror|500|error/);
    const nets = events.filter((e) => e.type === "network" && e.status === 500);
    expect(nets.length).toBeGreaterThan(0);
  });
});
