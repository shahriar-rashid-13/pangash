#!/usr/bin/env node
/**
 * Tiny buggy shop for Pangash demos (port 4010).
 * Stories: checkout POST 500 coupon_service_unavailable, TypeError at checkout.js:88,
 * 404 image, GraphQL errors-in-200, plus /clock.html for clock alignment.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.DEMO_SHOP_PORT ?? 4010);

const cartHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Cart · Demo Shop</title>
<style>body{font-family:system-ui;margin:2rem}button{font-size:1.2rem;padding:.6rem 1rem}</style>
</head><body>
<h1>Cart</h1>
<p>SKU-1 × 2 — try Place order.</p>
<img src="/img/promo-banner.png" alt="promo" width="320" height="80">
<button id="place">Place order</button>
<pre id="out"></pre>
<script src="/checkout.js"></script>
</body></html>`;

const clockHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Clock</title></head>
<body style="margin:0;height:100vh;font-family:system-ui">
<button id="go" style="font-size:32px;margin:40px">Click</button>
<pre id="log"></pre>
<script>
const log = (m) => { document.getElementById("log").textContent += m + "\\n"; console.log(m); };
document.getElementById("go").addEventListener("click", () => {
  const t = Date.now();
  log("pangash-click " + t);
  fetch("/api.json").then((r) => r.json()).then((b) => log("pangash-json " + b.ok + " " + Date.now()));
});
setTimeout(() => { throw new Error("pangash-boom"); }, 400);
</script>
</body></html>`;

const checkoutJs = `document.getElementById("place").addEventListener("click", async () => {
  const out = document.getElementById("out");
  out.textContent = "Ordering…";
  try {
    const res = await fetch("/api/orders?token=demo-secret", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer demo", cookie: "sid=demo" },
      body: JSON.stringify({ cartId: "c_123", coupon: "WELCOME10", items: [{ sku: "SKU-1", qty: 2 }] }),
    });
    const body = await res.json();
    out.textContent = JSON.stringify(body, null, 2);
    // Deliberate bug for the golden fixture story:
    const boom = null; boom.place(); // checkout.js:88 stand-in
  } catch (err) {
    console.error(err);
    out.textContent = String(err);
    throw err;
  }
});
`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const path = url.pathname;

  if (path === "/api.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, note: "clock" }));
    return;
  }

  if (path === "/api/orders" && req.method === "POST") {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        error: "coupon_service_unavailable",
        message: "Upstream timeout calling coupons-svc",
      }),
    );
    return;
  }

  if (path === "/graphql" && req.method === "POST") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        data: { cart: null },
        errors: [{ message: "Cart expired" }],
      }),
    );
    return;
  }

  if (path === "/img/promo-banner.png") {
    res.writeHead(404, { "content-type": "text/html" });
    res.end("missing");
    return;
  }

  if (path === "/checkout.js") {
    res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
    res.end(checkoutJs);
    return;
  }

  if (path === "/clock.html" || path === "/clock") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(clockHtml);
    return;
  }

  if (path === "/" || path === "/cart") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(cartHtml);
    return;
  }

  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`demo-shop http://127.0.0.1:${PORT}  (clock: /clock.html)`);
});
