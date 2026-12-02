import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Readable } from "node:stream";
import { assertSafeKey } from "./keys";
import { RangeNotSatisfiable, type BlobStore } from "./types";

export interface S3BlobOptions {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

function clientFor(options: S3BlobOptions): S3Client {
  return new S3Client({
    region: options.region,
    endpoint: options.endpoint,
    forcePathStyle: options.forcePathStyle,
    credentials: {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
    },
  });
}

export function createS3BlobStore(options: S3BlobOptions): BlobStore {
  const client = clientFor(options);
  const bucket = options.bucket;

  return {
    async put(key, body, contentType) {
      assertSafeKey(key);
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body instanceof Uint8Array ? body : body,
          ContentType: contentType,
        }),
      );
    },

    async head(key) {
      assertSafeKey(key);
      try {
        const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return {
          size: Number(result.ContentLength ?? 0),
          contentType: result.ContentType ?? "application/octet-stream",
        };
      } catch {
        return null;
      }
    },

    async getStream(key, range) {
      assertSafeKey(key);
      const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })).catch(() => null);
      if (!head) return null;
      const size = Number(head.ContentLength ?? 0);
      let rangeHeader: string | undefined;
      let start = 0;
      let end = Math.max(0, size - 1);
      if (range) {
        if (size === 0 || range.start < 0 || range.start >= size) throw new RangeNotSatisfiable(size);
        end = Math.min(range.end ?? size - 1, size - 1);
        if (end < range.start) throw new RangeNotSatisfiable(size);
        start = range.start;
        rangeHeader = `bytes=${start}-${end}`;
      }
      const result = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key, Range: rangeHeader }),
      );
      const stream = result.Body;
      if (!stream || typeof (stream as Readable).pipe !== "function") {
        throw new Error("S3 body is not a Node stream");
      }
      return {
        stream: stream as Readable,
        start,
        end,
        size,
        contentType: result.ContentType ?? head.ContentType ?? "application/octet-stream",
      };
    },

    async delete(key) {
      assertSafeKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },

    async presignPut(key, contentType, _sizeBytes, ttlSec) {
      assertSafeKey(key);
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
        { expiresIn: ttlSec },
      );
      return {
        method: "PUT" as const,
        url,
        headers: { "Content-Type": contentType },
        expiresAt: new Date(Date.now() + ttlSec * 1000).toISOString(),
      };
    },

    async presignGet(key, ttlSec) {
      assertSafeKey(key);
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: ttlSec });
    },
  };
}

export function createS3BlobStoreFromEnv(env: NodeJS.ProcessEnv = process.env): BlobStore {
  const bucket = env.S3_BUCKET;
  const accessKeyId = env.S3_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required");
  }
  return createS3BlobStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION ?? "us-east-1",
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "1" || env.S3_FORCE_PATH_STYLE === "true",
  });
}
