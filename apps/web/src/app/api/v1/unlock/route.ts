import { LIBRARY_COOKIE, signLibraryCookie } from "@/lib/server/auth";
import { preflight } from "@/lib/server/cors";
import { readEnv } from "@/lib/server/env";
import { handle, json } from "@/lib/server/http";
import { safeEqual } from "@pangash/storage";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ passphrase: z.string().min(1) });

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function POST(req: Request) {
  return handle(req, async () => {
    const env = readEnv();
    const body = bodySchema.parse(await req.json());
    if (!safeEqual(body.passphrase, env.teamPassphrase)) {
      return json(req, 401, { error: { code: "unauthorized", message: "Wrong passphrase" } });
    }
    const token = signLibraryCookie(env.blobSigningSecret);
    const response = json(req, 200, { ok: true });
    response.headers.append(
      "Set-Cookie",
      `${LIBRARY_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`,
    );
    return response;
  });
}
