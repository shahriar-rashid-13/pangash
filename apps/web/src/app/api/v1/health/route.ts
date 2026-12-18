import { fixtureMode, publicUrl } from "@/lib/server/env";
import { json } from "@/lib/server/http";
import { preflight } from "@/lib/server/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request) {
  return json(req, 200, { ok: true, fixtureMode: fixtureMode(), publicUrl: publicUrl() });
}
