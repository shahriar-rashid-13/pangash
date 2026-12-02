import { handleBlobRequest } from "@/lib/server/blob-http";
import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { handle } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string[] }> };

export function OPTIONS(req: Request) {
  return preflight(req);
}

async function dispatch(req: Request, ctx: Ctx) {
  return handle(req, async () => {
    const { key } = await ctx.params;
    const { blobRoot, blobSecret } = await getContext();
    const { createBlobStoreFromEnv } = await import("@pangash/storage");
    const store = await createBlobStoreFromEnv();
    return handleBlobRequest(req, key, { secret: blobSecret, root: blobRoot, store });
  });
}

export function GET(req: Request, ctx: Ctx) {
  return dispatch(req, ctx);
}

export function PUT(req: Request, ctx: Ctx) {
  return dispatch(req, ctx);
}

export function HEAD(req: Request, ctx: Ctx) {
  return dispatch(req, ctx);
}
