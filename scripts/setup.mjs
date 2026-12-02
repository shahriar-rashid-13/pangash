import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { repoRoot } from "./load-env.mjs";

const GENERATED = ["INGEST_KEY", "WORKER_SECRET", "MCP_TOKEN", "BLOB_SIGNING_SECRET"];

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(500);
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });
}

function fillSecrets(text) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const eq = line.indexOf("=");
      if (eq <= 0) return line;
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 1).trim();
      if (!GENERATED.includes(key)) return line;
      if (value && value !== "generate") return line;
      return `${key}=${randomBytes(32).toString("base64url")}`;
    })
    .join("\n");
}

const envPath = path.join(repoRoot, ".env");
const examplePath = path.join(repoRoot, ".env.example");
const exampleText = fillSecrets(readFileSync(examplePath, "utf8"));
if (!existsSync(envPath)) {
  writeFileSync(envPath, exampleText.endsWith("\n") ? exampleText : `${exampleText}\n`);
  console.log("Created .env with generated secrets.");
} else {
  const current = readFileSync(envPath, "utf8");
  const present = new Set();
  for (const line of current.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    present.add(trimmed.slice(0, trimmed.indexOf("=")).trim());
  }
  const missing = [];
  for (const line of exampleText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const key = trimmed.slice(0, trimmed.indexOf("=")).trim();
    if (!present.has(key)) missing.push(line);
  }
  if (missing.length === 0) {
    console.log(".env already exists. Left it unchanged.");
  } else {
    const suffix = `${current.endsWith("\n") ? "" : "\n"}# Added by npm run setup. Existing values were kept.\n${missing.join("\n")}\n`;
    writeFileSync(envPath, current + suffix);
    console.log(`Appended ${missing.length} missing keys to .env. Existing values were kept.`);
  }
}

mkdirSync(path.join(repoRoot, "data", "blobs"), { recursive: true });
console.log("data/blobs is ready.");

if (!existsSync(path.join(repoRoot, "node_modules"))) {
  console.log("Installing dependencies...");
  const install = spawnSync("npm", ["install"], { cwd: repoRoot, stdio: "inherit", shell: true });
  if (install.status !== 0) process.exit(install.status ?? 1);
} else {
  console.log("node_modules exists. Skipped npm install.");
}

if (await portOpen(55432)) {
  console.log("Postgres is reachable. Applying migrations...");
  const migrate = spawnSync("node", ["scripts/db-migrate.mjs"], { cwd: repoRoot, stdio: "inherit" });
  if (migrate.status !== 0) process.exit(migrate.status ?? 1);
} else {
  console.log("Postgres is not on port 55432. Start it, then run: npm run db:migrate");
  console.log("  docker compose up -d postgres");
}

console.log("");
console.log("Next:");
console.log("  npm run doctor");
console.log("  npm run dev:fixture");
console.log("  curl.exe http://localhost:3847/api/v1/recordings/goldenSandbox0000000001");
