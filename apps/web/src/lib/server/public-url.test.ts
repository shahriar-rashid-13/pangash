import { describe, expect, it } from "vitest";
import { assertMcp, assertSandboxLocal, isTunneledRequest } from "./auth";
import { publicUrl, type AppEnv } from "./env";
import { HttpError } from "./errors";

const env: AppEnv = {
  ingestKey: "ingest-key-ingest-key",
  mcpToken: "mcp-token-mcp-token",
  publicWebUrl: "http://localhost:3847",
  teamPassphrase: "pangash",
  blobSigningSecret: "secret-secret-secret",
  deployMode: false,
};

function request(headers: Record<string, string> = {}) {
  return new Request("http://localhost:3847/api/mcp", { headers });
}

describe("publicUrl", () => {
  it("is null when unset or blank", () => {
    expect(publicUrl({})).toBeNull();
    expect(publicUrl({ PANGASH_PUBLIC_URL: "  " })).toBeNull();
  });

  it("returns the origin without a path or trailing slash", () => {
    expect(publicUrl({ PANGASH_PUBLIC_URL: "https://abc-def.trycloudflare.com/" })).toBe(
      "https://abc-def.trycloudflare.com",
    );
    expect(publicUrl({ PANGASH_PUBLIC_URL: "https://x.ngrok-free.app/some/path" })).toBe("https://x.ngrok-free.app");
  });

  it("rejects non-http URLs and garbage", () => {
    expect(publicUrl({ PANGASH_PUBLIC_URL: "ftp://example.com" })).toBeNull();
    expect(publicUrl({ PANGASH_PUBLIC_URL: "not a url" })).toBeNull();
  });
});

describe("assertMcp over a tunnel", () => {
  it("accepts the bearer token regardless of the Host header", () => {
    const req = request({ authorization: `Bearer ${env.mcpToken}`, host: "abc.trycloudflare.com" });
    expect(() => assertMcp(req, env)).not.toThrow();
  });

  it("returns a helpful 401 when the token is missing or wrong", () => {
    for (const req of [request(), request({ authorization: "Bearer nope" })]) {
      try {
        assertMcp(req, env);
        throw new Error("expected 401");
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).status).toBe(401);
        expect((error as HttpError).message).toContain("Authorization: Bearer");
      }
    }
  });
});

describe("sandbox guard", () => {
  it("treats plain localhost requests as local", () => {
    expect(isTunneledRequest(request({ host: "localhost:3847" }))).toBe(false);
    expect(isTunneledRequest(request({ host: "127.0.0.1:3847" }))).toBe(false);
  });

  it("ignores the loopback values Next.js fills in for local requests", () => {
    const local = request({
      host: "localhost:3847",
      "x-forwarded-host": "localhost:3847",
      "x-forwarded-for": "::ffff:127.0.0.1",
    });
    expect(isTunneledRequest(local)).toBe(false);
    expect(isTunneledRequest(request({ host: "127.0.0.1:3847", "x-forwarded-for": "::1" }))).toBe(false);
  });

  it("flags forwarded, Cloudflare or public-host requests", () => {
    expect(isTunneledRequest(request({ "x-forwarded-for": "203.0.113.5" }))).toBe(true);
    expect(isTunneledRequest(request({ host: "abc.trycloudflare.com" }))).toBe(true);
    expect(isTunneledRequest(request({ host: "localhost:3847", "x-forwarded-host": "abc.ngrok-free.app" }))).toBe(true);
    expect(isTunneledRequest(request({ host: "localhost:3847", "cf-ray": "8a1b2c3d4e5f-SIN" }))).toBe(true);
  });

  it("only blocks tunneled requests while a tunnel is active", () => {
    const remote = request({ "x-forwarded-for": "203.0.113.5" });
    expect(() => assertSandboxLocal(remote, false)).not.toThrow();
    expect(() => assertSandboxLocal(remote, true)).toThrow(HttpError);
    expect(() => assertSandboxLocal(request({ host: "localhost:3847" }), true)).not.toThrow();
  });
});
