import type { CollectorHandle } from "../cdp/collectors";

type RuntimeState = {
  collectors: Map<string, CollectorHandle>;
  timers: Map<string, NodeJS.Timeout>;
};

function state(): RuntimeState {
  const g = globalThis as typeof globalThis & { __pangashRuntime?: RuntimeState };
  if (!g.__pangashRuntime) {
    g.__pangashRuntime = {
      collectors: new Map(),
      timers: new Map(),
    };
  }
  return g.__pangashRuntime;
}

export function setCollector(sessionId: string, handle: CollectorHandle): void {
  state().collectors.set(sessionId, handle);
}

export function takeCollector(sessionId: string): CollectorHandle | undefined {
  const handle = state().collectors.get(sessionId);
  state().collectors.delete(sessionId);
  return handle;
}

export function setExpiryTimer(sessionId: string, ms: number, onExpire: () => void): void {
  clearExpiryTimer(sessionId);
  const timer = setTimeout(onExpire, ms);
  state().timers.set(sessionId, timer);
}

export function clearExpiryTimer(sessionId: string): void {
  const timer = state().timers.get(sessionId);
  if (timer) {
    clearTimeout(timer);
    state().timers.delete(sessionId);
  }
}
