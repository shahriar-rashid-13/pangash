import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode } from "@/lib/server/env";
import { fixtureEventBody } from "@/lib/server/fixture";
import { handle, json } from "@/lib/server/http";
import { parseWhich } from "@/lib/server/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; seq: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    const { id, seq } = await ctx.params;
    const seqNum = Number(seq);
    if (!Number.isInteger(seqNum)) {
      return json(req, 400, { error: { code: "invalid_query", message: "seq must be an integer" } });
    }
    const which = parseWhich(new URL(req.url));
    if (fixtureMode()) return json(req, 200, fixtureEventBody(id, seqNum, which));
    const { service } = await getContext();
    return json(req, 200, await service.getEventBody(id, seqNum, which));
  });
}
