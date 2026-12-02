import { loadEnv } from "../../../scripts/load-env.mjs";

loadEnv();
const secret = process.env.WORKER_SECRET;
const worker = "http://127.0.0.1:8787";
const web = process.env.WEB_URL ?? "http://localhost:3847";

const created = await fetch(`${worker}/v1/sessions`, {
  method: "POST",
  headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
  body: JSON.stringify({ targetUrl: "https://example.com/", title: "example.com", maxDurationSec: 20 }),
}).then(async (response) => {
  const body = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(body));
  return body;
});
await new Promise((resolve) => setTimeout(resolve, 4000));
await fetch(`${worker}/v1/sessions/${created.sessionId}/stop`, {
  method: "POST",
  headers: { authorization: `Bearer ${secret}` },
});
const deadline = Date.now() + 30_000;
let status;
while (Date.now() < deadline) {
  status = await fetch(`${worker}/v1/sessions/${created.sessionId}`, {
    headers: { authorization: `Bearer ${secret}` },
  }).then((response) => response.json());
  if (status.state === "ready" || status.state === "failed") break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
const events = await fetch(`${web}/api/v1/recordings/${created.recordingId}/events?types=navigation,network&limit=20`).then((response) => response.json());
const hosts = [...new Set(events.events.map((event) => event.url))].slice(0, 6);
console.log(status.state, created.recordingId, hosts.join(" | "));
