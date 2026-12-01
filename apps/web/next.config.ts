import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Capture/control plane is inherently request-dynamic (Docker + SQLite).
  cacheComponents: false,
  serverExternalPackages: ["better-sqlite3", "dockerode", "chrome-remote-interface"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
