import { expect, test } from "@playwright/test";

const GOLDEN = "goldenSandbox0000000001";

test.describe("@fixture viewer", () => {
  test("loads golden recording video and tabs", async ({ page }) => {
    await page.goto(`/r/${GOLDEN}`);
    await expect(page.locator("video")).toBeVisible({ timeout: 30_000 });
    // Tabs / filters — tolerate Jam polish labels
    const body = await page.locator("body").innerText();
    expect(body.toLowerCase()).toMatch(/console|network|action/);
  });
});
