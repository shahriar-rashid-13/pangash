#!/usr/bin/env node
/**
 * Pangash MCP server — read-only session evidence tools for Cursor.
 * No host filesystem tools. No browser control (navigate/click/type).
 */
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { apiBase, getArtifacts, getSummary, listSessions } from "./api.js";

export const PANGASH_MCP_PACKAGE = "@pangash/mcp" as const;
export const PANGASH_MCP_PHASE = 3 as const;

function textResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: "text" as const, text: `Error: ${message}` }],
    isError: true as const,
  };
}

export function createPangashMcpServer() {
  const server = new McpServer({
    name: "pangash",
    version: "0.3.0",
  });

  server.tool(
    "list_sessions",
    "List Pangash debug sessions with artifact counts (read-only).",
    {},
    async () => {
      try {
        const data = await listSessions();
        return textResult({
          apiBase: apiBase(),
          sessions: data.sessions.map((s) => ({
            id: s.id,
            title: s.title,
            status: s.status,
            targetUrl: s.targetUrl,
            createdAt: s.createdAt,
            artifacts: s.artifacts,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_console_logs",
    "Get console log artifacts for a Pangash session (read-only).",
    { session_id: z.string().describe("Pangash session id") },
    async ({ session_id }) => {
      try {
        const data = await getArtifacts(session_id);
        return textResult({ sessionId: session_id, console: data.console });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_network_log",
    "Get network request/response artifacts for a Pangash session (read-only). Secrets are redacted.",
    { session_id: z.string().describe("Pangash session id") },
    async ({ session_id }) => {
      try {
        const data = await getArtifacts(session_id);
        return textResult({ sessionId: session_id, network: data.network });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_dom_snapshot",
    "Get DOM snapshot index metadata for a Pangash session (read-only).",
    { session_id: z.string().describe("Pangash session id") },
    async ({ session_id }) => {
      try {
        const data = await getArtifacts(session_id);
        return textResult({ sessionId: session_id, dom: data.dom });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_screenshots",
    "Get screenshot metadata for a Pangash session (read-only). Returns URLs under the local Pangash API.",
    { session_id: z.string().describe("Pangash session id") },
    async ({ session_id }) => {
      try {
        const data = await getArtifacts(session_id);
        const shots = (
          data.screenshots as Array<{ id: string; label: string; ts: string; path: string }>
        ).map((shot) => ({
          ...shot,
          url: `${apiBase()}/api/sessions/${session_id}/screenshots/${shot.id}`,
        }));
        return textResult({ sessionId: session_id, screenshots: shots });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_session_summary",
    "Compact session summary for debugging: console errors and failed HTTP requests first, then counts.",
    { session_id: z.string().describe("Pangash session id") },
    async ({ session_id }) => {
      try {
        const data = await getSummary(session_id);
        return textResult(data.summary);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}

export async function startPangashMcpServer() {
  const server = createPangashMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isDirectRun =
  process.argv[1] != null && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  startPangashMcpServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
