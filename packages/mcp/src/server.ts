import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PangashClient, createClient, type PangashClientOptions } from "./client.js";
import { registerPangashTools } from "./tools.js";

export function createPangashMcpServer(clientOrOpts?: PangashClient | PangashClientOptions) {
  const client = clientOrOpts instanceof PangashClient ? clientOrOpts : createClient(clientOrOpts);
  const server = new McpServer({ name: "pangash", version: "0.5.0" });
  registerPangashTools(server, client);
  return { server, client };
}
