import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode } from "@/lib/server/env";
import { fixtureAddComment, fixtureListComments } from "@/lib/server/fixture";
import { handle, json } from "@/lib/server/http";
import { clientIp, sha256Hex } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    if (fixtureMode()) return json(req, 200, fixtureListComments(id));
    const { service } = await getContext();
    return json(req, 200, await service.listComments(id));
  });
}

export function POST(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const body = await req.json();
    if (fixtureMode()) return json(req, 201, fixtureAddComment(id, body));
    const { service } = await getContext();
    const comment = await service.createComment(id, body, sha256Hex(clientIp(req)));
    return json(req, 201, comment);
  });
}
