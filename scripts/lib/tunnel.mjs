// Public HTTPS tunnel helpers for `pangash-run --share`.
// Default tool is ngrok (Cloudflare Quick Tunnel is optional fallback via --tunnel=auto|cloudflared).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { isWin, resolveCommand, sleep } from "./stack.mjs";

export const NGROK_SETUP = [
  "1. Install latest ngrok 3.5+:  https://ngrok.com/download   (or: winget install Ngrok.Ngrok)",
  "   macOS: brew install ngrok/ngrok/ngrok",
  "2. Sign up free: https://dashboard.ngrok.com/signup",
  "3. Copy your authtoken from https://dashboard.ngrok.com/get-started/your-authtoken",
  "4. Run once:  ngrok config add-authtoken <YOUR_TOKEN>",
  "5. Re-run:    pangash-run --share",
];

export const INSTALL_HINTS = [
  "ngrok (default, free account):",
  ...NGROK_SETUP.map((line) => `  ${line}`),
  "Optional fallback: cloudflared (winget install Cloudflare.cloudflared) then: pangash-run --share --tunnel=cloudflared",
];

function parseNgrokVersion(text) {
  const match = String(text).match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return 0;
  return Number(match[1]) * 1_000_000 + Number(match[2]) * 1_000 + Number(match[3]);
}

function ngrokVersionOf(file) {
  const result = spawnSync(file, ["version"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  if (result.error || result.status !== 0) return 0;
  return parseNgrokVersion(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
}

/**
 * Prefer a modern ngrok binary. WinGet often leaves an old 3.3.x on PATH that rejects
 * `version: "3"` in ngrok.yml — so we pick the newest known install, not PATH order.
 */
export function resolveNgrokBinary() {
  const candidates = [];
  if (isWin) {
    const local = process.env.LOCALAPPDATA;
    if (local) {
      candidates.push(path.join(local, "Programs", "ngrok", "ngrok.exe"));
      candidates.push(path.join(local, "Microsoft", "WinGet", "Links", "ngrok.exe"));
    }
  } else {
    candidates.push("/opt/homebrew/bin/ngrok", "/usr/local/bin/ngrok");
  }
  const which = spawnSync(isWin ? "where" : "which", ["ngrok"], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (which.status === 0) {
    for (const line of (which.stdout ?? "").split(/\r?\n/)) {
      const file = line.trim();
      if (file) candidates.push(file);
    }
  }

  let best = null;
  let bestVersion = -1;
  for (const file of candidates) {
    if (!file || !existsSync(file)) continue;
    const version = ngrokVersionOf(file);
    if (version > bestVersion) {
      best = file;
      bestVersion = version;
    }
  }
  // Config version "3" needs roughly ngrok 3.5+. Refuse known-bad WinGet 3.3.x.
  if (best && bestVersion > 0 && bestVersion < 3_005_000) {
    return null;
  }
  return best;
}

/** True when `name` runs from PATH (or a preferred install for ngrok). */
export function hasBinary(name) {
  if (name === "ngrok") return Boolean(resolveNgrokBinary());
  const resolved = resolveCommand(name, name === "ngrok" ? ["version"] : ["--version"]);
  const result = spawnSync(resolved.file, resolved.args, {
    shell: resolved.shell,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  return !result.error && result.status === 0;
}

/**
 * Resolve `--tunnel=ngrok|cloudflared|auto` to a tool name, or null when none is installed.
 * Default preference is ngrok. `auto` tries ngrok first, then cloudflared.
 */
export function pickTunnel(preference = "ngrok") {
  if (preference === "cloudflared" || preference === "ngrok") {
    return hasBinary(preference) ? preference : null;
  }
  if (hasBinary("ngrok")) return "ngrok";
  if (hasBinary("cloudflared")) return "cloudflared";
  return null;
}

/** Return the origin of an http(s) URL without a trailing slash, or null if it is not one. */
export function normalizePublicUrl(raw) {
  if (!raw) return null;
  try {
    const url = new URL(String(raw).trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

const CLOUDFLARE_URL = /https:\/\/([a-z0-9-]+)\.trycloudflare\.com/gi;

/** Pull the quick-tunnel URL out of cloudflared log text. Ignores the `api` helper host. */
export function parseCloudflaredUrl(text) {
  for (const match of text.matchAll(CLOUDFLARE_URL)) {
    if (match[1].toLowerCase() !== "api") return match[0].toLowerCase();
  }
  return null;
}

/** Mark a promise handled so a losing race branch cannot raise an unhandled rejection later. */
function guard(promise) {
  promise.catch(() => {});
  return promise;
}

function watchOutput(child, onText) {
  for (const stream of [child.stdout, child.stderr]) {
    stream?.setEncoding("utf8");
    stream?.on("data", onText);
  }
}

function exitedEarly(child, label, tail) {
  return new Promise((_, reject) => {
    child.once("exit", (code) => {
      const detail = tail().trim().split(/\r?\n/).filter(Boolean).slice(-3).join(" | ");
      reject(new Error(`${label} exited (code ${code ?? "?"}) before a public URL was ready${detail ? `: ${detail}` : ""}`));
    });
  });
}

function ngrokAuthHint(log) {
  const text = log.toLowerCase();
  if (text.includes("unknown version") && text.includes("valid versions")) {
    return [
      "Your ngrok binary is too old for the config file (needs ngrok 3.5+).",
      "Download the latest Windows build: https://ngrok.com/download",
      "Unzip to a folder on PATH (e.g. %LOCALAPPDATA%\\Programs\\ngrok), then re-run pangash-run --share.",
      "Check: ngrok version   (should be 3.5 or newer)",
    ].join("\n");
  }
  if (
    text.includes("authtoken") ||
    text.includes("err_ngrok_4018") ||
    text.includes("err_ngrok_105") ||
    text.includes("authentication failed") ||
    text.includes("invalid authtoken")
  ) {
    return [
      "ngrok needs a free account authtoken (one-time setup):",
      ...NGROK_SETUP.slice(1),
    ].join("\n");
  }
  return "";
}

export async function startCloudflared(group, localUrl, timeoutMs = 60_000) {
  const child = group.spawn("cloudflared", "cloudflared", ["tunnel", "--no-autoupdate", "--url", localUrl], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const found = new Promise((resolve) => {
    watchOutput(child, (text) => {
      log = (log + text).slice(-8000);
      const url = parseCloudflaredUrl(log);
      if (url) resolve(url);
    });
  });
  const timeout = sleep(timeoutMs).then(() => {
    throw new Error("cloudflared did not print a trycloudflare.com URL in time");
  });
  const url = await Promise.race([found, guard(exitedEarly(child, "cloudflared", () => log)), guard(timeout)]);
  return { name: "cloudflared", url, child };
}

export async function startNgrok(group, port, timeoutMs = 60_000) {
  const env = { ...process.env };
  const binary = resolveNgrokBinary();
  if (!binary) {
    throw new Error(
      [
        "No usable ngrok 3.5+ found (WinGet often installs an old 3.3.x that rejects config version 3).",
        ...NGROK_SETUP,
      ].join("\n"),
    );
  }
  console.log(`[pangash] using ngrok at ${binary}`);
  // Spawn by absolute path so PATH order cannot pick a stale WinGet binary.
  const child = group.spawn("ngrok", binary, ["http", String(port), "--log=stdout", "--log-format=logfmt"], {
    stdio: ["ignore", "pipe", "pipe"],
    env,
    shell: false,
  });
  let log = "";
  watchOutput(child, (text) => {
    log = (log + text).slice(-12_000);
  });
  const poll = (async () => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const authHint = ngrokAuthHint(log);
      if (authHint) throw new Error(authHint);
      try {
        const response = await fetch("http://127.0.0.1:4040/api/tunnels", { signal: AbortSignal.timeout(2000) });
        if (response.ok) {
          const body = await response.json();
          const tunnel = (body.tunnels ?? []).find((t) => String(t.public_url).startsWith("https://"));
          const url = normalizePublicUrl(tunnel?.public_url);
          if (url) return url;
        }
      } catch {
        /* agent API not up yet */
      }
      await sleep(500);
    }
    const hint = ngrokAuthHint(log);
    throw new Error(
      hint ||
        `ngrok did not report a public URL on http://127.0.0.1:4040 in time${log.trim() ? `\n${log.trim().split(/\r?\n/).slice(-5).join("\n")}` : ""}`,
    );
  })();
  const url = await Promise.race([guard(poll), guard(exitedEarly(child, "ngrok", () => log))]);
  return { name: "ngrok", url, child };
}

/** Short install blurb for missing-ngrok failures. */
export function missingNgrokMessage() {
  return ["ngrok is not installed (or not on PATH).", ...NGROK_SETUP].join("\n");
}
