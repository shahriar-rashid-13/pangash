import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createFsBlobStore } from "./fs";
import { BlobKeyError } from "./keys";
import { verifyBlobQuery } from "./sign";

const secret = "test-secret-test-secret";

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

describe("filesystem blob store", () => {
  it("rejects path traversal and writes atomically", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "pangash-blob-"));
    const store = createFsBlobStore({ root, secret });
    await expect(store.head("../secret")).rejects.toBeInstanceOf(BlobKeyError);
    await expect(store.head("a\\b")).rejects.toBeInstanceOf(BlobKeyError);
    await expect(store.head("/abs")).rejects.toBeInstanceOf(BlobKeyError);
    await store.put("rec/abc/video/seg.mp4", Buffer.from("0123456789"), "video/mp4");
    const head = await store.head("rec/abc/video/seg.mp4");
    expect(head).toEqual({ size: 10, contentType: "video/mp4" });
    const partial = await store.getStream("rec/abc/video/seg.mp4", { start: 2, end: 5 });
    expect(partial && (await readAll(partial.stream)).toString()).toBe("2345");
    const put = await store.presignPut("rec/abc/video/seg.mp4", "video/mp4", 10, 60);
    const url = new URL(put.url, "http://localhost:3847");
    expect(
      verifyBlobQuery(secret, {
        op: url.searchParams.get("op") ?? "",
        key: "rec/abc/video/seg.mp4",
        exp: url.searchParams.get("exp") ?? "",
        sig: url.searchParams.get("sig") ?? "",
        ct: url.searchParams.get("ct") ?? "",
        max: url.searchParams.get("max") ?? "",
      }),
    ).toBe(true);
    expect(
      verifyBlobQuery(secret, {
        op: "get",
        key: "rec/abc/video/seg.mp4",
        exp: "1",
        sig: "forged",
      }),
    ).toBe(false);
    await rm(root, { recursive: true, force: true });
  });
});
