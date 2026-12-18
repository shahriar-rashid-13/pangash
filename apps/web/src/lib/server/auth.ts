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
  // Local-first / internal share: library list + rename/delete need no passphrase.
  // Replay links already expose recording ids; keep INGEST_KEY and MCP_TOKEN for writers/agents.
  if (libraryUnlocked(req, env)) return;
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
    throw new HttpError(
      401,
      "unauthorized",
      "MCP token required. Send the header `Authorization: Bearer <MCP_TOKEN>` (MCP_TOKEN is in the .env of the machine running Pangash).",
    );
  }
}

/**
 * While a public tunnel is active (PANGASH_PUBLIC_URL set), the sandbox desk is only for the
 * person at this machine. Visitors who arrive through the tunnel can watch replays and use MCP,
 * but cannot start or stop sandbox containers.
 */
export function assertSandboxLocal(req: Request, tunnelActive: boolean): void {
  if (tunnelActive && isTunneledRequest(req)) {
    throw new HttpError(
      403,
      "local_only",
      "The sandbox can only be started from the machine running Pangash, not through the public tunnel.",
    );
  }
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|host\.docker\.internal)(:\d+)?$/i;
const LOOPBACK_IP = /^(::1|127(\.\d+){3}|::ffff:127(\.\d+){3})$/i;

/**
 * True when the request came through a tunnel or reverse proxy rather than straight from this
 * machine. Next.js itself fills x-forwarded-host/-for from the socket (host and loopback IP) when
 * they are missing, so only non-local values count. Cloudflare's edge always adds cf-* headers, and
 * tunnels keep their public Host.
 */
export function isTunneledRequest(req: Request): boolean {
  for (const name of ["cf-connecting-ip", "cf-ray", "cf-visitor"]) {
    if (req.headers.get(name)) return true;
  }
  for (const name of ["host", "x-forwarded-host"]) {
    const host = req.headers.get(name)?.split(",")[0]?.trim();
    if (host && !LOCAL_HOST.test(host)) return true;
  }
  const client = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return Boolean(client && !LOOPBACK_IP.test(client));
}

/**
 * Library is open (no passphrase / accounts). Pangash is an internal bug-sharing tool:
 * anyone with the local or tunnel URL can list and manage recordings on this machine.
 * Writers still need INGEST_KEY; MCP still needs MCP_TOKEN.
 */
export function libraryUnlocked(_req: Request, _env: AppEnv): boolean {
  return true;
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "local";
  return req.headers.get("x-real-ip") ?? "local";
}
