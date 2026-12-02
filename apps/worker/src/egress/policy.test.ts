import { describe, expect, it } from "vitest";
import net from "node:net";
import { decideTarget, normalizeIp, parseAllowlist } from "./policy";
import { startEgressProxy } from "./proxy";

const allow = parseAllowlist("host.docker.internal:4010");

describe("egress policy", () => {
  it("normalizes decimal, octal, and hex loopback", () => {
    expect(normalizeIp("2130706433")).toBe("127.0.0.1");
    expect(normalizeIp("0177.0.0.1")).toBe("127.0.0.1");
    expect(normalizeIp("0x7f.0.0.1")).toBe("127.0.0.1");
  });

  it("blocks private, link-local, CGNAT, and ULA addresses unless allowlisted", () => {
    expect(decideTarget({ host: "127.0.0.1", port: 8080, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "10.1.2.3", port: 80, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "192.168.0.5", port: 80, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "172.16.0.2", port: 80, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "169.254.169.254", port: 80, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "100.64.0.1", port: 80, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "fc00::1", port: 80, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "fe80::1", port: 80, resolvedIps: [], mode: "public-only", allowlist: allow }).allow).toBe(false);
    expect(decideTarget({ host: "metadata.google.internal", port: 80, resolvedIps: ["1.2.3.4"], mode: "public-only", allowlist: allow }).allow).toBe(false);
  });

  it("rejects a DNS answer that includes a private address", () => {
    const decision = decideTarget({
      host: "rebind.example",
      port: 443,
      resolvedIps: ["1.2.3.4", "127.0.0.1"],
      mode: "public-only",
      allowlist: allow,
    });
    expect(decision.allow).toBe(false);
  });

  it("allows the demo shop and public addresses", () => {
    const shop = decideTarget({
      host: "host.docker.internal",
      port: 4010,
      resolvedIps: ["192.168.65.254"],
      mode: "public-only",
      allowlist: allow,
    });
    expect(shop).toMatchObject({ allow: true, connectIp: "192.168.65.254" });
    const web = decideTarget({
      host: "example.com",
      port: 443,
      resolvedIps: ["1.2.3.4"],
      mode: "public-only",
      allowlist: allow,
    });
    expect(web.allow).toBe(true);
    const locked = decideTarget({
      host: "example.com",
      port: 443,
      resolvedIps: ["1.2.3.4"],
      mode: "allowlist",
      allowlist: allow,
    });
    expect(locked.allow).toBe(false);
  });
});

describe("egress proxy", () => {
  it("refuses the database, metadata, and the worker itself", async () => {
    const proxy = await startEgressProxy({
      mode: "public-only",
      allowlist: allow,
      resolveHost: async (host) => (host === "host.docker.internal" ? ["172.17.0.1"] : ["1.2.3.4"]),
    });
    try {
      expect(await connectStatus(proxy.port, "host.docker.internal:55432")).toBe(403);
      expect(await connectStatus(proxy.port, "169.254.169.254:80")).toBe(403);
      expect(await connectStatus(proxy.port, "127.0.0.1:8080")).toBe(403);
      expect(await connectStatus(proxy.port, "2130706433:80")).toBe(403);
      expect(await connectStatus(proxy.port, "0177.0.0.1:80")).toBe(403);
      const shop = await connectStatus(proxy.port, "host.docker.internal:4010");
      expect(shop === 200 || shop === 502).toBe(true);
    } finally {
      await proxy.close();
    }
  });

  it("rewrites every absolute-form request and does not leak the next one", async () => {
    const hits: string[] = [];
    const origin = net.createServer((socket) => {
      let pending = Buffer.alloc(0);
      socket.on("data", (chunk) => {
        pending = Buffer.concat([pending, chunk]);
        const end = pending.indexOf("\r\n\r\n");
        if (end === -1) return;
        hits.push(pending.subarray(0, pending.indexOf("\r\n")).toString("utf8"));
        pending = Buffer.alloc(0);
        socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
      });
    });
    await new Promise<void>((resolve) => origin.listen(0, "127.0.0.1", resolve));
    const address = origin.address();
    const originPort = typeof address === "object" && address ? address.port : 0;
    const proxy = await startEgressProxy({
      mode: "public-only",
      allowlist: parseAllowlist(`example.com:${originPort}`),
      resolveHost: async () => ["127.0.0.1"],
    });
    try {
      const first = await proxyGet(proxy.port, originPort, "/");
      const second = await proxyGet(proxy.port, originPort, "/api.json");
      expect(first).toBe(200);
      expect(second).toBe(200);
      expect(hits).toEqual(["GET / HTTP/1.1", "GET /api.json HTTP/1.1"]);
    } finally {
      await proxy.close();
      origin.close();
    }
  });
});

function proxyGet(port: number, originPort: number, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1");
    let data = "";
    socket.on("connect", () => {
      socket.write(`GET http://example.com:${originPort}${path} HTTP/1.1\r\nHost: example.com:${originPort}\r\n\r\n`);
    });
    socket.on("data", (chunk) => {
      data += chunk.toString("utf8");
      const match = /^HTTP\/1\.[01]\s+(\d+)/.exec(data);
      if (match) {
        socket.end();
        resolve(Number(match[1]));
      }
    });
    socket.setTimeout(2000, () => {
      socket.destroy();
      reject(new Error(`timeout ${path}`));
    });
    socket.on("error", reject);
  });
}

function connectStatus(port: number, authority: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1");
    let data = "";
    socket.on("connect", () => {
      socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
    });
    socket.on("data", (chunk) => {
      data += chunk.toString("utf8");
      const match = /^HTTP\/1\.[01]\s+(\d+)/.exec(data);
      if (match) {
        socket.destroy();
        resolve(Number(match[1]));
      }
    });
    socket.setTimeout(2000, () => {
      socket.destroy();
      reject(new Error(`timeout ${authority}`));
    });
    socket.on("error", reject);
  });
}
