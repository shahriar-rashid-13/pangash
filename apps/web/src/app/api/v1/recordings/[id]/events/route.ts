import { assertIngest } from "@/lib/server/auth";
import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode, readEnv } from "@/lib/server/env";
import { fixtureEvents } from "@/lib/server/fixture";
import { handle, json } from "@/lib/server/http";
import { parseEventQuery } from "@/lib/server/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const query = parseEventQuery(new URL(req.url));
    if (fixtureMode()) return json(req, 200, fixtureEvents(id, query));
    const { service } = await getContext();
    return json(req, 200, await service.getEvents(id, query));
  });
}

export function POST(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    if (fixtureMode()) {
      return json(req, 409, { error: { code: "fixture_mode", message: "Fixture mode does not accept events" } });
    }
    const { id } = await ctx.params;
    const { service } = await getContext();
    assertIngest(req, readEnv());
    return json(req, 200, await service.appendEvents(id, await req.json()));
  });
}
