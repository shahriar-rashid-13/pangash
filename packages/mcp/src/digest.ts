import type { PangashEvent, Recording } from "./client.js";

const MAX_DIGEST_LINES = 40;

function lineFor(event: PangashEvent): string | null {
  const t = typeof event.t === "number" ? event.t : 0;
  const prefix = `#${event.seq} t=${t}`;
  switch (event.type) {
    case "error":
      return `${prefix} ERROR ${(event.message as string) ?? (event.name as string) ?? "error"}`;
    case "console": {
      const level = String(event.level ?? "log");
      if (level !== "error" && level !== "warning" && level !== "warn") return null;
      const text = Array.isArray(event.args)
        ? event.args.map(String).join(" ")
        : String(event.text ?? event.message ?? "");
      return `${prefix} console.${level} ${text.slice(0, 160)}`;
    }
    case "network": {
      const method = String(event.method ?? "?");
      const status = event.status != null ? String(event.status) : event.phase === "failed" ? "FAIL" : "…";
      const url = String(event.url ?? event.path ?? "");
      const hostPath = (() => {
        try {
          const u = new URL(url);
          return `${u.host}${u.pathname}`;
        } catch {
          return url.slice(0, 120);
        }
      })();
      const failed =
        event.phase === "failed" ||
        (typeof event.status === "number" && event.status >= 400) ||
        Boolean((event as { graphql?: { hasErrors?: boolean } }).graphql?.hasErrors);
      if (!failed && !(typeof event.status === "number" && event.status >= 400)) {
        // keep only failures in the digest unless it is a navigation-ish document
        if (event.resourceType !== "document") return null;
      }
      const gql = (event as { graphql?: { operationName?: string } }).graphql?.operationName;
      return `${prefix} ${method} ${status} ${hostPath}${gql ? ` [${gql}]` : ""}${failed ? " [ERR]" : ""}`;
    }
    case "navigation":
      return `${prefix} nav ${String(event.url ?? "").slice(0, 160)}`;
    case "action": {
      const kind = String(event.action ?? event.name ?? "action");
      const target = String(event.selector ?? event.text ?? event.url ?? "");
      return `${prefix} action ${kind} ${target.slice(0, 120)}`;
    }
    default:
      return null;
  }
}

/** Deterministic time-ordered digest citing event seqs. No AI. */
export function buildTimelineDigest(recording: Recording, events: PangashEvent[], max = MAX_DIGEST_LINES): string[] {
  const ranked = [...events].sort((a, b) => a.t - b.t || a.seq - b.seq);
  const lines: string[] = [];
  for (const event of ranked) {
    const line = lineFor(event);
    if (!line) continue;
    lines.push(line);
    if (lines.length >= max) break;
  }
  if (lines.length === 0) {
    lines.push(`(no high-signal events; counts=${JSON.stringify(recording.counts ?? {})})`);
  }
  return lines;
}

export function truncateText(text: string, maxChars = 48_000): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  return {
    text: `${text.slice(0, maxChars)}\n\n… truncated — call again with after=… or a tighter filter`,
    truncated: true,
  };
}
