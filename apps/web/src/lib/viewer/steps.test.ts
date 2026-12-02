import { describe, expect, it } from "vitest";
import type { PangashEvent } from "@pangash/schema";
import { describeSteps, stepsMarkdown } from "./steps";

const events = [
  { seq: 1, t: 0, type: "navigation", url: "https://shop.test/checkout", navigationType: "load", isMainFrame: true, initiator: "user" },
  { seq: 2, t: 400, type: "action", kind: "click", actor: "user", url: "https://shop.test/checkout", target: { selector: "button", tag: "button", text: "Place order" } },
  { seq: 3, t: 800, type: "action", kind: "input", actor: "user", url: "https://shop.test/checkout", target: { selector: "#email", tag: "input", label: "Email" }, value: { masked: true, length: 8 } },
] as PangashEvent[];

describe("steps", () => {
  it("describes navigation, clicks, and masked input", () => {
    const steps = describeSteps(events);
    expect(steps.map((step) => step.text)).toEqual([
      "Navigated to /checkout",
      "Clicked 'Place order'",
      "Typed in 'Email' (hidden)",
    ]);
    expect(stepsMarkdown(steps)).toContain("1. Navigated to /checkout");
  });
});
