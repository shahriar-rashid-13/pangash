import { NextResponse } from "next/server";

export const runtime = "nodejs";

/** Always 404 — used by /fixtures/fail for a deterministic failed network request. */
export async function GET() {
  return NextResponse.json(
    { error: "Pangash fixture resource intentionally missing" },
    { status: 404 },
  );
}
