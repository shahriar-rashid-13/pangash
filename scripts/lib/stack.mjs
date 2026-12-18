// Shared startup helpers for `pangash run` and `npm run dev:all`.
// Plain Node, no dependencies. Works in Windows PowerShell/CMD and POSIX shells.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import path from "node:path";
import { repoRoot } from "../load-env.mjs";

export { repoRoot };
export const isWin = process.platform === "win32";

export const WEB_PORT = 3847;
export const DEMO_PORT = 4010;
export const WORKER_PORT = 8787;
export const POSTGRES_PORT = 55432;
export const DEFAULT_DATABASE_URL = "postgres://pangash:pangash@localhost:55432/pangash";

// Commands that may be `.cmd` shims on Windows (npm, and ngrok/cloudflared installed via npm or scoop).
// Node only runs `.cmd` files through a shell.
const SHELL_ON_WINDOWS = new Set(["npm", "npx", "cloudflared", "ngrok"]);

function quote(arg) {
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

/**
 * Resolve a command for spawn/spawnSync. On Windows, `npm` is `npm.cmd`, which Node only
 * runs through a shell. We pass one command string (no args array) so Node does not warn.
 */
export function resolveCommand(command, args) {
  if (isWin && SHELL_ON_WINDOWS.has(command)) {
    return { file: [command, ...args.map(quote)].join(" "), args: [], shell: true };
  }
  return { file: command, args, shell: false };
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Run a command to completion. Returns the spawnSync result. */
export function runSync(command, args = [], opts = {}) {
  const resolved = resolveCommand(command, args);
  return spawnSync(resolved.file, resolved.args, {
    cwd: repoRoot,
    shell: resolved.shell,
    stdio: "inherit",
    ...opts,
  });
}

export function portOpen(port, host = "127.0.0.1", timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });
}

export async function waitPort(port, host = "127.0.0.1", timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(port, host)) return;
    await sleep(400);
  }
  throw new Error(`timeout waiting for ${host}:${port}`);
}

export async function waitHttp(url, timeoutMs = 120_000, isReady = (response) => response.ok) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (isReady(response)) return response;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  throw new Error(`timeout waiting for ${url}`);
}

/** Docker CLI state: "missing" (not installed), "down" (daemon unreachable) or "up". */
export function dockerStatus() {
  const result = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], {
    encoding: "utf8",
    cwd: repoRoot,
  });
  if (result.error && result.error.code === "ENOENT") return { state: "missing" };
  const version = (result.stdout ?? "").trim();
  if (result.status === 0 && version) return { state: "up", version };
  return { state: "down", detail: (result.stderr ?? "").trim().split(/\r?\n/)[0] ?? "" };
}

export function composeUp() {
  return runSync("docker", ["compose", "up", "-d"]);
}

/** Wait until Postgres answers a real query, not just until the port is open. */
export async function waitForPostgres(connectionString, timeoutMs = 90_000) {
  const { default: pg } = await import("pg");
  const start = Date.now();
  let lastError = "";
  while (Date.now() - start < timeoutMs) {
    const client = new pg.Client({ connectionString, connectionTimeoutMillis: 3000 });
    try {
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      return;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      await client.end().catch(() => {});
      await sleep(1000);
    }
  }
  throw new Error(`Postgres did not accept connections in time (${lastError})`);
}

export async function recordingCount(connectionString) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query("SELECT count(*)::int AS n FROM recordings");
    return result.rows[0]?.n ?? 0;
  } finally {
    await client.end();
  }
}

export const paths = {
  mcpBin: path.join(repoRoot, "packages", "mcp", "dist", "bin.js"),
  extensionDir: path.join(repoRoot, "apps", "extension", ".output", "chrome-mv3"),
  nodeModules: path.join(repoRoot, "node_modules"),
  envFile: path.join(repoRoot, ".env"),
};

export function pathExists(file) {
  return existsSync(file);
}

/**
 * Tracks spawned children and stops whole process trees. A plain `child.kill()` on a
 * Windows `cmd.exe` wrapper leaves `node`/`next`/`cloudflared` running, so we use
 * `taskkill /T` there and process groups on POSIX.
 */
export class ProcessGroup {
  #children = new Set();
  #stopping = false;
  #handlersInstalled = false;

  get stopping() {
    return this.#stopping;
  }

  spawn(label, command, args = [], opts = {}) {
    const resolved = resolveCommand(command, args);
    const child = spawn(resolved.file, resolved.args, {
      cwd: repoRoot,
      shell: resolved.shell,
      stdio: "inherit",
      detached: !isWin,
      windowsHide: true,
      ...opts,
    });
    child.pangashLabel = label;
    this.#children.add(child);
    child.on("exit", (code, signal) => {
      this.#children.delete(child);
      if (!this.#stopping && code !== 0 && code !== null) {
        console.error(`[pangash] ${label} exited with code ${code}`);
      } else if (!this.#stopping && signal) {
        console.error(`[pangash] ${label} stopped by ${signal}`);
      }
    });
    child.on("error", (error) => {
      this.#children.delete(child);
      console.error(`[pangash] ${label} failed to start: ${error.message}`);
    });
    return child;
  }

  #killTree(child, force) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (isWin) {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      } else {
        process.kill(-child.pid, force ? "SIGKILL" : "SIGTERM");
      }
    } catch {
      try {
        child.kill(force ? "SIGKILL" : "SIGTERM");
      } catch {
        /* already gone */
      }
    }
  }

  async stopAll(graceMs = 5000) {
    this.#stopping = true;
    const live = [...this.#children];
    for (const child of live) this.#killTree(child, false);
    const start = Date.now();
    while (Date.now() - start < graceMs && live.some((c) => c.exitCode === null && c.signalCode === null)) {
      await sleep(100);
    }
    for (const child of live) {
      if (child.exitCode === null && child.signalCode === null) this.#killTree(child, true);
    }
  }

  /** Ctrl+C / SIGTERM / console close stop every child, then exit. A second signal forces exit. */
  installSignalHandlers(onStop) {
    if (this.#handlersInstalled) return;
    this.#handlersInstalled = true;
    let signalled = false;
    const handler = async (signal) => {
      if (signalled) {
        process.exit(1);
      }
      signalled = true;
      console.log(`\n[pangash] ${signal}: stopping child processes...`);
      try {
        await onStop?.();
      } catch {
        /* keep stopping */
      }
      await this.stopAll();
      process.exit(0);
    };
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
      try {
        process.on(signal, () => void handler(signal));
      } catch {
        /* signal not supported on this platform */
      }
    }
    // Last resort for hard exits: kill whatever is left, synchronously.
    process.on("exit", () => {
      for (const child of this.#children) this.#killTree(child, true);
    });
  }
}

export function startWeb(group, env = {}) {
  return group.spawn("web", "npm", ["run", "dev"], { env: { ...process.env, ...env } });
}

export function startDemo(group) {
  return group.spawn("demo-shop", "npm", ["run", "dev:demo"]);
}
