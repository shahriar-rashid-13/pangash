import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
await mkdir(dist, { recursive: true });

await build({
  entryPoints: [path.join(root, "src/page/entry-iife.ts")],
  outfile: path.join(dist, "action-recorder.iife.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  legalComments: "none",
});

await build({
  entryPoints: [path.join(root, "src/page/entry-esm.ts")],
  outfile: path.join(dist, "action-recorder.esm.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  legalComments: "none",
});
