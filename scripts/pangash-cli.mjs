#!/usr/bin/env node
// Pangash CLI: one command to run the whole local stack, optionally behind an ngrok tunnel.
//   pangash-run                 (preferred; same as pangash run)
//   pangash-run --share         opens an ngrok HTTPS URL for Copy link / Copy MCP prompt
//   pangash stop | doctor | status | help
import { createInterface } from "node:readline/promises";
import { loadEnv } from "./load-env.mjs";
import {
  DEFAULT_DATABASE_URL,
  DEMO_PORT,
  ProcessGroup,
  WEB_PORT,
  composeUp,
  dockerStatus,
  paths,
  pathExists,
  portOpen,
  recordingCount,
  repoRoot,
  runSync,
  startDemo,
  startWeb,
  waitForPostgres,
  waitHttp,
} from "./lib/stack.mjs";
import {
  INSTALL_HINTS,
  missingNgrokMessage,
  normalizePublicUrl,
  pickTunnel,
  startCloudflared,
  startNgrok,
} from "./lib/tunnel.mjs";

const USAGE = `Pangash: local-first bug recorder (free, no cloud)

Easy commands (after: npm install && npm link):
  pangash-run                  Start Postgres + sandbox worker + web app
  pangash-run --share          Same, plus an ngrok public HTTPS URL for teammates
  pangash-run --share --demo   Also start the demo shop on :${DEMO_PORT}
  pangash stop                 Stop Docker containers (keeps recordings)
  pangash doctor               Check Node, Docker, ports, ngrok
  pangash help                 Show this help

Same as pangash-run (legacy):
  pangash run […]              pangash share  (= run --share)

Options for pangash-run / run / share:
  --share                  Open a public HTTPS tunnel (ngrok by default)
  --tunnel=<tool>          ngrok (default) | auto | cloudflared
  --demo                   Also start the demo shop on http://localhost:${DEMO_PORT}
  -h, --help               Show this help

Options for stop:
  --wipe                   Also delete the Postgres volume (ALL recordings). Needs --yes or a typed confirmation.

One-time ngrok setup (for --share):
  winget install Ngrok.Ngrok
  # free account → https://dashboard.ngrok.com/get-started/your-authtoken
  ngrok config add-authtoken <YOUR_TOKEN>

Examples:
  npm install && npm link
  pangash-run
  pangash-run --share --demo
  npm run pangash-run -- --share     (no npm link needed)
`;

const BOOLEAN_FLAGS = new Set(["share", "demo", "wipe", "yes", "help"]);
const VALUE_FLAGS = new Set(["tunnel"]);

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h") {
      flags.help = true;
    } else if (arg === "-y") {
      flags.yes = true;
    } else if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const name = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).toLowerCase();
      if (BOOLEAN_FLAGS.has(name)) {
        flags[name] = eq === -1 ? true : !["false", "0", "no"].includes(arg.slice(eq + 1).toLowerCase());
      } else if (VALUE_FLAGS.has(name)) {
        flags[name] = eq === -1 ? argv[(i += 1)] : arg.slice(eq + 1);
      } else {
        return { error: `Unknown option: ${arg}` };
      }
    } else {
      positionals.push(arg);
    }
  }
  return { flags, positionals };
}

function fail(message, code = 1) {
  console.error(`\n[pangash] ${message}\n`);
  process.exit(code);
}

function step(n, total, text) {
  console.log(`\n[${n}/${total}] ${text}`);
}

function requireDocker() {
  const docker = dockerStatus();
  if (docker.state === "up") return docker;
  if (docker.state === "missing") {
    fail(
      [
        "Docker is not installed (or not on PATH).",
        "Pangash needs Docker Desktop for Postgres and the sandbox worker.",
        "  Windows:  winget install Docker.DockerDesktop",
        "  macOS:    brew install --cask docker",
        "Install it, start it, then run `pangash run` again.",
      ].join("\n"),
    );
  }
  return fail(
    [
      "Docker is installed, but the Docker engine is not running.",
      "Start Docker Desktop, wait until it says \"Engine running\", then run `pangash run` again.",
      docker.detail ? `(docker said: ${docker.detail})` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

function mustSucceed(result, what) {
  if (result.error || result.status !== 0) {
    fail(`${what} failed${result.status ? ` (exit ${result.status})` : ""}. Fix the error above and run again.`);
  }
}

async function bootstrap(total) {
  step(1, total, "Checking Docker");
  const docker = requireDocker();
  console.log(`Docker engine ${docker.version} is running.`);

  step(2, total, "Dependencies and .env");
  if (!pathExists(paths.nodeModules)) {
    console.log("node_modules missing. Running npm install...");
    mustSucceed(runSync("npm", ["install"]), "npm install");
  }
  if (!pathExists(paths.envFile)) {
    console.log(".env missing. Running first-time setup (generates INGEST_KEY, MCP_TOKEN, secrets)...");
    mustSucceed(runSync(process.execPath, ["scripts/setup.mjs"]), "setup");
  } else {
    console.log(".env found. Left unchanged.");
  }
  loadEnv();
  process.env.DATABASE_URL ||= DEFAULT_DATABASE_URL;

  step(3, total, "Starting Postgres and the sandbox worker (docker compose up -d)");
  mustSucceed(composeUp(), "docker compose up -d");
  try {
    await waitForPostgres(process.env.DATABASE_URL);
  } catch (error) {
    fail(`${error.message}\nCheck: docker compose ps   and   docker compose logs --tail 50 postgres`);
  }
  console.log("Postgres accepts connections.");

  step(4, total, "Database migrations and demo recording");
  mustSucceed(runSync(process.execPath, ["scripts/db-migrate.mjs"]), "db:migrate");
  let count = 0;
  try {
    count = await recordingCount(process.env.DATABASE_URL);
  } catch (error) {
    fail(`Could not read the recordings table: ${error.message}`);
  }
  if (count === 0) {
    console.log("No recordings yet. Seeding the golden fixture.");
    mustSucceed(runSync(process.execPath, ["scripts/db-seed.mjs"]), "db:seed");
  } else {
    console.log(`${count} recording(s) already in the database. Skipped seed.`);
  }

  step(5, total, "MCP server build");
  if (pathExists(paths.mcpBin)) {
    console.log("packages/mcp/dist/bin.js exists. Skipped build.");
  } else {
    mustSucceed(runSync("npm", ["run", "mcp:build"]), "npm run mcp:build");
  }

  step(6, total, "Chrome extension build");
  if (pathExists(paths.extensionDir)) {
    console.log("apps/extension/.output/chrome-mv3 exists. Skipped build.");
  } else {
    mustSucceed(runSync("npm", ["run", "build", "-w", "@pangash/extension"]), "extension build");
  }
}

function mcpSnippet(base, token) {
  return JSON.stringify(
    {
      mcpServers: {
        "pangash-qa": {
          url: `${base}/api/mcp`,
          headers: { Authorization: `Bearer ${token || "<MCP_TOKEN from the QA machine's .env>"}` },
        },
      },
    },
    null,
    2,
  );
}

function printBanner({ publicUrl, demo, shareRequested, tunnelName }) {
  const local = `http://localhost:${WEB_PORT}`;
  const lines = [];
  const rule = "=".repeat(72);
  lines.push("", rule, " Pangash is running", rule);
  lines.push(`  Local URL:    ${local}`);
  lines.push(`  Sandbox:      ${local}/sandbox`);
  lines.push(`  Library:      ${local}/library`);
  if (demo) lines.push(`  Demo shop:    http://localhost:${DEMO_PORT}  (sandbox target: http://host.docker.internal:${DEMO_PORT})`);
  lines.push("");
  lines.push("  Chrome extension (load unpacked at chrome://extensions, Developer mode):");
  lines.push(`    ${paths.extensionDir}`);
  lines.push(`    Options: server URL ${local}, INGEST_KEY from ${paths.envFile}`);

  if (publicUrl) {
    lines.push("", `  Public Replay URL (${tunnelName}):  ${publicUrl}`);
    lines.push(`    Replay links look like ${publicUrl}/r/<id>  (use "Copy link" in the replay)`);
    lines.push("", "  Developer Cursor MCP (add to the developer's .cursor/mcp.json):");
    for (const line of mcpSnippet(publicUrl, process.env.MCP_TOKEN).split("\n")) lines.push(`    ${line}`);
    lines.push("    The token gives read access to every recording on this machine. Share it privately.");
    lines.push("    Free ngrok may show a one-time \"Visit Site\" warning in the browser — click it once.");
    lines.push("    Library has no login; anyone with the URL can list recordings while the tunnel is up.");
  } else if (shareRequested) {
    lines.push("", "  No public URL: Pangash runs locally only.");
    lines.push("  Fix ngrok, then run `pangash-run --share` again:");
    for (const hint of INSTALL_HINTS) lines.push(`    ${hint}`);
  } else {
    lines.push("", "  Library is open (no passphrase). Share with a developer: pangash-run --share");
  }
  lines.push("", "  Ctrl+C stops the web app, demo shop and tunnel. Docker keeps running (pangash stop).", rule, "");
  console.log(lines.join("\n"));
}

async function cmdRun(flags) {
  const share = Boolean(flags.share);
  const demo = Boolean(flags.demo);
  // ngrok is the default for everyone; cloudflared remains an opt-in fallback.
  const preference = String(flags.tunnel ?? "ngrok").toLowerCase();
  if (!["auto", "cloudflared", "ngrok"].includes(preference)) {
    fail(`Unknown --tunnel value "${flags.tunnel}". Use ngrok, auto or cloudflared.`, 2);
  }

  const total = 8;
  await bootstrap(total);

  step(7, total, share ? "Opening the ngrok tunnel" : "Checking ports");
  if (await portOpen(WEB_PORT)) {
    fail(
      [
        `Port ${WEB_PORT} is already in use. Pangash may already be running.`,
        `Find the owner:  Get-NetTCPConnection -LocalPort ${WEB_PORT} | Select-Object OwningProcess   (Windows)`,
        `                 lsof -i :${WEB_PORT}   (macOS/Linux)`,
        "Stop that process, then run `pangash-run` again.",
      ].join("\n"),
    );
  }
  if (demo && (await portOpen(DEMO_PORT))) {
    fail(`Port ${DEMO_PORT} (demo shop) is already in use. Stop that process or run without --demo.`);
  }

  const group = new ProcessGroup();
  group.installSignalHandlers();

  let publicUrl = null;
  let tunnelName = "";
  if (share) {
    const tool = pickTunnel(preference);
    const manual = normalizePublicUrl(process.env.PANGASH_PUBLIC_URL);
    if (tool) {
      try {
        const tunnel =
          tool === "cloudflared"
            ? await startCloudflared(group, `http://127.0.0.1:${WEB_PORT}`)
            : await startNgrok(group, WEB_PORT);
        publicUrl = tunnel.url;
        tunnelName = tunnel.name;
        console.log(`${tunnel.name} tunnel is up: ${publicUrl}`);
        console.log("Copy link / Copy MCP prompt in the replay will use this public URL.");
      } catch (error) {
        await group.stopAll();
        fail(`Tunnel failed:\n${error.message}`);
      }
    } else if (manual) {
      publicUrl = manual;
      tunnelName = "PANGASH_PUBLIC_URL";
      console.log(`Using PANGASH_PUBLIC_URL=${manual} (manual port-forwarding).`);
    } else if (preference === "cloudflared") {
      fail("cloudflared was not found on PATH.\nInstall it, or use the default: pangash-run --share");
    } else if (preference === "auto") {
      fail(`No tunnel tool found.\n${INSTALL_HINTS.join("\n")}`);
    } else {
      fail(missingNgrokMessage());
    }
  }

  // The web app reads PANGASH_PUBLIC_URL at request time (GET /api/v1/health -> publicUrl).
  const webEnv = publicUrl ? { PANGASH_PUBLIC_URL: publicUrl } : {};

  step(8, total, "Starting the web app");
  const web = startWeb(group, webEnv);
  if (demo) startDemo(group);
  web.on("exit", (code) => {
    if (group.stopping) return;
    console.error(`\n[pangash] The web app stopped (code ${code ?? "?"}). Shutting down.`);
    void group.stopAll().then(() => process.exit(code || 1));
  });

  try {
    await waitHttp(`http://127.0.0.1:${WEB_PORT}/api/v1/health`, 180_000);
  } catch (error) {
    await group.stopAll();
    fail(`Web app did not become healthy: ${error.message}`);
  }

  printBanner({ publicUrl, demo, shareRequested: share, tunnelName });
  await new Promise(() => {});
}

async function confirmWipe(flags) {
  if (flags.yes) return true;
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("This deletes the Postgres volume and EVERY recording. Type WIPE to continue: ");
  rl.close();
  return answer.trim() === "WIPE";
}

async function cmdStop(flags) {
  requireDocker();
  if (flags.wipe) {
    if (!(await confirmWipe(flags))) {
      fail("Wipe cancelled. Nothing was deleted. Re-run with --wipe --yes to confirm.");
    }
    console.log("Stopping containers and deleting the Postgres volume...");
    mustSucceed(runSync("docker", ["compose", "down", "-v"]), "docker compose down -v");
    return;
  }
  console.log("Stopping containers (recordings are kept in the Postgres volume)...");
  mustSucceed(runSync("docker", ["compose", "down"]), "docker compose down");
  console.log("Stopped. Run `pangash-run` to start again.");
}

function delegate(script) {
  const result = runSync(process.execPath, [script]);
  process.exit(result.status ?? 1);
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) {
    console.error(`${parsed.error}\n`);
    console.error(USAGE);
    process.exit(2);
  }
  const { flags, positionals } = parsed;
  const command = (positionals[0] ?? "run").toLowerCase();

  if (flags.help || command === "help") {
    console.log(USAGE);
    return;
  }

  process.chdir(repoRoot);
  loadEnv();

  switch (command) {
    case "run":
      return cmdRun(flags);
    case "share":
      return cmdRun({ ...flags, share: true });
    case "stop":
      return cmdStop(flags);
    case "doctor":
      return delegate("scripts/doctor.mjs");
    case "status":
      return delegate("scripts/status.mjs");
    default:
      console.error(`Unknown command: ${command}\n`);
      console.error(USAGE);
      process.exit(2);
  }
}

main().catch((error) => {
  console.error(`\n[pangash] ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
