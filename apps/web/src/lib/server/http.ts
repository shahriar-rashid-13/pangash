import { ZodError } from "zod";
import { corsHeaders } from "./cors";
import { HttpError } from "./errors";

export function json(req: Request, status: number, body: unknown, extra?: Record<string, string>): Response {
  const headers = corsHeaders(req);
  headers.set("content-type", "application/json; charset=utf-8");
  if (extra) {
    for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export async function handle(req: Request, fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof HttpError) {
      return json(req, error.status, { error: { code: error.code, message: error.message } });
    }
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ");
      return json(req, 400, { error: { code: "invalid_body", message } });
    }
    const message = error instanceof Error ? error.message : "Internal error";
    console.error(message);
    return json(req, 500, { error: { code: "internal", message: "Internal error" } });
  }
}
