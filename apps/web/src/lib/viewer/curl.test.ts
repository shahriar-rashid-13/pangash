import { describe, expect, it } from "vitest";
import { toCurl } from "./curl";

describe("curl", () => {
  it("includes the method, a redacted header, and the body", () => {
    const command = toCurl({
      method: "POST",
      url: "https://shop.test/api?token=[redacted]",
      headers: { authorization: "[redacted]" },
      body: "{\"ok\":true}",
    });
    expect(command).toContain("-X POST");
    expect(command).toContain("authorization: [redacted]");
    expect(command).toContain("--data");
  });
});
