#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const children = [];
let stopping = false;

function waitPort(port, host = "127.0.0.1", timeoutMs = 60_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const socket = createConnection({ port, host }, () => {
        socket.end();
        resolve();
      });
      socket.on("error", () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) reject(new Error(`timeout waiting for ${host}:${port}`));
        else setTimeout(tryOnce, 400);
      });
    };
    tryOnce();
  });
}

function run(command, args, opts = {}) {
  const child = spawn(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    ...opts,
  });
  children.push(child);
  child.on("exit", (code) => {
    if (!stopping && code && code !== 0) {
      console.error(`${command} ${args.join(" ")} exited ${code}`);
    }
  });
  return child;
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log("\ndev-all: stopping children (leaving docker volumes alone)…");
  for (const child of children) {
    try {
      child.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
  setTimeout(() => process.exit(0), 500);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.log("dev-all: docker compose up -d");
await new Promise((resolve, reject) => {
  const c = spawn("docker", ["compose", "up", "-d"], { stdio: "inherit", shell: true });
  c.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`docker compose exited ${code}`))));
});

await waitPort(55432).catch(() => console.warn("Postgres 55432 not open yet — continuing"));
await waitPort(8787).catch(() => console.warn("Worker 8787 not open yet — start worker image separately if needed"));

run("npm", ["run", "dev:demo"]);
run("npm", ["run", "dev"]);

console.log(`
Pangash local stack
  web        http://localhost:3847
  demo shop  http://localhost:4010
  sandbox    http://localhost:3847/sandbox  (target http://host.docker.internal:4010)
  library    http://localhost:3847/library  (passphrase from TEAM_PASSPHRASE)
Ctrl-C stops npm children only — not docker compose down.
`);

await new Promise(() => {});
