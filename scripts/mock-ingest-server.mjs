import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { loadEnv } from "./load-env.mjs";

loadEnv();
const port = Number(process.env.MOCK_INGEST_PORT || 3848);
const ingestKey = process.env.INGEST_KEY || "dev-ingest-key";
const secret = process.env.BLOB_SIGNING_SECRET || "dev-blob-signing-secret";
const publicWeb = `http://127.0.0.1:${port}`;

const recordings = new Map();
const batches = new Set();
const blobs = new Map();

function json(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type, x-edit-token",
  });
  res.end(raw);
}

function authorized(req) {
  const header = req.headers.authorization || "";
  return header === `Bearer ${ingestKey}`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sign(op, key, exp, ct, max) {
  return createHmac("sha256", secret).update(`${op}|${key}|${exp}|${ct}|${max}`).digest("base64url");
}

function safeEqual(a, b) {
  const left = createHmac("sha256", "eq").update(a).digest();
  const right = createHmac("sha256", "eq").update(b).digest();
  return timingSafeEqual(left, right);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", publicWeb);
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
    });
    res.end();
    return;
  }
  if (url.pathname === "/api/v1/health") {
    json(res, 200, { ok: true, mock: true });
    return;
  }
  const blobMatch = url.pathname.match(/^\/api\/v1\/blob\/(.+)$/);
  if (blobMatch && (req.method === "PUT" || req.method === "GET")) {
    const key = decodeURIComponent(blobMatch[1]);
    const op = url.searchParams.get("op") || "";
    const exp = url.searchParams.get("exp") || "";
    const sig = url.searchParams.get("sig") || "";
    const ct = url.searchParams.get("ct") || "";
    const max = url.searchParams.get("max") || "";
    const expected = sign(op, key, exp, ct, max);
    if (!safeEqual(expected, sig) || Number(exp) < Math.floor(Date.now() / 1000)) {
      json(res, 403, { error: { code: "forbidden", message: "bad signature" } });
      return;
    }
    if (req.method === "PUT") {
      const bytes = await readBody(req);
      if (max && bytes.length > Number(max)) {
        json(res, 413, { error: { code: "payload_too_large", message: "too large" } });
        return;
      }
      blobs.set(key, { bytes, contentType: ct || "application/octet-stream" });
      res.writeHead(204);
      res.end();
      return;
    }
    const stored = blobs.get(key);
    if (!stored) {
      json(res, 404, { error: { code: "not_found", message: "missing" } });
      return;
    }
    res.writeHead(200, { "content-type": stored.contentType, "content-length": String(stored.bytes.length) });
    res.end(stored.bytes);
    return;
  }

  if (!authorized(req) && req.method !== "GET") {
    json(res, 401, { error: { code: "unauthorized", message: "Ingest key required" } });
    return;
  }
  if (req.method === "POST" && url.pathname === "/api/v1/recordings") {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const id = randomBytes(16).toString("hex").slice(0, 24);
    const editToken = randomBytes(16).toString("hex");
    recordings.set(id, {
      schemaVersion: "1.0.0",
      id,
      kind: body.kind,
      source: body.source,
      status: "recording",
      title: body.title || "Untitled recording",
      createdAt: new Date().toISOString(),
      startedAtEpochMs: body.startedAtEpochMs,
      durationMs: 0,
      page: body.page,
      device: body.device,
      sandbox: body.sandbox,
      extension: body.extension,
      screenshots: [],
      counts: { console: 0, consoleErrors: 0, errors: 0, network: 0, networkFailed: 0, actions: 0, navigations: 0 },
      metadata: body.metadata || {},
      commentCount: 0,
      events: [],
      editToken,
    });
    json(res, 201, { id, shareUrl: `${publicWeb}/r/${id}`, editToken });
    return;
  }
  const eventsMatch = url.pathname.match(/^\/api\/v1\/recordings\/([^/]+)\/events$/);
  if (eventsMatch && req.method === "POST") {
    const id = eventsMatch[1];
    const recording = recordings.get(id);
    if (!recording) {
      json(res, 404, { error: { code: "not_found", message: "Recording not found" } });
      return;
    }
    const batch = JSON.parse((await readBody(req)).toString() || "{}");
    const token = `${id}:${batch.batchSeq}`;
    if (batches.has(token)) {
      json(res, 200, { accepted: 0, duplicate: true });
      return;
    }
    batches.add(token);
    recording.events.push(...(batch.events || []));
    json(res, 200, { accepted: (batch.events || []).length, duplicate: false });
    return;
  }
  const assetMatch = url.pathname.match(/^\/api\/v1\/recordings\/([^/]+)\/assets$/);
  if (assetMatch && req.method === "POST") {
    const id = assetMatch[1];
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const assetId = randomBytes(8).toString("hex");
    const key = `rec/${id}/video/${assetId}.mp4`;
    const exp = String(Math.floor(Date.now() / 1000) + 900);
    const ct = body.contentType || "application/octet-stream";
    const max = String(body.sizeBytes ?? 0);
    const sig = sign("put", key, exp, ct, max);
    const uploadUrl = `/api/v1/blob/${key}?op=put&exp=${exp}&sig=${sig}&ct=${encodeURIComponent(ct)}&max=${max}`;
    const recording = recordings.get(id);
    if (!recording) {
      json(res, 404, { error: { code: "not_found", message: "Recording not found" } });
      return;
    }
    recording.assets = recording.assets || new Map();
    recording.assets.set(assetId, { key, kind: body.kind });
    json(res, 201, {
      assetId,
      key,
      upload: {
        method: "PUT",
        url: uploadUrl,
        headers: { "Content-Type": ct },
        expiresAt: new Date(Number(exp) * 1000).toISOString(),
      },
    });
    return;
  }
  const completeMatch = url.pathname.match(/^\/api\/v1\/recordings\/([^/]+)\/assets\/([^/]+)\/complete$/);
  if (completeMatch && req.method === "POST") {
    const recording = recordings.get(completeMatch[1]);
    const asset = recording?.assets?.get(completeMatch[2]);
    if (!recording || !asset) {
      json(res, 404, { error: { code: "not_found", message: "Asset not found" } });
      return;
    }
    recording.video = {
      segments: [
        {
          id: completeMatch[2],
          index: 0,
          mimeType: "video/mp4",
          asset: { key: asset.key },
          startOffsetMs: 0,
          durationMs: 1,
          width: 1,
          height: 1,
          fps: 1,
          hasAudio: false,
          sizeBytes: blobs.get(asset.key)?.bytes.length ?? 0,
        },
      ],
    };
    json(res, 200, { assetId: completeMatch[2], key: asset.key });
    return;
  }
  const finalMatch = url.pathname.match(/^\/api\/v1\/recordings\/([^/]+)\/finalize$/);
  if (finalMatch && req.method === "POST") {
    const recording = recordings.get(finalMatch[1]);
    if (!recording) {
      json(res, 404, { error: { code: "not_found", message: "Recording not found" } });
      return;
    }
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    recording.status = "ready";
    recording.durationMs = body.durationMs ?? 0;
    recording.endedAtEpochMs = body.endedAtEpochMs;
    const { editToken: _edit, events: _events, assets: _assets, ...publicRecording } = recording;
    json(res, 200, publicRecording);
    return;
  }
  const getMatch = url.pathname.match(/^\/api\/v1\/recordings\/([^/]+)$/);
  if (getMatch && req.method === "GET") {
    const recording = recordings.get(getMatch[1]);
    if (!recording) {
      json(res, 404, { error: { code: "not_found", message: "Recording not found" } });
      return;
    }
    const { editToken: _edit, events: _events, assets: _assets, ...publicRecording } = recording;
    json(res, 200, publicRecording);
    return;
  }
  json(res, 404, { error: { code: "not_found", message: "No mock route" } });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`mock ingest on http://127.0.0.1:${port}`);
  console.log("Set INGEST_KEY and BLOB_SIGNING_SECRET to match this process.");
});
