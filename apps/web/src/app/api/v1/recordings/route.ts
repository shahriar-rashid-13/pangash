import { assertIngest, libraryUnlocked } from "@/lib/server/auth";
import { preflight } from "@/lib/server/cors";
import { getContext } from "@/lib/server/context";
import { fixtureMode } from "@/lib/server/env";
import { fixtureRecording, GOLDEN_RECORDING_ID } from "@/lib/server/fixture";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request) {
  return handle(req, async () => {
    const url = new URL(req.url);
    const limit = Number(url.searchParams.get("limit") ?? "30");
    const before = url.searchParams.get("before") ?? undefined;
    if (fixtureMode()) {
      const { readEnv } = await import("@/lib/server/env");
      const env = readEnv();
      if (!libraryUnlocked(req, env)) {
        return json(req, 401, { error: { code: "unauthorized", message: "Library is locked" } });
      }
      const recording = fixtureRecording(GOLDEN_RECORDING_ID);
      return json(req, 200, { recordings: recording ? [recording] : [], nextBefore: null });
    }
    const { service } = await getContext();
    const { readEnv } = await import("@/lib/server/env");
    if (!libraryUnlocked(req, readEnv())) {
      return json(req, 401, { error: { code: "unauthorized", message: "Library is locked" } });
    }
    return json(req, 200, await service.listLibrary(Number.isFinite(limit) ? limit : 30, before));
  });
}

export function POST(req: Request) {
  return handle(req, async () => {
    if (fixtureMode()) {
      return json(req, 409, {
        error: { code: "fixture_mode", message: "Fixture mode serves the golden recording only. Unset PANGASH_FIXTURE_MODE to ingest." },
      });
    }
    const { service } = await getContext();
    const { readEnv } = await import("@/lib/server/env");
    const env = readEnv();
    assertIngest(req, env);
    const created = await service.createRecording(await req.json(), req.headers.get("x-vercel-ip-country") ?? undefined);
    return json(req, 201, created);
  });
}
