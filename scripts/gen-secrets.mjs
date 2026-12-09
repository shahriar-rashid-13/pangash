#!/usr/bin/env node
import { randomBytes } from "node:crypto";

function secret(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

console.log("# Paste into .env only if you intend to rotate. This script never writes .env.");
console.log(`INGEST_KEY=${secret()}`);
console.log(`WORKER_SECRET=${secret()}`);
console.log(`MCP_TOKEN=${secret()}`);
console.log(`BLOB_SIGNING_SECRET=${secret()}`);
