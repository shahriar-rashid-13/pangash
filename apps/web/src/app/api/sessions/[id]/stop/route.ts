import { NextResponse } from "next/server";
import { getSessionPublic, stopSession } from "@/lib/sessions/service";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!getSessionPublic(id)) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  try {
    const session = await stopSession(id);
    return NextResponse.json({ session });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
