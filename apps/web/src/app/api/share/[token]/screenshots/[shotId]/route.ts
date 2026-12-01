import fs from "node:fs";
import { NextResponse } from "next/server";
import { readScreenshots, resolveArtifactPath } from "@/lib/artifacts/store";
import { resolveValidShare } from "@/lib/share/store";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string; shotId: string }> },
) {
  const { token, shotId } = await context.params;
  const share = resolveValidShare(token);
  if (!share) {
    return NextResponse.json({ error: "Share link invalid or expired" }, { status: 404 });
  }

  const shot = readScreenshots(share.sessionId).find((s) => s.id === shotId);
  if (!shot) {
    return NextResponse.json({ error: "Screenshot not found" }, { status: 404 });
  }

  const filePath = resolveArtifactPath(share.sessionId, shot.path);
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
