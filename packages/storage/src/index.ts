import { resolveBlobDir } from "./keys";
import { createFsBlobStore } from "./fs";
import type { BlobStore } from "./types";

export { BlobKeyError, assertSafeKey, findRepoRoot, resolveBlobDir, resolveBlobPath } from "./keys";
export { blobSignature, safeEqual, signBlobQuery, verifyBlobQuery } from "./sign";
export { createFsBlobStore, writeLimitedStream } from "./fs";
export { RangeNotSatisfiable, type BlobRead, type BlobStore, type SignedUpload } from "./types";

export async function createBlobStoreFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<BlobStore> {
  const driver = env.BLOB_DRIVER ?? "fs";
  if (driver === "s3") {
    const { createS3BlobStoreFromEnv } = await import("./s3");
    return createS3BlobStoreFromEnv(env);
  }
  if (driver !== "fs") throw new Error(`Unknown BLOB_DRIVER ${driver}`);
  const secret = env.BLOB_SIGNING_SECRET ?? "";
  if (secret.length < 16) throw new Error("BLOB_SIGNING_SECRET must be at least 16 characters");
  return createFsBlobStore({
    root: resolveBlobDir(env.BLOB_DIR, process.cwd()),
    secret,
  });
}
