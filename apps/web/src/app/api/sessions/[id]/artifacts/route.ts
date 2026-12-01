import { NextResponse } from "next/server";
import {
  getArtifactCounts,
  readConsole,
  readDomIndex,
  readNetwork,
  readScreenshots,
} from "@/lib/artifacts/store";
import { getSessionPublic } from "@/lib/sessions/service";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!getSessionPublic(id)) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  return NextResponse.json({
    counts: getArtifactCounts(id),
    console: readConsole(id),
    network: readNetwork(id),
    dom: readDomIndex(id),
    screenshots: readScreenshots(id),
  });
}
