import { describe, expect, it } from "vitest";
import { createDb } from "./index";

describe("createDb", () => {
  it("builds a neon client without opening a connection", () => {
    const db = createDb({
      driver: "neon",
      url: "postgres://user:pass@ep-example.neon.tech/pangash",
    });
    expect(db).toBeTruthy();
    expect(typeof db.select).toBe("function");
  });

  it("rejects an unknown driver", () => {
    expect(() => createDb({ driver: "sqlite", url: "postgres://localhost/pangash" })).toThrow(
      /Unknown DB_DRIVER/,
    );
  });
});
