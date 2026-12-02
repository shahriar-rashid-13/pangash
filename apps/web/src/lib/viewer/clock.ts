export function mediaTimeMs(startOffsetMs: number, currentTimeSec: number): number {
  return startOffsetMs + currentTimeSec * 1000;
}

export function seekSeconds(tMs: number, startOffsetMs: number): number {
  return Math.max(0, (tMs - startOffsetMs) / 1000);
}

export function formatClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const tenth = Math.floor((safe % 1000) / 100);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenth}`;
}
