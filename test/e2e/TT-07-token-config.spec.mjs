import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, ensureFixtures, endCombats } from "../helpers/foundry.mjs";

test.describe("TT-07: token config scale slider", () => {
  test("slider renders in resources tab, saves, and survives re-render", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);
    await ensureFixtures(page);
    await page.evaluate(async () => {
      const token = canvas.tokens.placeables.find(t => t.name === "TT-Friendly");
      await token.document.sheet.render(true);
    });
    await page.waitForSelector('.application.token-config, [id*="TokenConfig"]');

    // Slider is in the resources tab (same tab as core's turn-marker fields).
    await page.evaluate(() => {
      const app = Object.values(foundry.applications.instances ?? {}).find?.(a => a.constructor.name === "TokenConfig")
        ?? [...foundry.applications.instances.values()].find(a => a.constructor.name.includes("TokenConfig"));
      app.changeTab("resources", "sheet");
    });
    const slider = page.locator('input[name="flags.monks-combat-marker.token-highlight-scale"]');
    await expect(slider).toHaveCount(1);

    await slider.fill("2.5");
    await slider.dispatchEvent("change");
    await page.click('.application button[type="submit"], .application button[data-action="submit"]');
    await page.waitForTimeout(500);

    const flag = await page.evaluate(() => {
      const token = canvas.tokens.placeables.find(t => t.name === "TT-Friendly");
      return token.document.getFlag("monks-combat-marker", "token-highlight-scale");
    });
    expect(Number(flag)).toBeCloseTo(2.5, 2);

    // Re-open: still exactly one slider (idempotence across renders).
    await page.evaluate(async () => {
      const token = canvas.tokens.placeables.find(t => t.name === "TT-Friendly");
      await token.document.sheet.render(true);
    });
    await page.waitForTimeout(500);
    await expect(page.locator('input[name="flags.monks-combat-marker.token-highlight-scale"]')).toHaveCount(1);

    await page.evaluate(async () => {
      const token = canvas.tokens.placeables.find(t => t.name === "TT-Friendly");
      await token.document.unsetFlag("monks-combat-marker", "token-highlight-scale");
      await token.document.sheet.close();
    });
    await endCombats(page);
  });
});
