import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PangashClient, PangashEvent } from "./client.js";
import { buildTimelineDigest, truncateText } from "./digest.js";
import { parseRecordingRef } from "./parse.js";

function textResult(payload: unknown) {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
  const { text } = truncateText(raw);
  return { content: [{ type: "text" as const, text }] };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: `Error: ${message}` }], isError: true as const };
}

function hostPath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return url.slice(0, 160);
  }
}

function networkRow(event: PangashEvent): string {
  const method = String(event.method ?? "?");
  const status =
    event.status != null ? String(event.status) : event.phase === "failed" ? "FAIL" : "…";
  const dur = typeof event.timing === "object" && event.timing && "durationMs" in (event.timing as object)
    ? `${(event.timing as { durationMs?: number }).durationMs ?? "?"}ms`
    : "";
  const size =
    typeof (event.response as { body?: { sizeBytes?: number } } | undefined)?.body?.sizeBytes === "number"
      ? `${(event.response as { body: { sizeBytes: number } }).body.sizeBytes}B`
      : "";
  const gql = (event as { graphql?: { operationName?: string; hasErrors?: boolean } }).graphql;
  const err =
    event.phase === "failed" ||
    (typeof event.status === "number" && event.status >= 400) ||
    Boolean(gql?.hasErrors);
  return `#${event.seq} t=${event.t} ${method} ${status} ${hostPath(String(event.url ?? ""))}${dur ? ` ${dur}` : ""}${size ? ` ${size}` : ""}${gql?.operationName ? ` [${gql.operationName}]` : ""}${err ? " [ERR]" : ""}`;
}

function actionLine(event: PangashEvent): string {
  const kind = String(event.action ?? event.name ?? event.type);
  const detail = String(event.selector ?? event.text ?? event.url ?? event.message ?? "");
  return `#${event.seq} t=${event.t} ${kind}${detail ? `: ${detail.slice(0, 160)}` : ""}`;
}

const recordingArg = {
  recording: z.string().describe("Recording id or http://localhost:3847/r/{id} link"),
};

export function registerPangashTools(server: McpServer, client: PangashClient) {
  server.tool(
    "get_recording",
    "Snapshot of a Pangash recording: title, status, device, counts, and a time-ordered timeline digest citing event seqs.",
    recordingArg,
    async ({ recording }) => {
      try {
        const id = parseRecordingRef(recording);
        const rec = await client.getRecording(id);
        const { events } = await client.getEvents(id, { limit: 2000 });
        const digest = buildTimelineDigest(rec, events);
        return textResult({
          id: rec.id,
          title: rec.title,
          status: rec.status,
          source: rec.source,
          page: rec.page,
          device: rec.device,
          counts: rec.counts,
          durationMs: rec.durationMs,
          createdAt: rec.createdAt,
          timelineDigest: digest,
          next: [
            "get_network_requests with status=5xx or status=failed",
            "get_console_logs with level=error",
            "get_user_events for repro steps",
          ],
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_console_logs",
    "Console log events for a recording.",
    {
      ...recordingArg,
      level: z.array(z.string()).optional().describe("Filter levels e.g. error,warning"),
      search: z.string().optional(),
      limit: z.number().int().positive().max(500).optional(),
      after: z.number().int().nonnegative().optional().describe("seq cursor"),
    },
    async ({ recording, level, search, limit, after }) => {
      try {
        const id = parseRecordingRef(recording);
        const { events, nextAfterSeq } = await client.getEvents(id, {
          types: ["console"],
          after,
          limit: limit ?? 200,
          q: search,
        });
        const levels = level?.map((l) => l.toLowerCase());
        const rows = events
          .filter((e) => !levels || levels.includes(String(e.level ?? "").toLowerCase()))
          .map((e) => ({
            seq: e.seq,
            t: e.t,
            level: e.level,
            text: Array.isArray(e.args) ? e.args.map(String).join(" ") : e.text ?? e.message,
          }));
        return textResult({ recordingId: id, rows, nextAfterSeq });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_network_requests",
    "Compact network rows for a recording. Default bodies=errors.",
    {
      ...recordingArg,
      status: z.enum(["4xx", "5xx", "failed", "all"]).optional(),
      host: z.string().optional(),
      method: z.string().optional(),
      contentType: z.string().optional(),
      search: z.string().optional(),
      limit: z.number().int().positive().max(500).optional(),
      after: z.number().int().nonnegative().optional(),
      bodies: z.enum(["errors", "all", "none"]).optional(),
      format: z.enum(["text", "json"]).optional(),
    },
    async (args) => {
      try {
        const id = parseRecordingRef(args.recording);
        const { events, nextAfterSeq } = await client.getEvents(id, {
          types: ["network"],
          after: args.after,
          limit: args.limit ?? 200,
          q: args.search,
        });
        let filtered = events;
        if (args.status === "4xx") {
          filtered = filtered.filter((e) => typeof e.status === "number" && e.status >= 400 && e.status < 500);
        } else if (args.status === "5xx") {
          filtered = filtered.filter((e) => typeof e.status === "number" && e.status >= 500);
        } else if (args.status === "failed") {
          filtered = filtered.filter(
            (e) =>
              e.phase === "failed" ||
              (typeof e.status === "number" && e.status >= 400) ||
              Boolean((e as { graphql?: { hasErrors?: boolean } }).graphql?.hasErrors),
          );
        }
        if (args.host) filtered = filtered.filter((e) => String(e.url ?? "").includes(args.host!));
        if (args.method) {
          const m = args.method.toUpperCase();
          filtered = filtered.filter((e) => String(e.method ?? "").toUpperCase() === m);
        }
        if (args.contentType) {
          filtered = filtered.filter((e) => String(e.mimeType ?? "").includes(args.contentType!));
        }

        const bodiesMode = args.bodies ?? "errors";
        const rows = [];
        for (const e of filtered) {
          const row: Record<string, unknown> = { line: networkRow(e), seq: e.seq, t: e.t };
          const isErr =
            e.phase === "failed" ||
            (typeof e.status === "number" && e.status >= 400) ||
            Boolean((e as { graphql?: { hasErrors?: boolean } }).graphql?.hasErrors);
          if (bodiesMode === "all" || (bodiesMode === "errors" && isErr)) {
            const reqText = (e.request as { body?: { text?: string } } | undefined)?.body?.text;
            const resText = (e.response as { body?: { text?: string } } | undefined)?.body?.text;
            if (reqText) row.requestBody = String(reqText).slice(0, 4096);
            if (resText) row.responseBody = String(resText).slice(0, 4096);
          }
          rows.push(row);
        }

        if (args.format === "json") return textResult({ recordingId: id, rows, nextAfterSeq });
        const text = rows.map((r) => String(r.line)).join("\n");
        return textResult(`${text}\n\nnextAfterSeq=${nextAfterSeq ?? "null"}`);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_network_request_body",
    "Full request or response body for a network event seq.",
    {
      ...recordingArg,
      seq: z.number().int().nonnegative(),
      which: z.enum(["request", "response"]).optional(),
    },
    async ({ recording, seq, which }) => {
      try {
        const id = parseRecordingRef(recording);
        const body = await client.getEventBody(id, seq, which ?? "response");
        return textResult({ recordingId: id, seq, which: which ?? "response", body });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_user_events",
    "Plain-language action and navigation steps with timestamps.",
    {
      ...recordingArg,
      limit: z.number().int().positive().max(500).optional(),
      after: z.number().int().nonnegative().optional(),
    },
    async ({ recording, limit, after }) => {
      try {
        const id = parseRecordingRef(recording);
        const { events, nextAfterSeq } = await client.getEvents(id, {
          types: ["action", "navigation"],
          after,
          limit: limit ?? 200,
        });
        return textResult({
          recordingId: id,
          steps: events.map(actionLine),
          nextAfterSeq,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_events",
    "Merged timeline with optional type filters.",
    {
      ...recordingArg,
      types: z.array(z.string()).optional(),
      tFrom: z.number().optional(),
      tTo: z.number().optional(),
      after: z.number().int().nonnegative().optional(),
      limit: z.number().int().positive().max(500).optional(),
      search: z.string().optional(),
    },
    async ({ recording, types, tFrom, tTo, after, limit, search }) => {
      try {
        const id = parseRecordingRef(recording);
        const page = await client.getEvents(id, {
          types,
          tFrom,
          tTo,
          after,
          limit: limit ?? 200,
          q: search,
        });
        return textResult({
          recordingId: id,
          total: page.total,
          nextAfterSeq: page.nextAfterSeq,
          events: page.events,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_metadata",
    "Recording.metadata plus device/sandbox/extension info.",
    recordingArg,
    async ({ recording }) => {
      try {
        const id = parseRecordingRef(recording);
        const rec = await client.getRecording(id);
        return textResult({
          id: rec.id,
          metadata: rec.metadata ?? {},
          device: rec.device,
          sandbox: rec.sandbox,
          extension: rec.extension,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_screenshots",
    "Screenshot assets as MCP image content when available.",
    recordingArg,
    async ({ recording }) => {
      try {
        const id = parseRecordingRef(recording);
        const rec = await client.getRecording(id);
        const shots = rec.screenshots ?? [];
        if (shots.length === 0) {
          return textResult({ recordingId: id, screenshots: [], note: "No screenshots on this recording." });
        }
        const content: Array<
          | { type: "text"; text: string }
          | { type: "image"; data: string; mimeType: string }
        > = [{ type: "text", text: `screenshots=${shots.length} recordingId=${id}` }];
        for (const shot of shots.slice(0, 8)) {
          const url = shot.asset?.url;
          if (!url) continue;
          try {
            const { bytes, contentType } = await client.fetchBytes(url);
            content.push({
              type: "text",
              text: `id=${shot.id} t=${shot.t ?? "?"} label=${shot.label ?? ""}`,
            });
            content.push({
              type: "image",
              data: Buffer.from(bytes).toString("base64"),
              mimeType: contentType.includes("png")
                ? "image/png"
                : contentType.includes("jpeg") || contentType.includes("jpg")
                  ? "image/jpeg"
                  : contentType.includes("webp")
                    ? "image/webp"
                    : "image/png",
            });
          } catch (err) {
            content.push({
              type: "text",
              text: `Failed ${shot.id}: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        }
        return { content };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_frames",
    "Video frames at timestamps (needs worker POST /v1/frames). Not required for the demo.",
    {
      ...recordingArg,
      timestampsMs: z.array(z.number()).optional(),
    },
    async () =>
      errorResult(
        new Error("get_frames is not available yet — worker frame extraction lands with Track 02 extras."),
      ),
  );

  server.tool(
    "list_recordings",
    "Recent library recordings. Requires MCP_TOKEN / PANGASH_TOKEN.",
    { limit: z.number().int().positive().max(100).optional() },
    async ({ limit }) => {
      try {
        const page = await client.listRecordings(limit ?? 30);
        return textResult({
          recordings: page.recordings.map((r) => ({
            id: r.id,
            title: r.title,
            status: r.status,
            createdAt: r.createdAt,
            pageUrl: r.page?.url,
            counts: r.counts,
          })),
          nextBefore: page.nextBefore,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
