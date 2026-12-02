import { assertEdit } from "@/lib/server/auth";
import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode, readEnv } from "@/lib/server/env";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; commentId: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function DELETE(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    if (fixtureMode()) {
      return json(req, 409, { error: { code: "fixture_mode", message: "Fixture comments are ephemeral" } });
    }
    const { id, commentId } = await ctx.params;
    const { service } = await getContext();
    assertEdit(req, readEnv(), await service.editTokenHash(id));
    await service.deleteComment(id, commentId);
    return new Response(null, { status: 204 });
  });
}
