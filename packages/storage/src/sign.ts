import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export function safeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

/** sig = HMAC-SHA256(secret, op|key|exp|ct|max) as base64url. */
export function blobSignature(
  secret: string,
  op: string,
  key: string,
  exp: string,
  ct: string,
  max: string,
): string {
  return createHmac("sha256", secret).update(`${op}|${key}|${exp}|${ct}|${max}`).digest("base64url");
}

export function signBlobQuery(options: {
  secret: string;
  op: "get" | "put";
  key: string;
  ttlSec: number;
  contentType?: string;
  maxBytes?: number;
  nowSec?: number;
}): { exp: string; sig: string; ct: string; max: string; url: string; expiresAt: string } {
  const now = options.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = String(now + options.ttlSec);
  const ct = options.contentType ?? "";
  const max = options.maxBytes !== undefined ? String(options.maxBytes) : "";
  const sig = blobSignature(options.secret, options.op, options.key, exp, ct, max);
  const params = new URLSearchParams({ op: options.op, exp, sig });
  if (ct) params.set("ct", ct);
  if (max) params.set("max", max);
  const expiresAt = new Date((now + options.ttlSec) * 1000).toISOString();
  return {
    exp,
    sig,
    ct,
    max,
    url: `/api/v1/blob/${options.key}?${params.toString()}`,
    expiresAt,
  };
}

export function verifyBlobQuery(
  secret: string,
  query: { op: string; key: string; exp: string; sig: string; ct?: string; max?: string },
  nowSec = Math.floor(Date.now() / 1000),
): boolean {
  const exp = Number(query.exp);
  if (!Number.isFinite(exp) || exp < nowSec) return false;
  if (query.op !== "get" && query.op !== "put") return false;
  const expected = blobSignature(
    secret,
    query.op,
    query.key,
    query.exp,
    query.ct ?? "",
    query.max ?? "",
  );
  return safeEqual(expected, query.sig);
}
