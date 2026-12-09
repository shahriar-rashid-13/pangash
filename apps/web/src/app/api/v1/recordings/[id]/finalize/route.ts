import { assertEdit } from "@/lib/server/auth";
import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode, readEnv } from "@/lib/server/env";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function POST(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    if (fixtureMode()) {
      return json(req, 409, { error: { code: "fixture_mode", message: "Fixture mode does not accept finalize" } });
    }
    const { id } = await ctx.params;
    const { service } = await getContext();
    // Ingest key (extension/sandbox), edit token (owner link) or unlocked library can finish a recording.
    assertEdit(req, readEnv(), await service.editTokenHash(id));
    return json(req, 200, await service.finalize(id, await req.json()));
  });
}
