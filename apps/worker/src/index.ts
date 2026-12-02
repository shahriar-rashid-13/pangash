import { createHash, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import websocket from "@fastify/websocket";
import type { WebSocket } from "ws";
import { LIMITS } from "@pangash/schema";
import { readWorkerEnv } from "./env";
import { SessionRegistry, type LiveSocket } from "./session";
import { verifyWsToken } from "./token";

const env = readWorkerEnv();
const app = Fastify({
  logger: {
    level: "info",
    redact: ["req.headers.authorization"],
  },
});
const sessions = new SessionRegistry(env, (fields, message) => app.log.info(fields, message));

function authorized(header: string | undefined): boolean {
  if (!env.workerSecret || !header) return false;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match?.[1]) return false;
  const left = createHash("sha256").update(env.workerSecret).digest();
  const right = createHash("sha256").update(match[1]).digest();
  return timingSafeEqual(left, right);
}

await app.register(websocket);

app.addHook("onRequest", async (request, reply) => {
  const origin = request.headers.origin;
  if (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    reply.header("access-control-allow-origin", origin);
    reply.header("access-control-allow-headers", "authorization, content-type");
    reply.header("access-control-allow-methods", "GET, POST, OPTIONS");
    reply.header("vary", "origin");
  }
  if (request.method === "OPTIONS") return reply.code(204).send();
});

app.get("/healthz", async () => ({ ok: true }));

app.post("/v1/sessions", async (request, reply) => {
  if (!authorized(request.headers.authorization)) return reply.code(401).send({ error: { code: "unauthorized", message: "Worker secret required" } });
  const body = parseCreate(request.body);
  if (!body) return reply.code(400).send({ error: { code: "invalid_body", message: "targetUrl must be http(s)" } });
  try {
    const created = await sessions.create(body);
    return created;
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    const message = error instanceof Error ? error.message : "Session failed";
    return reply.code(statusCode).send({ error: { code: statusCode === 409 ? "busy" : "session_failed", message } });
  }
});

app.get("/v1/sessions/:id", async (request, reply) => {
  if (!authorized(request.headers.authorization)) return reply.code(401).send({ error: { code: "unauthorized", message: "Worker secret required" } });
  const { id } = request.params as { id: string };
  const session = sessions.current;
  if (!session || session.sessionId !== id) return reply.code(404).send({ error: { code: "not_found", message: "Session not found" } });
  return session.status();
});

app.post("/v1/sessions/:id/stop", async (request, reply) => {
  if (!authorized(request.headers.authorization)) return reply.code(401).send({ error: { code: "unauthorized", message: "Worker secret required" } });
  const { id } = request.params as { id: string };
  const session = sessions.current;
  if (!session || session.sessionId !== id) return reply.code(404).send({ error: { code: "not_found", message: "Session not found" } });
  return session.stop("user");
});

app.get("/ws/:sessionId", { websocket: true }, (socket: WebSocket, request) => {
  const { sessionId } = request.params as { sessionId: string };
  const token = (request.query as { token?: string }).token;
  const session = sessions.current;
  if (!session || session.sessionId !== sessionId || !verifyWsToken(env.workerSecret, sessionId, token)) {
    socket.close(4401, "unauthorized");
    return;
  }
  const live: LiveSocket = socket;
  session.attach(live);
  socket.on("message", (data, isBinary) => {
    if (isBinary) return;
    try {
      const message = JSON.parse(data.toString()) as Parameters<typeof session.onClient>[0];
      void session.onClient(message);
    } catch {
      socket.send(JSON.stringify({ type: "error", code: "bad_message", message: "Expected JSON" }));
    }
  });
  socket.on("close", () => session.detach(live));
});

const port = env.port;
await app.listen({ port, host: "0.0.0.0" });

function parseCreate(input: unknown): { targetUrl: string; title?: string; viewport?: { width: number; height: number }; maxDurationSec?: number } | null {
  if (!input || typeof input !== "object") return null;
  const body = input as { targetUrl?: unknown; title?: unknown; viewport?: { width?: unknown; height?: unknown }; maxDurationSec?: unknown };
  if (typeof body.targetUrl !== "string") return null;
  try {
    const url = new URL(body.targetUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  } catch {
    return null;
  }
  const maxDurationSec = typeof body.maxDurationSec === "number" ? Math.min(LIMITS.maxSandboxDurationSec, body.maxDurationSec) : undefined;
  const viewport =
    body.viewport && typeof body.viewport.width === "number" && typeof body.viewport.height === "number"
      ? { width: body.viewport.width, height: body.viewport.height }
      : undefined;
  return {
    targetUrl: body.targetUrl,
    title: typeof body.title === "string" ? body.title.slice(0, LIMITS.maxTitleLength) : undefined,
    viewport,
    maxDurationSec,
  };
}
