#!/usr/bin/env node
// Hassle-free entry: `pangash-run` and `pangash-run --share` (always the run command).
// Same as: pangash run […]
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "pangash-cli.mjs");
const child = spawn(process.execPath, [cli, "run", ...process.argv.slice(2)], {
  stdio: "inherit",
  windowsHide: true,
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
child.on("error", (error) => {
  console.error(`[pangash-run] ${error.message}`);
  process.exit(1);
});
