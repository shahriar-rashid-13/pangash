import { createHash, createHmac } from "node:crypto";
import { safeEqual } from "@pangash/storage";
import type { AppEnv } from "./env";
import { HttpError } from "./errors";

export const LIBRARY_COOKIE = "pangash_library";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match?.[1] ?? null;
}

export function assertIngest(req: Request, env: AppEnv): void {
  const token = bearerToken(req);
  if (!token || !env.ingestKey || !safeEqual(token, env.ingestKey)) {
    throw new HttpError(401, "unauthorized", "Ingest key required");
  }
}

export function assertEdit(req: Request, env: AppEnv, editTokenHash: string): void {
  const token = bearerToken(req);
  if (token && env.ingestKey && safeEqual(token, env.ingestKey)) return;
  // The unlocked library is the owner of this machine's recordings.
  if (libraryCookieValid(readCookie(req.headers.get("cookie"), LIBRARY_COOKIE), env.blobSigningSecret)) return;
  const edit = req.headers.get("x-edit-token");
  if (!edit || !safeEqual(sha256Hex(edit), editTokenHash)) {
    throw new HttpError(401, "unauthorized", "Edit token required");
  }
}

export function signLibraryCookie(secret: string, now = Date.now()): string {
  const exp = String(now + 30 * 24 * 60 * 60 * 1000);
  const payload = `v1.${exp}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function libraryCookieValid(raw: string | undefined, secret: string, now = Date.now()): boolean {
  if (!raw || secret.length === 0) return false;
  const parts = raw.split(".");
  if (parts.length !== 3) return false;
  const [version, exp, sig] = parts;
  if (!version || !exp || !sig || version !== "v1") return false;
  const expected = createHmac("sha256", secret).update(`${version}.${exp}`).digest("base64url");
  if (!safeEqual(expected, sig)) return false;
  return Number(exp) > now;
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export function mcpAuthorized(req: Request, env: AppEnv): boolean {
  const token = bearerToken(req);
  return Boolean(token && env.mcpToken && safeEqual(token, env.mcpToken));
}

export function assertMcp(req: Request, env: AppEnv): void {
  if (!mcpAuthorized(req, env)) {
    throw new HttpError(401, "unauthorized", "MCP token required");
  }
}

export function libraryUnlocked(req: Request, env: AppEnv): boolean {
  const token = bearerToken(req);
  if (token && env.ingestKey && safeEqual(token, env.ingestKey)) return true;
  if (mcpAuthorized(req, env)) return true;
  return libraryCookieValid(readCookie(req.headers.get("cookie"), LIBRARY_COOKIE), env.blobSigningSecret);
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "local";
  return req.headers.get("x-real-ip") ?? "local";
}
