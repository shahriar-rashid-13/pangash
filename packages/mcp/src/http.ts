import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { PangashClient, PangashClientOptions } from "./client.js";
import { createPangashMcpServer } from "./server.js";

/** Stateless Streamable HTTP handler: new server+transport per request. */
export async function handleMcpHttpRequest(
  req: Request,
  clientOrOpts?: PangashClient | PangashClientOptions,
): Promise<Response> {
  const { server } = createPangashMcpServer(clientOrOpts);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}
