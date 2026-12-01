import fs from "node:fs";
import path from "node:path";

/** Resolve repo root from apps/web (…/pangash/apps/web → …/pangash). */
export function repoRoot(): string {
  const cwd = process.cwd();
  if (cwd.endsWith("apps\\web") || cwd.endsWith("apps/web")) {
    return path.resolve(cwd, "../..");
  }
  // next may also run with cwd already at repo root in some scripts
  if (fs.existsSync(path.join(cwd, "apps", "web"))) return cwd;
  return path.resolve(cwd, "../..");
}

/** Load root `.env` into process.env when Next only sees apps/web. */
function loadRootEnv(): void {
  const envPath = path.join(repoRoot(), ".env");
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadRootEnv();

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function envFloat(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function getConfig() {
  const root = repoRoot();
  const storageRel = process.env.PANGASH_STORAGE_PATH ?? "./data/sessions";
  const storagePath = path.isAbsolute(storageRel)
    ? storageRel
    : path.resolve(root, storageRel);

  return {
    appName: process.env.NEXT_PUBLIC_APP_NAME ?? "Pangash",
    webPort: envInt("WEB_PORT", 3847),
    chromiumImage: process.env.PANGASH_CHROMIUM_IMAGE ?? "pangash-chromium:local",
    cdpPortStart: envInt("PANGASH_CDP_PORT_START", 9230),
    cdpPortEnd: envInt("PANGASH_CDP_PORT_END", 9299),
    storagePath,
    dbPath: path.join(storagePath, "pangash.sqlite"),
    shareSecret: process.env.PANGASH_SHARE_SECRET ?? "change-me-to-a-long-random-secret",
    maxCpu: envFloat("PANGASH_SESSION_MAX_CPU", 1.0),
    maxMemory: process.env.PANGASH_SESSION_MAX_MEMORY ?? "1024m",
    maxDurationSec: envInt("PANGASH_SESSION_MAX_DURATION_SEC", 1800),
    dockerSocket: process.env.DOCKER_HOST,
  };
}

export type PangashConfig = ReturnType<typeof getConfig>;
