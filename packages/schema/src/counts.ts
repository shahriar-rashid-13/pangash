import type { EventCounts, PangashEvent } from "./index";

export function emptyCounts(): EventCounts {
  return {
    console: 0,
    consoleErrors: 0,
    errors: 0,
    network: 0,
    networkFailed: 0,
    actions: 0,
    navigations: 0,
  };
}

export function deriveCounts(events: readonly PangashEvent[]): EventCounts {
  const counts = emptyCounts();
  for (const event of events) {
    if (event.type === "console") {
      counts.console += 1;
      if (event.level === "error") counts.consoleErrors += 1;
    } else if (event.type === "error") {
      counts.errors += 1;
    } else if (event.type === "network") {
      counts.network += 1;
      const failed =
        event.phase === "failed" || (event.status ?? 0) >= 400 || event.graphql?.hasErrors === true;
      if (failed) counts.networkFailed += 1;
    } else if (event.type === "action") {
      counts.actions += 1;
    } else if (event.type === "navigation") {
      counts.navigations += 1;
    }
  }
  return counts;
}
