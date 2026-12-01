import fs from "node:fs";
import { NextResponse } from "next/server";
import { readScreenshots, resolveArtifactPath } from "@/lib/artifacts/store";
import { getSessionPublic } from "@/lib/sessions/service";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; shotId: string }> },
) {
  const { id, shotId } = await context.params;
  if (!getSessionPublic(id)) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  const shot = readScreenshots(id).find((s) => s.id === shotId);
  if (!shot) {
    return NextResponse.json({ error: "Screenshot not found" }, { status: 404 });
  }

  const filePath = resolveArtifactPath(id, shot.path);
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Screenshot file missing" }, { status: 404 });
  }

  const buf = fs.readFileSync(filePath);
  return new NextResponse(buf, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
    },
  });
}
