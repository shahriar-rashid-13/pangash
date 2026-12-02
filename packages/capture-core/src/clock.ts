export { createClockAnchor } from "@pangash/schema";

/** CDP monotonic seconds to capture-host epoch ms, using the request's own wall pair. */
export function networkEventEpochMs(reqMono: number, reqWall: number, eventMono: number): number {
  return (reqWall + (eventMono - reqMono)) * 1000;
}

/** Request start on the capture-host clock. `t` is `clock.toT` of this value. */
export function networkStartEpochMs(reqWall: number): number {
  return reqWall * 1000;
}
