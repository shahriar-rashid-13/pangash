import { assertEdit } from "@/lib/server/auth";
import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode, readEnv } from "@/lib/server/env";
import { fixtureRecording } from "@/lib/server/fixture";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    if (fixtureMode()) {
      const recording = fixtureRecording(id);
      if (!recording) return json(req, 404, { error: { code: "not_found", message: "Recording not found" } });
      return json(req, 200, recording);
    }
    const { service } = await getContext();
    const recording = await service.getRecording(id);
    if (!recording) return json(req, 404, { error: { code: "not_found", message: "Recording not found" } });
    return json(req, 200, recording);
  });
}

export function PATCH(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    if (fixtureMode()) {
      return json(req, 409, { error: { code: "fixture_mode", message: "Fixture mode is read-only" } });
    }
    const { id } = await ctx.params;
    const { service } = await getContext();
    const env = readEnv();
    assertEdit(req, env, await service.editTokenHash(id));
    return json(req, 200, await service.updateRecording(id, await req.json()));
  });
}

export function DELETE(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    if (fixtureMode()) {
      return json(req, 409, { error: { code: "fixture_mode", message: "Fixture mode is read-only" } });
    }
    const { id } = await ctx.params;
    const { service } = await getContext();
    const env = readEnv();
    assertEdit(req, env, await service.editTokenHash(id));
    await service.removeRecording(id);
    return new Response(null, { status: 204 });
  });
}
