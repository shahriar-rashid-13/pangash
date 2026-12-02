import { Readable } from "node:stream";
import {
  assertSafeKey,
  BlobKeyError,
  RangeNotSatisfiable,
  verifyBlobQuery,
  writeLimitedStream,
  type BlobStore,
} from "@pangash/storage";
import { corsHeaders } from "./cors";

export interface BlobHttpOptions {
  secret: string;
  root: string;
  store: BlobStore;
}

function withCors(req: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  corsHeaders(req).forEach((value, key) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
}

function parseRange(header: string, size: number): { start: number; end?: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || size < 0) return null;
  const startRaw = match[1] ?? "";
  const endRaw = match[2] ?? "";
  if (startRaw === "" && endRaw !== "") {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix) };
  }
  if (startRaw === "") return null;
  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0) return null;
  if (start >= size) return null;
  if (endRaw === "") return { start };
  const end = Number(endRaw);
  if (!Number.isFinite(end) || end < start) return null;
  return { start, end };
}

export async function handleBlobRequest(req: Request, keyParts: string[], options: BlobHttpOptions): Promise<Response> {
  let key = "";
  try {
    key = keyParts.map((part) => decodeURIComponent(part)).join("/");
  } catch {
    return withCors(req, Response.json({ error: { code: "invalid_key", message: "Invalid blob key" } }, { status: 400 }));
  }

  try {
    assertSafeKey(key);
  } catch (error) {
    if (error instanceof BlobKeyError) {
      return withCors(req, Response.json({ error: { code: "invalid_key", message: "Invalid blob key" } }, { status: 400 }));
    }
    throw error;
  }

  const url = new URL(req.url);
  const op = url.searchParams.get("op") ?? "";
  const exp = url.searchParams.get("exp") ?? "";
  const sig = url.searchParams.get("sig") ?? "";
  const ct = url.searchParams.get("ct") ?? "";
  const max = url.searchParams.get("max") ?? "";
  if (!verifyBlobQuery(options.secret, { op, key, exp, sig, ct, max })) {
    return withCors(
      req,
      Response.json({ error: { code: "forbidden", message: "Blob URL is invalid or expired" } }, { status: 403 }),
    );
  }

  try {
    if (req.method === "PUT") {
      if (op !== "put") {
        return withCors(req, Response.json({ error: { code: "forbidden", message: "This URL is not a PUT URL" } }, { status: 403 }));
      }
      const headerType = (req.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
      if (ct && headerType !== ct.toLowerCase()) {
        return withCors(req, Response.json({ error: { code: "invalid_body", message: "Content-Type does not match the signed URL" } }, { status: 415 }));
      }
      const maxBytes = Number(max);
      if (!Number.isFinite(maxBytes) || maxBytes < 0) {
        return withCors(req, Response.json({ error: { code: "invalid_body", message: "Signed URL is missing max" } }, { status: 400 }));
      }
      try {
        await writeLimitedStream(options.root, key, req.body, ct || headerType || "application/octet-stream", maxBytes);
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
        if (code === "TOO_LARGE") {
          return withCors(req, Response.json({ error: { code: "payload_too_large", message: "Upload exceeds the signed size" } }, { status: 413 }));
        }
        throw error;
      }
      return withCors(req, new Response(null, { status: 204 }));
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      return withCors(req, Response.json({ error: { code: "method_not_allowed", message: "Use GET or PUT" } }, { status: 405 }));
    }
    if (op !== "get") {
      return withCors(req, Response.json({ error: { code: "forbidden", message: "This URL is not a GET URL" } }, { status: 403 }));
    }

    const head = await options.store.head(key);
    if (!head) {
      return withCors(req, Response.json({ error: { code: "not_found", message: "Blob not found" } }, { status: 404 }));
    }
    const rangeHeader = req.headers.get("range");
    const range = rangeHeader ? parseRange(rangeHeader, head.size) : undefined;
    if (rangeHeader && !range) {
      return withCors(
        req,
        new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${head.size}`, "Accept-Ranges": "bytes" },
        }),
      );
    }
    const opened = await options.store.getStream(key, range ?? undefined);
    if (!opened) {
      return withCors(req, Response.json({ error: { code: "not_found", message: "Blob not found" } }, { status: 404 }));
    }
    const partial = Boolean(range);
    const length = partial ? opened.end - opened.start + 1 : opened.size;
    const headers = new Headers({
      "Content-Type": opened.contentType,
      "Content-Length": String(length),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private",
    });
    if (partial) headers.set("Content-Range", `bytes ${opened.start}-${opened.end}/${opened.size}`);
    const body = req.method === "HEAD" ? null : (Readable.toWeb(opened.stream) as ReadableStream);
    return withCors(req, new Response(body, { status: partial ? 206 : 200, headers }));
  } catch (error) {
    if (error instanceof BlobKeyError) {
      return withCors(req, Response.json({ error: { code: "invalid_key", message: "Invalid blob key" } }, { status: 400 }));
    }
    if (error instanceof RangeNotSatisfiable) {
      return withCors(
        req,
        new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${error.size}`, "Accept-Ranges": "bytes" },
        }),
      );
    }
    throw error;
  }
}
