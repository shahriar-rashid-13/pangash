import type { Readable } from "node:stream";

export interface SignedUpload {
  method: "PUT";
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface BlobRead {
  stream: Readable;
  start: number;
  end: number;
  size: number;
  contentType: string;
}

export interface BlobStore {
  put(key: string, body: Uint8Array | Readable, contentType: string): Promise<void>;
  getStream(key: string, range?: { start: number; end?: number }): Promise<BlobRead | null>;
  head(key: string): Promise<{ size: number; contentType: string } | null>;
  delete(key: string): Promise<void>;
  presignPut(key: string, contentType: string, sizeBytes: number, ttlSec: number): Promise<SignedUpload>;
  presignGet(key: string, ttlSec: number): Promise<string>;
}

export class RangeNotSatisfiable extends Error {
  constructor(readonly size: number) {
    super("range not satisfiable");
    this.name = "RangeNotSatisfiable";
  }
}
