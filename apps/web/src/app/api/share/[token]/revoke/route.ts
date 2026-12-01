import { NextResponse } from "next/server";
import { getShareLink, revokeShareLink } from "@/lib/share/store";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!getShareLink(token)) {
    return NextResponse.json({ error: "Share link not found" }, { status: 404 });
  }
  const share = revokeShareLink(token);
  return NextResponse.json({ share });
}
