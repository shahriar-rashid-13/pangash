// Generates the golden fixture: fixtures/golden-sandbox.recording.json + golden-sandbox.events.json
// Scenario: "Place order does nothing" — a checkout bug with a 500, a GraphQL error-in-200, a 404 image, console errors.
// Run: node make-fixtures.mjs   (video: ffmpeg -f lavfi -i testsrc=size=1280x720:rate=15 -t 42 -pix_fmt yuv420p -c:v libx264 -preset veryfast -crf 40 -g 30 -movflags +faststart fixtures/golden.mp4)
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
mkdirSync("fixtures", { recursive: true });

const T0 = Date.parse("2026-12-02T06:00:00.000Z");
const ID = "goldenSandbox0000000001"; // 24 chars
const BASE = "https://demo-shop.example.com";
let seq = 0;
const events = [];
const push = (t, e) => events.push({ seq: seq++, t, ...e });

const stack = [{ functionName: "onPlaceOrder", url: `${BASE}/assets/checkout.js`, line: 88, column: 21 }];
const net = (t, o) => push(t, { type: "network", phase: "complete", protocol: "h2", fromCache: false, ...o });
const hdr = { "content-type": "application/json" };

push(0, { type: "navigation", url: `${BASE}/cart`, title: "Cart · Demo Shop", navigationType: "load", isMainFrame: true, initiator: "user", status: 200 });
net(40, { requestId: "r1", method: "GET", url: `${BASE}/cart`, host: "demo-shop.example.com", resourceType: "document", status: 200, mimeType: "text/html", request: { headers: {} }, response: { headers: { "content-type": "text/html" } }, timing: { durationMs: 180, dnsMs: 12, connectMs: 20, tlsMs: 25, waitMs: 90, receiveMs: 30 } });
net(300, { requestId: "r2", method: "GET", url: `${BASE}/img/promo-banner.png`, host: "demo-shop.example.com", resourceType: "image", status: 404, mimeType: "text/html", request: { headers: {} }, response: { headers: { "content-type": "text/html" }, body: { sizeBytes: 0, encoding: "utf8", truncated: false, omittedReason: "binary" } }, timing: { durationMs: 60, waitMs: 50 } });
push(310, { type: "console", level: "warn", text: "Failed to load resource: the server responded with a status of 404 ()", origin: "browser", url: `${BASE}/img/promo-banner.png` });
net(900, { requestId: "r3", method: "POST", url: `${BASE}/graphql`, host: "demo-shop.example.com", resourceType: "fetch", status: 200, mimeType: "application/json", request: { headers: { ...hdr, authorization: "[redacted]" }, body: { mimeType: "application/json", sizeBytes: 96, encoding: "utf8", truncated: false, text: '{"operationName":"CartTotals","query":"query CartTotals { cart { total } }"}' } }, response: { headers: hdr, body: { mimeType: "application/json", sizeBytes: 118, encoding: "utf8", truncated: false, text: '{"data":{"cart":null},"errors":[{"message":"Cart expired"}]}' } }, timing: { durationMs: 240, waitMs: 200, receiveMs: 10 }, graphql: { operationName: "CartTotals", operationType: "query", hasErrors: true, errorMessages: ["Cart expired"] }, redactions: ["authorization"] });
push(9000, { type: "action", kind: "click", actor: "user", url: `${BASE}/cart`, target: { selector: "a[data-testid=checkout-link]", tag: "a", text: "Checkout", href: "/checkout", rect: { x: 1040, y: 120, width: 96, height: 36 } }, pointer: { x: 1088, y: 138, pageX: 1088, pageY: 138, button: 0 } });
push(9100, { type: "navigation", url: `${BASE}/checkout`, title: "Checkout · Demo Shop", navigationType: "spa", isMainFrame: true, initiator: "user" });
push(14000, { type: "action", kind: "input", actor: "user", url: `${BASE}/checkout`, target: { selector: "#email", tag: "input", id: "email", label: "Email", inputType: "email" }, value: { masked: true, length: 17, inputType: "email" } });
push(18000, { type: "action", kind: "input", actor: "user", url: `${BASE}/checkout`, target: { selector: "#coupon", tag: "input", id: "coupon", label: "Coupon code", inputType: "text" }, value: { masked: false, text: "WELCOME10", length: 9, inputType: "text" } });
push(21000, { type: "action", kind: "scroll", actor: "user", url: `${BASE}/checkout`, scroll: { x: 0, y: 420 } });
push(26000, { type: "action", kind: "click", actor: "user", url: `${BASE}/checkout`, target: { selector: "button[data-testid=place-order]", tag: "button", text: "Place order", role: "button", rect: { x: 640, y: 520, width: 160, height: 44 } }, pointer: { x: 720, y: 542, pageX: 720, pageY: 962, button: 0 } });
push(26040, { type: "console", level: "info", text: "placing order…", origin: "console-api", args: [{ kind: "string", preview: "placing order…" }] });
net(26060, { requestId: "r4", method: "POST", url: `${BASE}/api/orders?token=[redacted]`, host: "demo-shop.example.com", resourceType: "fetch", status: 500, statusText: "Internal Server Error", mimeType: "application/json", request: { headers: { ...hdr, cookie: "[redacted]" }, body: { mimeType: "application/json", sizeBytes: 74, encoding: "utf8", truncated: false, text: '{"cartId":"c_123","coupon":"WELCOME10","items":[{"sku":"SKU-1","qty":2}]}' } }, response: { headers: hdr, body: { mimeType: "application/json", sizeBytes: 88, encoding: "utf8", truncated: false, text: '{"error":"coupon_service_unavailable","message":"Upstream timeout calling coupons-svc"}' } }, timing: { durationMs: 1830, waitMs: 1800, receiveMs: 8 }, redactions: ["cookie", "query:token"] });
push(27900, { type: "console", level: "error", text: "Uncaught TypeError: Cannot read properties of undefined (reading 'id')", origin: "console-api", stack });
push(27901, { type: "error", source: "exception", name: "TypeError", message: "Cannot read properties of undefined (reading 'id')", stack, url: `${BASE}/assets/checkout.js`, line: 88, column: 21 });
push(28000, { type: "console", level: "error", text: "Order failed: coupon_service_unavailable", origin: "console-api", args: [{ kind: "string", preview: "Order failed:" }, { kind: "string", preview: "coupon_service_unavailable" }] });
push(31000, { type: "action", kind: "click", actor: "user", url: `${BASE}/checkout`, target: { selector: "button[data-testid=place-order]", tag: "button", text: "Place order", role: "button" }, pointer: { x: 720, y: 542, pageX: 720, pageY: 962, button: 0 } });
push(31000, { type: "marker", label: "Clicked again, still nothing", actor: "user" });
net(31050, { requestId: "r5", method: "POST", url: `${BASE}/api/orders?token=[redacted]`, host: "demo-shop.example.com", resourceType: "fetch", phase: "failed", request: { headers: hdr }, timing: { durationMs: 5000 }, failure: { errorText: "net::ERR_TIMED_OUT" } });
for (let i = 0; i < 20; i++) push(2000 * i + 500, { type: "resource", cpuPercent: 12 + (i % 5) * 6, memoryMb: 410 + i * 6, memoryLimitMb: 2048, pids: 38 });
net(2000, { requestId: "r6", method: "GET", url: "wss://demo-shop.example.com/live", host: "demo-shop.example.com", resourceType: "websocket", phase: "pending", request: { headers: {} }, timing: {} });
events.sort((a, b) => a.t - b.t || a.seq - b.seq);

const count = (f) => events.filter(f).length;
const recording = {
  schemaVersion: "1.0.0", id: ID, kind: "video", source: "sandbox", status: "ready",
  title: "Place order does nothing on checkout", createdAt: new Date(T0 + 45000).toISOString(),
  startedAtEpochMs: T0, endedAtEpochMs: T0 + 42000, durationMs: 42000,
  page: { url: `${BASE}/cart`, title: "Cart · Demo Shop" },
  device: { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.0.0 Safari/537.36", browser: { name: "Chrome", version: "156.0" }, os: { name: "Linux" }, viewport: { width: 1280, height: 720, dpr: 1 }, language: "en-US", timezone: "UTC", colorScheme: "light", geo: { country: "BD" } },
  sandbox: { targetUrl: `${BASE}/cart`, image: "pangash-worker:fixture", region: "local-docker", limits: { memoryMb: 2048, cpus: 2, maxDurationSec: 300 }, egressPolicy: "public-only", agentControlled: false },
  video: { segments: [{ id: "seg0", index: 0, mimeType: "video/mp4", asset: { key: "fixtures/golden.mp4" }, startOffsetMs: 0, durationMs: 42000, width: 1280, height: 720, fps: 15, hasAudio: false, sizeBytes: 0 }] },
  screenshots: [],
  counts: { console: count((e) => e.type === "console"), consoleErrors: count((e) => e.type === "console" && e.level === "error"), errors: count((e) => e.type === "error"), network: count((e) => e.type === "network"), networkFailed: count((e) => e.type === "network" && (e.phase === "failed" || (e.status ?? 0) >= 400 || e.graphql?.hasErrors)), actions: count((e) => e.type === "action"), navigations: count((e) => e.type === "navigation") },
  metadata: { appVersion: "2026.12.1", featureFlags: { newCheckout: true }, userId: "u_demo" },
  commentCount: 0,
};
writeFileSync("fixtures/golden-sandbox.recording.json", JSON.stringify(recording, null, 2));
writeFileSync("fixtures/golden-sandbox.events.json", JSON.stringify(events, null, 2));
console.log(`wrote ${events.length} events; counts`, recording.counts);

// Sample video (42 s test pattern, ~270 KB). Uses ffmpeg-static if installed (npm i -D ffmpeg-static), else ffmpeg on PATH (Windows: winget install Gyan.FFmpeg).
if (!existsSync("fixtures/golden.mp4")) {
  let ffmpeg = "ffmpeg";
  try { ffmpeg = (await import("ffmpeg-static")).default ?? ffmpeg; } catch {}
  const r = spawnSync(ffmpeg, ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=15", "-t", "42", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "40", "-g", "30", "-movflags", "+faststart", "fixtures/golden.mp4"], { stdio: "inherit" });
  console.log(r.status === 0 ? "wrote fixtures/golden.mp4" : "!! could not create golden.mp4 (install ffmpeg or `npm i -D ffmpeg-static`) — viewer work can use any short mp4 named golden.mp4");
}
