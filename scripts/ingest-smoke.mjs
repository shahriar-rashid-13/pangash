import { loadEnv } from "./load-env.mjs";

loadEnv();
const base = (process.env.WEB_URL || "http://localhost:3847").replace(/\/$/, "");
const key = process.env.INGEST_KEY;
if (!key) {
  console.error("INGEST_KEY is missing. Run npm run setup.");
  process.exit(1);
}

const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };

async function call(method, pathname, body, extra) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: body ? headers : extra?.headers ?? headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${method} ${pathname} -> ${response.status} ${text}`);
  }
  return parsed;
}

const started = Date.now();
const created = await call("POST", "/api/v1/recordings", {
  schemaVersion: "1.0.0",
  kind: "video",
  source: "sandbox",
  title: "ingest smoke",
  startedAtEpochMs: started,
  page: { url: "https://example.com/smoke", title: "Smoke" },
  device: {
    userAgent: "pangash-smoke",
    browser: { name: "Chrome", version: "1" },
    os: { name: "Windows" },
    viewport: { width: 1280, height: 720, dpr: 1 },
    language: "en-US",
    timezone: "Asia/Dhaka",
  },
});
console.log(`created ${created.id}`);

const batch = {
  schemaVersion: "1.0.0",
  recordingId: created.id,
  batchSeq: 0,
  events: [
    {
      seq: 0,
      t: 0,
      type: "console",
      level: "error",
      text: "smoke failure",
      origin: "console-api",
    },
  ],
};
const first = await call("POST", `/api/v1/recordings/${created.id}/events`, batch);
const second = await call("POST", `/api/v1/recordings/${created.id}/events`, batch);
if (first.accepted !== 1 || second.duplicate !== true) {
  throw new Error(`event batch idempotency failed ${JSON.stringify({ first, second })}`);
}

const bytes = Buffer.from("pangash-smoke-video");
const asset = await call("POST", `/api/v1/recordings/${created.id}/assets`, {
  kind: "video-segment",
  contentType: "video/mp4",
  sizeBytes: bytes.length,
});
const uploadUrl = new URL(asset.upload.url, base);
const put = await fetch(uploadUrl, {
  method: "PUT",
  headers: { "content-type": "video/mp4" },
  body: bytes,
});
if (put.status !== 204 && put.status !== 200) {
  throw new Error(`blob PUT -> ${put.status} ${await put.text()}`);
}
await call("POST", `/api/v1/recordings/${created.id}/assets/${asset.assetId}/complete`, {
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
const ready = await call("POST", `/api/v1/recordings/${created.id}/finalize`, {
  endedAtEpochMs: started + 1000,
  durationMs: 1000,
});
if (ready.status !== "ready" || !ready.video?.segments?.[0]?.asset?.url) {
  throw new Error("finalize did not return a signed video URL");
}
const media = new URL(ready.video.segments[0].asset.url, base);
const range = await fetch(media, { headers: { range: "bytes=0-3" } });
if (range.status !== 206) {
  throw new Error(`Range GET -> ${range.status}`);
}
const piece = Buffer.from(await range.arrayBuffer());
if (piece.toString() !== bytes.subarray(0, 4).toString()) {
  throw new Error("Range body mismatch");
}
console.log(`smoke ok ${created.shareUrl}`);
