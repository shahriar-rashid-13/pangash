import { NextResponse } from "next/server";
import {
  getArtifactCounts,
  readConsole,
  readDomIndex,
  readNetwork,
  readScreenshots,
} from "@/lib/artifacts/store";
import { getSessionPublic } from "@/lib/sessions/service";
import { resolveValidShare } from "@/lib/share/store";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const share = resolveValidShare(token);
  if (!share) {
    return NextResponse.json({ error: "Share link invalid or expired" }, { status: 404 });
  }
  const session = getSessionPublic(share.sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  return NextResponse.json({
    share: {
      token: share.token,
      expiresAt: share.expiresAt,
      createdAt: share.createdAt,
    },
    session: {
      id: session.id,
      title: session.title,
      targetUrl: session.targetUrl,
      status: session.status,
      createdAt: session.createdAt,
      stoppedAt: session.stoppedAt,
      artifacts: getArtifactCounts(session.id),
    },
    console: readConsole(session.id),
    network: readNetwork(session.id),
    dom: readDomIndex(session.id),
    screenshots: readScreenshots(session.id).map((shot) => ({
      ...shot,
      src: `/api/share/${token}/screenshots/${shot.id}`,
    })),
  });
}
