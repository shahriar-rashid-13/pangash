import { assertSandboxLocal } from "@/lib/server/auth";
import { publicUrl } from "@/lib/server/env";
import { json, handle } from "@/lib/server/http";
import { preflight } from "@/lib/server/cors";
import { HttpError } from "@/lib/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function workerUrl(): string {
  return (process.env.WORKER_URL ?? "http://localhost:8787").replace(/\/$/, "");
}

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  return handle(req, async () => {
    assertSandboxLocal(req, publicUrl() !== null);
    const { id } = await context.params;
    const secret = process.env.WORKER_SECRET ?? "";
    if (!secret) throw new HttpError(500, "config", "WORKER_SECRET is missing");
    let response: Response;
    try {
      response = await fetch(`${workerUrl()}/v1/sessions/${encodeURIComponent(id)}/stop`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new HttpError(503, "worker_offline", "Worker not running — run `docker compose up -d worker`");
    }
    const payload = await response.json().catch(() => ({ error: { code: "worker", message: "Worker returned an empty body" } }));
    return json(req, response.status, payload);
  });
}
