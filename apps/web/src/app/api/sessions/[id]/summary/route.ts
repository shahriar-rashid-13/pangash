import { NextResponse } from "next/server";
import { buildSessionSummary } from "@/lib/sessions/summary";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const summary = buildSessionSummary(id);
  if (!summary) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  return NextResponse.json({ summary });
}
