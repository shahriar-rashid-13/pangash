export const IDLE_TIMEOUT_MS = 120_000;
export const MEMORY_HIGH_RATIO = 0.9;
export const MEMORY_HIGH_HOLD_MS = 5_000;

export function timeCapReached(elapsedMs: number, maxDurationSec: number): boolean {
  return elapsedMs >= maxDurationSec * 1000;
}

export function memoryPressure(input: {
  memoryMb: number;
  memoryLimitMb: number;
  highSinceMs: number | null;
  nowMs: number;
}): { highSinceMs: number | null; tripped: boolean } {
  if (input.memoryLimitMb <= 0) return { highSinceMs: null, tripped: false };
  const high = input.memoryMb / input.memoryLimitMb >= MEMORY_HIGH_RATIO;
  if (!high) return { highSinceMs: null, tripped: false };
  const since = input.highSinceMs ?? input.nowMs;
  return { highSinceMs: since, tripped: input.nowMs - since >= MEMORY_HIGH_HOLD_MS };
}

export function idleExceeded(lastActivityMs: number, nowMs: number, idleMs = IDLE_TIMEOUT_MS): boolean {
  return nowMs - lastActivityMs >= idleMs;
}
