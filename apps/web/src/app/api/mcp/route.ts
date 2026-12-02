import { json } from "@/lib/server/http";
import { preflight } from "@/lib/server/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notReady(req: Request) {
  return json(req, 501, {
    error: { code: "not_implemented", message: "The HTTP MCP route lands in Track 05." },
  });
}

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request) {
  return notReady(req);
}

export function POST(req: Request) {
  return notReady(req);
}
