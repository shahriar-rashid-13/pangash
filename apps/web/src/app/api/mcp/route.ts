import { createClient, handleMcpHttpRequest } from "@pangash/mcp";
import { assertMcp } from "@/lib/server/auth";
import { corsHeaders, preflight } from "@/lib/server/cors";
import { readEnv } from "@/lib/server/env";
import { handle } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function mcp(req: Request) {
  return handle(req, async () => {
    const env = readEnv();
    assertMcp(req, env);
    const client = createClient({
      baseUrl: env.publicWebUrl,
      token: env.ingestKey || env.mcpToken,
    });
    const response = await handleMcpHttpRequest(req, client);
    const headers = new Headers(response.headers);
    for (const [key, value] of corsHeaders(req).entries()) {
      if (!headers.has(key)) headers.set(key, value);
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  });
}

export function OPTIONS(req: Request) {
  return preflight(req);
}

export function GET(req: Request) {
  return mcp(req);
}

export function POST(req: Request) {
  return mcp(req);
}

export function DELETE(req: Request) {
  return mcp(req);
}
