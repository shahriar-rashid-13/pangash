import { LIMITS, type SandboxInfo } from "@pangash/schema";
import { parseAllowlist, type AllowRule, type EgressMode } from "./egress/policy";

export interface WorkerEnv {
  port: number;
  workerSecret: string;
  ingestKey: string;
  webUrlInternal: string;
  publicWebUrl: string;
  wsPublicUrl: string;
  egress: EgressMode;
  allowlist: AllowRule[];
  chromiumPath: string;
  ffmpegPath: string;
}

export function readWorkerEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
  const egress = source.SANDBOX_EGRESS === "allowlist" ? "allowlist" : "public-only";
  return {
    port: Number(source.PORT ?? 8080),
    workerSecret: source.WORKER_SECRET ?? "",
    ingestKey: source.INGEST_KEY ?? "",
    webUrlInternal: (source.WEB_URL_INTERNAL ?? "http://host.docker.internal:3847").replace(/\/$/, ""),
    publicWebUrl: (source.PUBLIC_WEB_URL ?? "http://localhost:3847").replace(/\/$/, ""),
    wsPublicUrl: (source.NEXT_PUBLIC_WORKER_WS_URL ?? "ws://localhost:8787").replace(/\/$/, ""),
    egress,
    allowlist: parseAllowlist(source.SANDBOX_ALLOWLIST ?? "host.docker.internal:4010"),
    chromiumPath: source.CHROMIUM_PATH ?? defaultChromium(),
    ffmpegPath: source.FFMPEG_PATH ?? "ffmpeg",
  };
}

export function sandboxInfo(targetUrl: string, env: WorkerEnv, maxDurationSec: number): SandboxInfo {
  return {
    targetUrl,
    image: "pangash-worker",
    limits: { memoryMb: 2048, cpus: 2, maxDurationSec },
    egressPolicy: env.egress,
    agentControlled: false,
  };
}

export function clampDuration(value: number | undefined): number {
  if (!value || !Number.isFinite(value) || value <= 0) return LIMITS.maxSandboxDurationSec;
  return Math.min(LIMITS.maxSandboxDurationSec, Math.floor(value));
}

function defaultChromium(): string {
  if (process.platform === "win32") return "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  return "/usr/bin/chromium";
}
