import { preflight } from "@/lib/server/cors";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return preflight(req);
}

/** Kept for old clients. Library no longer needs a passphrase. */
export function POST(req: Request) {
  return handle(req, async () => json(req, 200, { ok: true, open: true }));
}
