import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { getConfig } from "../config";
import type {
  ArtifactCounts,
  ConsoleArtifact,
  DomArtifactMeta,
  NetworkArtifact,
  ScreenshotArtifactMeta,
} from "../types";

function sessionDir(sessionId: string): string {
  const dir = path.join(getConfig().storagePath, sessionId);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, "screenshots"), { recursive: true });
  return dir;
}

function appendJsonl(filePath: string, entry: unknown): void {
  fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, "utf8");
}

function readJsonl<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}

export function ensureSessionArtifacts(sessionId: string): string {
  return sessionDir(sessionId);
}

export function appendConsole(sessionId: string, entry: Omit<ConsoleArtifact, "id" | "ts"> & { ts?: string; id?: string }): ConsoleArtifact {
  const full: ConsoleArtifact = {
    id: entry.id ?? nanoid(10),
    ts: entry.ts ?? new Date().toISOString(),
    level: entry.level,
    text: entry.text,
    url: entry.url,
    lineNumber: entry.lineNumber,
    source: entry.source,
  };
  appendJsonl(path.join(sessionDir(sessionId), "console.jsonl"), full);
  return full;
}

export function appendNetwork(sessionId: string, entry: Omit<NetworkArtifact, "id" | "ts"> & { ts?: string; id?: string }): NetworkArtifact {
  const full: NetworkArtifact = {
    id: entry.id ?? nanoid(10),
    ts: entry.ts ?? new Date().toISOString(),
    phase: entry.phase,
    requestId: entry.requestId,
    method: entry.method,
    url: entry.url,
    status: entry.status,
    mimeType: entry.mimeType,
    errorText: entry.errorText,
    headers: entry.headers,
  };
  appendJsonl(path.join(sessionDir(sessionId), "network.jsonl"), full);
  return full;
}

export function saveDomSnapshot(sessionId: string, root: unknown): DomArtifactMeta {
  const id = nanoid(10);
  const ts = new Date().toISOString();
  const relative = `dom-${id}.json`;
  const filePath = path.join(sessionDir(sessionId), relative);
  const payload = { id, ts, root };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), "utf8");

  const meta: DomArtifactMeta = {
    id,
    ts,
    path: relative,
    nodeCount: countDomNodes(root),
  };
  appendJsonl(path.join(sessionDir(sessionId), "dom-index.jsonl"), meta);
  return meta;
}

export function saveScreenshot(
  sessionId: string,
  pngBase64: string,
  label: string,
): ScreenshotArtifactMeta {
  const id = nanoid(10);
  const ts = new Date().toISOString();
  const relative = path.join("screenshots", `${id}.png`);
  const filePath = path.join(sessionDir(sessionId), relative);
  fs.writeFileSync(filePath, Buffer.from(pngBase64, "base64"));

  const meta: ScreenshotArtifactMeta = {
    id,
    ts,
    path: relative.replace(/\\/g, "/"),
    label,
  };
  appendJsonl(path.join(sessionDir(sessionId), "screenshots.jsonl"), meta);
  return meta;
}

export function readConsole(sessionId: string): ConsoleArtifact[] {
  return readJsonl(path.join(sessionDir(sessionId), "console.jsonl"));
}

export function readNetwork(sessionId: string): NetworkArtifact[] {
  return readJsonl(path.join(sessionDir(sessionId), "network.jsonl"));
}

export function readDomIndex(sessionId: string): DomArtifactMeta[] {
  return readJsonl(path.join(sessionDir(sessionId), "dom-index.jsonl"));
}

export function readScreenshots(sessionId: string): ScreenshotArtifactMeta[] {
  return readJsonl(path.join(sessionDir(sessionId), "screenshots.jsonl"));
}

export function getArtifactCounts(sessionId: string): ArtifactCounts {
  return {
    console: readConsole(sessionId).length,
    network: readNetwork(sessionId).length,
    dom: readDomIndex(sessionId).length,
    screenshots: readScreenshots(sessionId).length,
  };
}

export function resolveArtifactPath(sessionId: string, relativePath: string): string {
  const base = sessionDir(sessionId);
  const resolved = path.resolve(base, relativePath);
  if (!resolved.startsWith(base)) {
    throw new Error("Invalid artifact path");
  }
  return resolved;
}

function countDomNodes(node: unknown): number {
  if (!node || typeof node !== "object") return 0;
  const record = node as { children?: unknown[] };
  const children = Array.isArray(record.children) ? record.children : [];
  return 1 + children.reduce((sum, child) => sum + countDomNodes(child), 0);
}

/** Strip secrets from request/response header maps before persistence. */
export function redactHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (
      lower === "authorization" ||
      lower === "cookie" ||
      lower === "set-cookie" ||
      lower === "x-api-key" ||
      lower === "proxy-authorization"
    ) {
      out[key] = "[redacted]";
    } else {
      out[key] = value;
    }
  }
  return out;
}
