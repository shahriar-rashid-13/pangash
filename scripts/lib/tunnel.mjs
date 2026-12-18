// Public HTTPS tunnel helpers for `pangash run --share`.
// Supports cloudflared (quick tunnel, no account) and ngrok. Both are optional.
import { spawnSync } from "node:child_process";
import { resolveCommand, sleep } from "./stack.mjs";

export const INSTALL_HINTS = [
  "cloudflared (free, no account):  winget install Cloudflare.cloudflared   |   brew install cloudflared",
  "ngrok (free account + authtoken): winget install ngrok.ngrok              |   brew install ngrok",
];

/** True when `name` runs from PATH. */
export function hasBinary(name) {
  const resolved = resolveCommand(name, name === "ngrok" ? ["version"] : ["--version"]);
  const result = spawnSync(resolved.file, resolved.args, {
    shell: resolved.shell,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  return !result.error && result.status === 0;
}

/** Resolve `--tunnel=auto|cloudflared|ngrok` to a tool name, or null when none is installed. */
export function pickTunnel(preference = "auto") {
  if (preference === "cloudflared" || preference === "ngrok") {
    return hasBinary(preference) ? preference : null;
  }
  if (hasBinary("cloudflared")) return "cloudflared";
  if (hasBinary("ngrok")) return "ngrok";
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
  const child = group.spawn("ngrok", "ngrok", ["http", String(port), "--log=stdout"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  watchOutput(child, (text) => {
    log = (log + text).slice(-8000);
  });
  const poll = (async () => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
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
    throw new Error("ngrok did not report a public URL on http://127.0.0.1:4040 in time");
  })();
  const url = await Promise.race([guard(poll), guard(exitedEarly(child, "ngrok", () => log))]);
  return { name: "ngrok", url, child };
}
