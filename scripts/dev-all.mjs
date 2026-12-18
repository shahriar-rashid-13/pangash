#!/usr/bin/env node
// `npm run dev:all`: docker compose up -d, demo shop (:4010) and web app (:3847).
// The full first-run flow (setup, migrate, seed, builds, tunnel) lives in `pangash run`.
import { loadEnv } from "./load-env.mjs";
import {
  DEMO_PORT,
  POSTGRES_PORT,
  ProcessGroup,
  WEB_PORT,
  WORKER_PORT,
  composeUp,
  startDemo,
  startWeb,
  waitPort,
} from "./lib/stack.mjs";

loadEnv();

const group = new ProcessGroup();
group.installSignalHandlers(() => console.log("dev-all: stopping children (leaving docker volumes alone)..."));

console.log("dev-all: docker compose up -d");
const compose = composeUp();
if (compose.status !== 0) {
  console.error(`docker compose exited ${compose.status ?? "with an error"}`);
  process.exit(compose.status ?? 1);
}

await waitPort(POSTGRES_PORT).catch(() => console.warn(`Postgres ${POSTGRES_PORT} not open yet — continuing`));
await waitPort(WORKER_PORT).catch(() => console.warn(`Worker ${WORKER_PORT} not open yet — start worker image separately if needed`));

startDemo(group);
startWeb(group);

console.log(`
Pangash local stack
  web        http://localhost:${WEB_PORT}
  demo shop  http://localhost:${DEMO_PORT}
  sandbox    http://localhost:${WEB_PORT}/sandbox  (target http://host.docker.internal:${DEMO_PORT})
  library    http://localhost:${WEB_PORT}/library  (passphrase from TEAM_PASSPHRASE)
Ctrl-C stops npm children only — not docker compose down.
Tip: \`pangash run\` does first-run setup and \`pangash run --share\` adds a public tunnel.
`);

await new Promise(() => {});
