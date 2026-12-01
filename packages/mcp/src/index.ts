/**
 * Pangash MCP server — Phase 0 stub.
 *
 * Phase 3 will add read-only session tools such as:
 * list_sessions, get_console_logs, get_network_log,
 * get_dom_snapshot, get_screenshots, get_session_summary.
 *
 * No MCP tools are registered in Phase 0.
 */

export const PANGASH_MCP_PACKAGE = "@pangash/mcp" as const;
export const PANGASH_MCP_PHASE = 0 as const;

export function describeMcpStub(): string {
  return `${PANGASH_MCP_PACKAGE} is a Phase ${PANGASH_MCP_PHASE} stub. Session tools ship in Phase 3.`;
}
