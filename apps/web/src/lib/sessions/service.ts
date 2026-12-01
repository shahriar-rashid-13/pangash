import { nanoid } from "nanoid";
import { getArtifactCounts, ensureSessionArtifacts } from "../artifacts/store";
import { startCollectors } from "../cdp/collectors";
import { getConfig } from "../config";
import { getSession, insertSession, listSessions, updateSession } from "../db";
import {
  startSessionContainer,
  stopSessionContainer,
  waitForCdp,
} from "../sandbox/docker";
import { allocateCdpPort } from "../sandbox/ports";
import type { SessionPublic, SessionRecord } from "../types";
import {
  clearExpiryTimer,
  setCollector,
  setExpiryTimer,
  takeCollector,
} from "./runtime";

function toPublic(session: SessionRecord): SessionPublic {
  const artifacts = getArtifactCounts(session.id);
  return {
    ...session,
    artifacts,
    sandboxViewUrl:
      session.cdpPort != null
        ? `http://127.0.0.1:${session.cdpPort}`
        : null,
  };
}

export function listSessionsPublic(): SessionPublic[] {
  return listSessions().map(toPublic);
}

export function getSessionPublic(id: string): SessionPublic | null {
  const session = getSession(id);
  return session ? toPublic(session) : null;
}

/** localhost/127.0.0.1 inside the container is not the host — rewrite for Docker Desktop. */
export function rewriteUrlForSandbox(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      parsed.hostname = "host.docker.internal";
      return parsed.toString();
    }
  } catch {
    // leave non-URL targets (e.g. about:blank) unchanged
  }
  return url;
}

export function createSession(input: {
  title?: string;
  targetUrl: string;
}): SessionPublic {
  const id = nanoid(12);
  const now = new Date().toISOString();
  const session: SessionRecord = {
    id,
    title: input.title?.trim() || `Session ${id}`,
    targetUrl: input.targetUrl,
    status: "created",
    containerId: null,
    containerName: null,
    cdpPort: null,
    error: null,
    createdAt: now,
    startedAt: null,
    stoppedAt: null,
    expiresAt: null,
  };
  ensureSessionArtifacts(id);
  insertSession(session);
  return toPublic(session);
}

export async function startSession(id: string): Promise<SessionPublic> {
  const existing = getSession(id);
  if (!existing) throw new Error("Session not found");
  if (existing.status === "running" || existing.status === "starting") {
    return toPublic(existing);
  }
  if (existing.status === "stopping") {
    throw new Error("Session is stopping");
  }

  updateSession(id, { status: "starting", error: null });

  try {
    const cdpPort = await allocateCdpPort();
    const sandboxUrl = rewriteUrlForSandbox(existing.targetUrl);
    const sandbox = await startSessionContainer({
      sessionId: id,
      targetUrl: sandboxUrl,
      cdpPort,
    });

    await waitForCdp(cdpPort);

    const collector = await startCollectors({
      sessionId: id,
      cdpPort,
      targetUrl: sandboxUrl,
    });
    setCollector(id, collector);

    const startedAt = new Date().toISOString();
    const maxMs = getConfig().maxDurationSec * 1000;
    const expiresAt = new Date(Date.now() + maxMs).toISOString();

    setExpiryTimer(id, maxMs, () => {
      void stopSession(id).catch(() => undefined);
    });

    const updated = updateSession(id, {
      status: "running",
      containerId: sandbox.containerId,
      containerName: sandbox.containerName,
      cdpPort: sandbox.cdpPort,
      startedAt,
      expiresAt,
      error: null,
    });

    return toPublic(updated!);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failed = updateSession(id, {
      status: "failed",
      error: message,
      stoppedAt: new Date().toISOString(),
    });
    throw Object.assign(new Error(message), { session: failed ? toPublic(failed) : null });
  }
}

export async function stopSession(id: string): Promise<SessionPublic> {
  const existing = getSession(id);
  if (!existing) throw new Error("Session not found");
  if (existing.status === "stopped") return toPublic(existing);

  updateSession(id, { status: "stopping" });
  clearExpiryTimer(id);

  const collector = takeCollector(id);
  if (collector) {
    try {
      await collector.stop();
    } catch {
      // continue teardown
    }
  }

  if (existing.containerId) {
    try {
      await stopSessionContainer(existing.containerId);
    } catch {
      // continue
    }
  }

  const updated = updateSession(id, {
    status: "stopped",
    stoppedAt: new Date().toISOString(),
    containerId: null,
    containerName: null,
    // keep cdpPort historically? clear it — sandbox gone
    cdpPort: null,
  });

  return toPublic(updated!);
}
