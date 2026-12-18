import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

function repoRoot(start: string): string {
  let dir = path.resolve(start);
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(path.join(dir, "docker-compose.yml")) && existsSync(path.join(dir, "package.json"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(start);
}

function loadRootEnv() {
  const file = path.join(repoRoot(process.cwd()), ".env");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadRootEnv();

/** Dev-server origins allowed through a tunnel (`pangash run --share`). `*` matches one hostname label. */
function allowedDevOrigins(): string[] {
  const origins = [
    "127.0.0.1",
    "localhost",
    "*.trycloudflare.com",
    "*.ngrok-free.app",
    "*.ngrok-free.dev",
    "*.ngrok.app",
    "*.ngrok.io",
  ];
  const raw = process.env.PANGASH_PUBLIC_URL?.trim();
  if (raw) {
    try {
      origins.push(new URL(raw).hostname);
    } catch {
      /* ignore an invalid URL; the health route reports it as null too */
    }
  }
  return origins;
}

const nextConfig: NextConfig = {
  allowedDevOrigins: allowedDevOrigins(),
  transpilePackages: ["@pangash/schema", "@pangash/db", "@pangash/storage", "@pangash/mcp"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  serverExternalPackages: [
    "pg",
    "@neondatabase/serverless",
    "@aws-sdk/client-s3",
    "@aws-sdk/s3-request-presigner",
    "@modelcontextprotocol/sdk",
  ],
};

export default nextConfig;
