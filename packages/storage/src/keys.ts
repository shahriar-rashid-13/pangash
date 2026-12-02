import { existsSync } from "node:fs";
import path from "node:path";

export class BlobKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlobKeyError";
  }
}

const KEY_PATTERN = /^[A-Za-z0-9._/-]+$/;

export function assertSafeKey(key: string): void {
  if (!key || key.startsWith("/") || key.includes("\\") || key.includes("..")) {
    throw new BlobKeyError("invalid blob key");
  }
  if (!KEY_PATTERN.test(key)) throw new BlobKeyError("invalid blob key");
  const parts = key.split("/");
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) {
    throw new BlobKeyError("invalid blob key");
  }
}

export function resolveBlobPath(root: string, key: string): string {
  assertSafeKey(key);
  const full = path.resolve(root, ...key.split("/"));
  const rootResolved = path.resolve(root);
  const prefix = rootResolved.endsWith(path.sep) ? rootResolved : rootResolved + path.sep;
  if (full !== rootResolved && !full.startsWith(prefix)) {
    throw new BlobKeyError("blob path escapes root");
  }
  return full;
}

export function findRepoRoot(start: string): string {
  let dir = path.resolve(start);
  for (let i = 0; i < 8; i += 1) {
    if (existsSync(path.join(dir, "package.json")) && existsSync(path.join(dir, "docker-compose.yml"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(start);
}

export function resolveBlobDir(raw: string | undefined, cwd: string): string {
  const dir = raw && raw.length > 0 ? raw : path.join("data", "blobs");
  if (path.isAbsolute(dir)) return dir;
  return path.resolve(findRepoRoot(cwd), dir);
}
