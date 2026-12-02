import { createServer } from "node:http";
import { loadEnv } from "../../../scripts/load-env.mjs";

loadEnv();

const page = `<!doctype html><meta charset="utf-8"><title>Clock</title>
<body style="margin:0;height:100vh">
<button id="go" style="font-size:32px;margin:40px">Click</button>
<script>
document.addEventListener("click", () => console.log("pangash-click " + Date.now()));
fetch("/api.json").then((response) => response.json()).then((body) => console.log("pangash-json " + body.ok));
setTimeout(() => { throw new Error("pangash-boom"); }, 400);
</script>`;

const hold = `<!doctype html><script>
const chunks = [];
const target = 1400 * 1024 * 1024;
let used = 0;
const timer = setInterval(() => {
  if (used >= target) {
    clearInterval(timer);
    console.log("pangash-hold");
    return;
  }
  const block = new Uint8Array(8 * 1024 * 1024);
  block.fill(1);
  chunks.push(block);
  used += block.byteLength;
}, 300);
</script>`;

const server = createServer((req, res) => {
  if (req.url === "/api.json") {
    res.setHeader("content-type", "application/json");
    res.end('{"ok":true,"note":"clock"}');
    return;
  }
  if (req.url === "/hold") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(hold);
    return;
  }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end(page);
});

await new Promise((resolve) => server.listen(4010, "0.0.0.0", resolve));
console.log("clock page http://127.0.0.1:4010");

const secret = process.env.WORKER_SECRET;
const ingest = process.env.INGEST_KEY;
const worker = "http://127.0.0.1:8787";
const web = process.env.WEB_URL ?? "http://localhost:3847";

if (process.env.SMOKE_ONLY === "memory") {
  const held = await post("/v1/sessions", {
    targetUrl: "http://host.docker.internal:4010/hold",
    title: "Memory cap",
    maxDurationSec: 90,
  });
  const memory = await waitReady(held.sessionId, 90_000);
  const memoryEvents = await fetch(`${web}/api/v1/recordings/${held.recordingId}/events?types=error&limit=20`).then((response) => response.json());
  console.log("memory", memory.state, JSON.stringify(memoryEvents.events?.map((event) => event.source)));
  server.close();
  process.exit(memory.state === "ready" ? 0 : 1);
}

const created = await post("/v1/sessions", {
  targetUrl: "http://host.docker.internal:4010/",
  title: "Clock check",
  viewport: { width: 1280, height: 720 },
  maxDurationSec: 60,
});
console.log("session", created.sessionId, created.recordingId);

const frames = await drive(created.wsUrl);
console.log("frames", frames.count, "over", frames.seconds, "s", "fps", frames.fps);

await post(`/v1/sessions/${created.sessionId}/stop`, {});
const status = await waitReady(created.sessionId);
console.log("status", status.state, status.error ?? "");

const recording = await fetch(`${web}/api/v1/recordings/${created.recordingId}`).then((response) => response.json());
const events = await fetch(`${web}/api/v1/recordings/${created.recordingId}/events?limit=2000`).then((response) => response.json());
const types = [...new Set(events.events.map((event) => event.type))].sort();
console.log("types", types.join(","));
console.log("video", Boolean(recording.video?.segments?.length), "shots", recording.screenshots?.length ?? 0);
const click = events.events.find((event) => event.type === "action" && event.kind === "click");
const json = events.events.find((event) => event.type === "network" && String(event.url).includes("/api.json"));
const boom = events.events.find((event) => event.type === "error");
console.log("json body", json?.response?.body?.text, "timing", JSON.stringify(json?.timing ?? {}));
console.log("error", boom?.source, boom?.message);
const logged = events.events.find((event) => event.type === "console" && String(event.text).includes("pangash-click"));
if (click && logged) {
  const stamped = Number(String(logged.text).split(" ").at(-1));
  const skew = stamped - (recording.startedAtEpochMs + logged.t);
  console.log("click t", click.t, "console t", logged.t, "delta", logged.t - click.t, "console skew ms", skew);
} else {
  console.log("missing click or console", Boolean(click), Boolean(logged));
}

const limited = await post("/v1/sessions", {
  targetUrl: "http://host.docker.internal:4010/",
  title: "Time cap",
  maxDurationSec: 3,
});
const cap = await waitReady(limited.sessionId, 40_000);
const capEvents = await fetch(`${web}/api/v1/recordings/${limited.recordingId}/events?types=error&limit=20`).then((response) => response.json());
console.log("cap", cap.state, JSON.stringify(capEvents.events?.map((event) => event.source)));

const held = await post("/v1/sessions", {
  targetUrl: "http://host.docker.internal:4010/hold",
  title: "Memory cap",
  maxDurationSec: 90,
});
const memory = await waitReady(held.sessionId, 90_000);
const memoryEvents = await fetch(`${web}/api/v1/recordings/${held.recordingId}/events?types=error&limit=20`).then((response) => response.json());
console.log("memory", memory.state, JSON.stringify(memoryEvents.events?.map((event) => event.source)));
server.close();

function post(path, body) {
  return fetch(`${worker}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then(async (response) => {
    const payload = await response.json();
    if (!response.ok) throw new Error(`${response.status} ${JSON.stringify(payload)}`);
    return payload;
  });
}

function drive(wsUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const started = Date.now();
    let count = 0;
    const timer = setTimeout(() => finish(), 8000);
    socket.onmessage = (event) => {
      if (typeof event.data !== "string") count += 1;
    };
    socket.onopen = () => {
      setTimeout(() => {
        socket.send(JSON.stringify({ type: "mouse", kind: "down", x: 80, y: 60, button: 0, clickCount: 1 }));
        socket.send(JSON.stringify({ type: "mouse", kind: "up", x: 80, y: 60, button: 0 }));
        socket.send(JSON.stringify({ type: "marker", label: "Flag moment" }));
      }, 1500);
    };
    socket.onerror = () => reject(new Error("websocket failed"));
    function finish() {
      clearTimeout(timer);
      const seconds = (Date.now() - started) / 1000;
      socket.close();
      resolve({ count, seconds: Number(seconds.toFixed(1)), fps: Number((count / seconds).toFixed(1)) });
    }
  });
}

async function waitReady(id, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await fetch(`${worker}/v1/sessions/${id}`, { headers: { authorization: `Bearer ${secret}` } });
    const body = await response.json();
    if (body.state === "ready" || body.state === "failed") return body;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`session ${id} did not finish`);
}

void ingest;
