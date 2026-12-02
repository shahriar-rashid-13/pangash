import type { ClockAnchor, EpochMs, Ms } from "./index";

/** Shared-clock anchor. `t` is capture-host epoch ms minus T0, rounded, never negative. */
export function createClockAnchor(startedAtEpochMs: EpochMs): ClockAnchor {
  return {
    startedAtEpochMs,
    toT(epochMs: EpochMs): Ms {
      return Math.max(0, Math.round(epochMs - startedAtEpochMs));
    },
    now(): Ms {
      return Math.max(0, Math.round(Date.now() - startedAtEpochMs));
    },
  };
}
