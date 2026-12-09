// Builds ready-to-paste prompts. Usage (any OS): node agent-briefs/build-paste.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const rd = (p) => readFileSync(join(here, p), "utf8").replace(/\r\n/g, "\n");
const shared = rd("_shared.md");
const schema = rd("../EVENT_SCHEMA.md");
const briefs = readdirSync(here).filter((f) => /^0[1-8]-.*\.md$/.test(f)).sort();
mkdirSync(join(here, "paste"), { recursive: true });
mkdirSync(join(here, "paste-lite"), { recursive: true });
for (const f of briefs) {
  const b = rd(f);
  let full = `${b}\n---\n\n${shared}\n---\n\n# APPENDIX A — EVENT_SCHEMA.md (the contract)\n\n${schema}`;
  if (f.startsWith("01-")) {
    full += `\n---\n\n# APPENDIX B — fixture generator (save as packages/schema/make-fixtures.mjs and run it)\n\n\`\`\`js\n${rd("../contract/make-fixtures.mjs")}\n\`\`\`\n`;
  }
  writeFileSync(join(here, "paste", f), full);
  writeFileSync(join(here, "paste-lite", f), `${b}\n---\n\n${shared}\n(The contract is committed at docs/EVENT_SCHEMA.md and packages/schema on main — read it before coding.)\n`);
  console.log(f, full.length, "bytes (full)");
}
