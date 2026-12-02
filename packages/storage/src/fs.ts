import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { finished, pipeline } from "node:stream/promises";
import { resolveBlobPath } from "./keys";
import { signBlobQuery } from "./sign";
import { RangeNotSatisfiable, type BlobRead, type BlobStore, type SignedUpload } from "./types";

export interface FsBlobOptions {
  root: string;
  secret: string;
}

function metaPath(file: string): string {
  return `${file}.meta.json`;
}

async function readMeta(file: string): Promise<string> {
  try {
    const raw = await readFile(metaPath(file), "utf8");
    const parsed = JSON.parse(raw) as { contentType?: string };
    return parsed.contentType || "application/octet-stream";
  } catch {
    return "application/octet-stream";
  }
}

async function writeMeta(file: string, contentType: string): Promise<void> {
  await writeFile(metaPath(file), JSON.stringify({ contentType }), "utf8");
}

export function createFsBlobStore(options: FsBlobOptions): BlobStore {
  const root = options.root;
  const secret = options.secret;

  return {
    async put(key, body, contentType) {
      const file = resolveBlobPath(root, key);
      await mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      if (body instanceof Uint8Array) {
        await writeFile(tmp, body);
      } else {
        await pipeline(body, createWriteStream(tmp));
      }
      await rm(file, { force: true });
      await rename(tmp, file);
      await writeMeta(file, contentType);
    },

    async head(key) {
      const file = resolveBlobPath(root, key);
      try {
        const info = await stat(file);
        if (!info.isFile()) return null;
        return { size: info.size, contentType: await readMeta(file) };
      } catch {
        return null;
      }
    },

    async getStream(key, range): Promise<BlobRead | null> {
      const file = resolveBlobPath(root, key);
      let info;
      try {
        info = await stat(file);
      } catch {
        return null;
      }
      if (!info.isFile()) return null;
      const size = info.size;
      const contentType = await readMeta(file);
      if (!range) {
        return {
          stream: createReadStream(file),
          start: 0,
          end: Math.max(0, size - 1),
          size,
          contentType,
        };
      }
      if (size === 0 || range.start < 0 || range.start >= size) {
        throw new RangeNotSatisfiable(size);
      }
      const end = Math.min(range.end ?? size - 1, size - 1);
      if (end < range.start) throw new RangeNotSatisfiable(size);
      return {
        stream: createReadStream(file, { start: range.start, end }),
        start: range.start,
        end,
        size,
        contentType,
      };
    },

    async delete(key) {
      const file = resolveBlobPath(root, key);
      await rm(file, { force: true });
      await rm(metaPath(file), { force: true });
    },

    async presignPut(key, contentType, sizeBytes, ttlSec): Promise<SignedUpload> {
      resolveBlobPath(root, key);
      const signed = signBlobQuery({
        secret,
        op: "put",
        key,
        ttlSec,
        contentType,
        maxBytes: sizeBytes,
      });
      return {
        method: "PUT",
        url: signed.url,
        headers: { "Content-Type": contentType },
        expiresAt: signed.expiresAt,
      };
    },

    async presignGet(key, ttlSec) {
      resolveBlobPath(root, key);
      return signBlobQuery({ secret, op: "get", key, ttlSec }).url;
    },
  };
}

/** Stream a request body to a blob, aborting when `maxBytes` is exceeded. */
export async function writeLimitedStream(
  root: string,
  key: string,
  body: ReadableStream<Uint8Array> | null,
  contentType: string,
  maxBytes: number,
): Promise<{ size: number }> {
  if (!body) throw new Error("empty body");
  const file = resolveBlobPath(root, key);
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  let written = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      written += chunk.length;
      if (written > maxBytes) {
        callback(Object.assign(new Error("payload too large"), { code: "TOO_LARGE" }));
        return;
      }
      callback(null, chunk);
    },
  });
  try {
        await pipeline(
          Readable.fromWeb(body as unknown as import("node:stream/web").ReadableStream),
          counter,
          createWriteStream(tmp),
        );
    await finished(counter);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
  await rm(file, { force: true });
  await rename(tmp, file);
  await writeMeta(file, contentType);
  return { size: written };
}
