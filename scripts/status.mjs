#!/usr/bin/env node
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "docs", "handoffs");
if (!existsSync(dir)) {
  console.log("No docs/handoffs yet");
  process.exit(0);
}

const files = readdirSync(dir)
  .filter((f) => /^\d+-status\.md$/.test(f))
  .sort();

console.log("| Track | File | First line |");
console.log("| --- | --- | --- |");
for (const file of files) {
  const text = readFileSync(join(dir, file), "utf8");
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  console.log(`| ${file.slice(0, 2)} | ${file} | ${first.replace(/\|/g, "/")} |`);
}
