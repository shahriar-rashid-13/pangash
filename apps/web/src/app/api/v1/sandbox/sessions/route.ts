import { assertSandboxLocal, clientIp } from "@/lib/server/auth";
import { publicUrl } from "@/lib/server/env";
import { json, handle } from "@/lib/server/http";
import { preflight } from "@/lib/server/cors";
import { HttpError } from "@/lib/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const hits = new Map<string, number[]>();

function workerUrl(): string {
  return (process.env.WORKER_URL ?? "http://localhost:8787").replace(/\/$/, "");
}

function workerSecret(): string {
  return process.env.WORKER_SECRET ?? "";
}

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request) {
  return handle(req, async () => {
    try {
      const response = await fetch(`${workerUrl()}/healthz`, { signal: AbortSignal.timeout(2000) });
      return json(req, 200, { ok: response.ok });
    } catch {
      return json(req, 200, { ok: false });
    }
  });
}

export function POST(req: Request) {
  return handle(req, async () => {
    assertSandboxLocal(req, publicUrl() !== null);
    const ip = clientIp(req);
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((stamp) => now - stamp < 60_000);
    if (recent.length >= 10) throw new HttpError(429, "rate_limited", "Too many sandbox starts. Wait a minute.");
    recent.push(now);
    hits.set(ip, recent);

    const body = (await req.json()) as { targetUrl?: unknown; title?: unknown; maxDurationSec?: unknown };
    if (typeof body.targetUrl !== "string") throw new HttpError(400, "invalid_body", "targetUrl is required");
    let target: URL;
    try {
      target = new URL(body.targetUrl);
    } catch {
      throw new HttpError(400, "invalid_body", "targetUrl must be an absolute URL");
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      throw new HttpError(400, "invalid_body", "targetUrl must be http or https");
    }
    if (!workerSecret()) throw new HttpError(500, "config", "WORKER_SECRET is missing");

    let response: Response;
    try {
      response = await fetch(`${workerUrl()}/v1/sessions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${workerSecret()}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          targetUrl: target.toString(),
          title: typeof body.title === "string" ? body.title : undefined,
          maxDurationSec: typeof body.maxDurationSec === "number" ? body.maxDurationSec : undefined,
          viewport: { width: 1280, height: 720 },
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      throw new HttpError(503, "worker_offline", "Worker not running — run `docker compose up -d worker`");
    }
    const payload = await response.json().catch(() => ({ error: { code: "worker", message: "Worker returned an empty body" } }));
    return json(req, response.status, payload);
  });
}
