import net from "node:net";
import { decideTarget, type AllowRule, type EgressMode } from "./policy";

export interface EgressProxy {
  port: number;
  close: () => Promise<void>;
}

export function startEgressProxy(options: {
  mode: EgressMode;
  allowlist: readonly AllowRule[];
  resolveHost?: (host: string) => Promise<string[]>;
}): Promise<EgressProxy> {
  const resolveHost = options.resolveHost ?? defaultResolve;

  const clients = new Set<net.Socket>();
  const remotes = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    clients.add(socket);
    socket.once("close", () => clients.delete(socket));
    let buffer = Buffer.alloc(0);
    let tail: Promise<void> = Promise.resolve();
    const pump = async () => {
      while (!socket.destroyed) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) return;
        const first = buffer.subarray(0, lineEnd).toString("utf8");
        const connect = /^CONNECT\s+(\S+)\s+HTTP\/1\.[01]$/i.exec(first);
        if (connect) {
          if (headerEnd === -1) return;
          const rest = buffer.subarray(headerEnd + 4);
          buffer = Buffer.alloc(0);
          socket.off("data", onData);
          await tunnel(socket, connect[1] ?? "", rest);
          return;
        }
        if (headerEnd === -1) return;
        const head = buffer.subarray(0, headerEnd).toString("utf8");
        const length = contentLength(head);
        if (length > 32 * 1024 * 1024) {
          deny(socket, "body");
          return;
        }
        const total = headerEnd + 4 + length;
        if (buffer.length < total) return;
        const body = buffer.subarray(headerEnd + 4, total);
        buffer = buffer.subarray(total);
        const forwarded = await forwardHttp(socket, head, body);
        if (!forwarded) {
          buffer = Buffer.alloc(0);
          return;
        }
      }
    };
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      tail = tail.then(pump, pump);
    };
    socket.on("data", onData);
    socket.on("error", () => socket.destroy());
  });

  async function tunnel(client: net.Socket, authority: string, rest: Buffer) {
    const target = splitAuthority(authority);
    if (!target) return deny(client, "bad-target");
    const decision = await judge(target.host, target.port);
    if (!decision.allow || !decision.connectIp) return deny(client, decision.reason);
    const remote = trackRemote(remotes, net.connect(target.port, decision.connectIp));
    arm(remote, client);
    remote.on("connect", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (rest.length > 0) remote.write(rest);
      client.pipe(remote);
      remote.pipe(client);
    });
  }

  async function forwardHttp(client: net.Socket, head: string, body: Buffer): Promise<boolean> {
    const lines = head.split("\r\n");
    const request = /^([A-Z]+)\s+(\S+)\s+HTTP\/1\.[01]$/i.exec(lines[0] ?? "");
    if (!request) {
      deny(client, "bad-request");
      return false;
    }
    let target: URL;
    try {
      target = new URL(request[2] ?? "");
    } catch {
      deny(client, "bad-url");
      return false;
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      deny(client, "scheme");
      return false;
    }
    const port = target.port ? Number(target.port) : target.protocol === "https:" ? 443 : 80;
    const decision = await judge(target.hostname, port);
    if (!decision.allow || !decision.connectIp) {
      deny(client, decision.reason);
      return false;
    }
    const path = `${target.pathname}${target.search}` || "/";
    const headers = lines.slice(1).filter((line) => !/^(?:proxy-)?connection:/i.test(line) && !/^keep-alive:/i.test(line));
    const rebuilt = [`${request[1]} ${path} HTTP/1.1`, ...headers, "Connection: close"].join("\r\n");
    const remote = trackRemote(remotes, net.connect(port, decision.connectIp));
    arm(remote, client);
    await new Promise<void>((resolve) => {
      const finish = () => resolve();
      remote.on("connect", () => {
        remote.write(`${rebuilt}\r\n\r\n`);
        if (body.length > 0) remote.write(body);
        remote.pipe(client);
      });
      remote.on("close", finish);
      remote.on("error", finish);
    });
    if (!client.destroyed) client.end();
    return false;
  }

  async function judge(host: string, port: number) {
    const literal = host;
    let resolved: string[] = [];
    if (!normalizeLooksLikeIp(literal)) {
      try {
        resolved = await resolveHost(literal);
      } catch {
        resolved = [];
      }
    }
    return decideTarget({
      host: literal,
      port,
      resolvedIps: resolved,
      mode: options.mode,
      allowlist: options.allowlist,
    });
  }

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Egress proxy failed to bind"));
        return;
      }
      resolve({
        port: address.port,
        close: () =>
          new Promise((done) => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              done();
            };
            const drop = () => {
              for (const remote of remotes) remote.destroy();
              for (const client of clients) client.destroy();
            };
            const timer = setTimeout(() => {
              drop();
              finish();
            }, 500);
            drop();
            server.close(() => {
              clearTimeout(timer);
              drop();
              finish();
            });
          }),
      });
    });
  });
}

function trackRemote(remotes: Set<net.Socket>, remote: net.Socket): net.Socket {
  remotes.add(remote);
  remote.once("close", () => remotes.delete(remote));
  return remote;
}

function contentLength(head: string): number {
  const match = /^content-length:\s*(\d+)\s*$/im.exec(head);
  if (!match?.[1]) return 0;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : 0;
}

function arm(remote: net.Socket, client: net.Socket) {
  remote.setTimeout(1_000);
  const fail = () => {
    remote.destroy();
    if (!client.destroyed) client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
  };
  remote.on("timeout", fail);
  remote.on("error", fail);
  remote.on("connect", () => remote.setTimeout(15_000));
}

function deny(socket: net.Socket, reason: string) {
  if (!socket.destroyed) {
    socket.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nblocked:${reason}`);
  }
}

function splitAuthority(authority: string): { host: string; port: number } | null {
  if (authority.startsWith("[")) {
    const match = /^\[([^\]]+)\]:(\d+)$/.exec(authority);
    if (!match) return null;
    return { host: match[1] ?? "", port: Number(match[2]) };
  }
  const index = authority.lastIndexOf(":");
  if (index <= 0) return null;
  return { host: authority.slice(0, index), port: Number(authority.slice(index + 1)) };
}

function normalizeLooksLikeIp(host: string): boolean {
  if (host.includes(":")) return true;
  return /^[0-9.]+$/.test(host) || /^0x[0-9a-f.]+$/i.test(host);
}

async function defaultResolve(host: string): Promise<string[]> {
  const dns = await import("node:dns/promises");
  const records = await dns.lookup(host, { all: true, verbatim: true });
  return records.map((record) => record.address);
}
