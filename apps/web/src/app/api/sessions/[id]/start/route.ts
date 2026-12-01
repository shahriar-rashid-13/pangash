import { NextResponse } from "next/server";
import { getSessionPublic, startSession } from "@/lib/sessions/service";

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
    const session = await startSession(id);
    return NextResponse.json({ session });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const session = getSessionPublic(id);
    return NextResponse.json({ error: message, session }, { status: 500 });
  }
}
