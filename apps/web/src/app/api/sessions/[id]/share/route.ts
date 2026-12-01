import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionPublic } from "@/lib/sessions/service";
import { createShareLink, listShareLinks } from "@/lib/share/store";

export const runtime = "nodejs";

const createSchema = z.object({
  expiresInSec: z.number().int().positive().max(60 * 60 * 24 * 30).nullable().optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!getSessionPublic(id)) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  return NextResponse.json({ shares: listShareLinks(id) });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!getSessionPublic(id)) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  try {
    const json = await request.json().catch(() => ({}));
    const body = createSchema.parse(json);
    const share = createShareLink({
      sessionId: id,
      expiresInSec: body.expiresInSec === undefined ? 60 * 60 * 24 * 7 : body.expiresInSec,
    });
    return NextResponse.json(
      {
        share,
        url: `/share/${share.token}`,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.flatten() }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
