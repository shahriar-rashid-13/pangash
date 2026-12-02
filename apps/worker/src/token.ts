import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_MS = 5 * 60 * 1000;

export function mintWsToken(secret: string, sessionId: string, now = Date.now()): string {
  const exp = String(now + TOKEN_TTL_MS);
  const payload = `${sessionId}.${exp}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyWsToken(secret: string, sessionId: string, token: string | undefined, now = Date.now()): boolean {
  if (!token || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [id, exp, sig] = parts;
  if (!id || !exp || !sig || id !== sessionId) return false;
  if (Number(exp) <= now) return false;
  const expected = createHmac("sha256", secret).update(`${id}.${exp}`).digest("base64url");
  const left = Buffer.from(expected);
  const right = Buffer.from(sig);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
