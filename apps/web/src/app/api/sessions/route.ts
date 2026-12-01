import { NextResponse } from "next/server";
import { z } from "zod";
import { createSession, listSessionsPublic } from "@/lib/sessions/service";

export const runtime = "nodejs";

const createSchema = z.object({
  title: z.string().trim().max(120).optional(),
  targetUrl: z
    .string()
    .trim()
    .min(1)
    .refine((value) => {
      try {
        // Allow http(s), data:, about: for sandbox targets.
        const parsed = new URL(value);
        return ["http:", "https:", "data:", "about:"].includes(parsed.protocol);
      } catch {
        return false;
      }
    }, "targetUrl must be an absolute http(s)/data/about URL"),
});

export async function GET() {
  return NextResponse.json({ sessions: listSessionsPublic() });
}

export async function POST(request: Request) {
  try {
    const body = createSchema.parse(await request.json());
    const session = createSession(body);
    return NextResponse.json({ session }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.flatten() }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
