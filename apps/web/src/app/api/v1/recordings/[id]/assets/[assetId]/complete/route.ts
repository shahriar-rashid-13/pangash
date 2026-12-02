import { assertIngest } from "@/lib/server/auth";
import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode, readEnv } from "@/lib/server/env";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; assetId: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function POST(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    if (fixtureMode()) {
      return json(req, 409, { error: { code: "fixture_mode", message: "Fixture mode does not accept uploads" } });
    }
    const { id, assetId } = await ctx.params;
    const { service } = await getContext();
    assertIngest(req, readEnv());
    return json(req, 200, await service.completeAsset(id, assetId, await req.json()));
  });
}
