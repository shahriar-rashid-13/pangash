import assert from "node:assert/strict";
import { test } from "node:test";
import { recordableReason } from "../lib/policy.ts";

test("allows a normal page", () => {
  assert.equal(recordableReason("https://example.com/path", "http://localhost:3847"), null);
});

test("refuses chrome pages, the web store, and the viewer", () => {
  assert.match(recordableReason("chrome://extensions", "http://localhost:3847") || "", /chrome/);
  assert.match(recordableReason("https://chromewebstore.google.com/detail/x", "http://localhost:3847") || "", /Web Store/);
  assert.match(recordableReason("http://localhost:3847/r/abc", "http://localhost:3847") || "", /viewer/);
});
