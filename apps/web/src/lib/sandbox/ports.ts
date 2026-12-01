import net from "node:net";
import { getConfig } from "../config";

async function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true));
    });
  });
}

export async function allocateCdpPort(): Promise<number> {
  const { cdpPortStart, cdpPortEnd } = getConfig();
  for (let port = cdpPortStart; port <= cdpPortEnd; port += 1) {
    if (await canListen(port)) return port;
  }
  throw new Error(`No free CDP port in range ${cdpPortStart}-${cdpPortEnd}`);
}
