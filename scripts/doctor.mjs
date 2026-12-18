import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const checks = [];
function add(level, name, detail) {
  checks.push({ level, name, detail });
  const line = `[${level}] ${name}`;
  console.log(detail ? `${line}\n       ${detail}` : line);
}

function run(command, args) {
  return spawnSync(command, args, { encoding: "utf8", shell: false });
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(400);
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });
}

const major = Number(process.versions.node.split(".")[0]);
if (major >= 22) add("PASS", `Node ${process.version}`);
else add("FAIL", `Node ${process.version}`, "Install Node 22 or newer: winget install --id OpenJS.NodeJS.LTS -e");

const docker = run("docker", ["version", "--format", "{{.Server.Version}}"]);
if (docker.status === 0) add("PASS", `Docker engine ${docker.stdout.trim()}`);
else add("FAIL", "Docker engine", "Start Docker Desktop and wait until it says Engine running. Then: docker version");

const compose = run("docker", ["compose", "version"]);
if (compose.status === 0) add("PASS", compose.stdout.trim());
else add("FAIL", "Docker Compose", "Docker Desktop includes Compose v2. Update Docker Desktop if this stays missing.");

if (process.platform === "win32") {
  const wsl = run("wsl", ["--status"]);
  if (wsl.status === 0) add("PASS", "WSL responds");
  else add("WARN", "WSL status", "If Docker asks for WSL2: wsl --install (Administrator PowerShell), then reboot.");
}

async function checkPort(port, label, ours) {
  const open = await portOpen(port);
  if (!open) {
    add("PASS", `${label} port ${port} is free`);
    return false;
  }
  if (ours) {
    const ok = await ours();
    if (ok) {
      add("PASS", `${label} is already ours on port ${port}`);
      return true;
    }
  }
  add(
    "FAIL",
    `${label} port ${port} is in use`,
    `Get-NetTCPConnection -LocalPort ${port} | Select-Object OwningProcess; stop that process or change the port.`,
  );
  return true;
}

const webUp = await checkPort(3847, "Web", async () => {
  try {
    const response = await fetch("http://127.0.0.1:3847/api/v1/health");
    return response.ok;
  } catch {
    return false;
  }
});
await checkPort(8787, "Worker", async () => {
  try {
    const response = await fetch("http://127.0.0.1:8787/healthz");
    return response.ok;
  } catch {
    return false;
  }
});
const pgUp = await checkPort(55432, "Postgres", async () => {
  const ready = run("docker", ["compose", "exec", "-T", "postgres", "pg_isready", "-U", "pangash", "-d", "pangash"]);
  return ready.status === 0;
});
if (!pgUp) {
  add("WARN", "Postgres is not running", "docker compose up -d postgres");
}
await checkPort(4010, "Demo shop", async () => false);

if (docker.status === 0 && webUp) {
  const probe = run("docker", [
    "run",
    "--rm",
    "curlimages/curl:8.11.1",
    "-fsS",
    "--max-time",
    "8",
    "http://host.docker.internal:3847/api/v1/health",
  ]);
  if (probe.status === 0) add("PASS", "Container can reach the web app on host.docker.internal:3847");
  else {
    add(
      "FAIL",
      "Container cannot reach host.docker.internal:3847",
      'New-NetFirewallRule -DisplayName "Pangash web 3847 (local only)" -Direction Inbound -Protocol TCP -LocalPort 3847 -Action Allow -Profile Any -RemoteAddress 172.16.0.0/12,192.168.0.0/16,10.0.0.0/8',
    );
  }
} else if (docker.status === 0) {
  add("WARN", "Skipped container-to-host check", "Start the web app first: npm run dev");
}

const ffmpeg = run("ffmpeg", ["-version"]);
if (ffmpeg.status === 0) add("PASS", "ffmpeg is on PATH");
else add("WARN", "ffmpeg is not on PATH", "winget install --id Gyan.FFmpeg -e  (the golden mp4 is already committed)");

const ngrok = run("ngrok", ["version"]);
if (ngrok.status === 0) add("PASS", `ngrok ${(ngrok.stdout || "").trim().split(/\r?\n/)[0] || "is on PATH"}`);
else {
  add(
    "WARN",
    "ngrok is not on PATH",
    "Needed for pangash-run --share. winget install Ngrok.Ngrok  then  ngrok config add-authtoken <token from https://dashboard.ngrok.com/get-started/your-authtoken>",
  );
}

if (!existsSync(".env")) add("WARN", ".env is missing", "npm run setup");
else add("PASS", ".env exists");

const failed = checks.filter((check) => check.level === "FAIL").length;
console.log("");
console.log(failed === 0 ? "doctor: no failures" : `doctor: ${failed} failure(s)`);
process.exit(failed === 0 ? 0 : 1);
