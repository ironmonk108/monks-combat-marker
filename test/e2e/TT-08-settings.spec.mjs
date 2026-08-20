import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled } from "../helpers/foundry.mjs";

test.describe("TT-08: settings behavior", () => {
  test("no requiresReload on marker settings; speed change re-registers animations", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);

    const reloadFlags = await page.evaluate(() => {
      const keys = ["token-highlight-picture", "token-highlight-picture-hostile",
                    "token-highlight-picture-neutral", "token-highlight-scale"];
      return keys.map(k => game.settings.settings.get(`monks-combat-marker.${k}`)?.requiresReload ?? false);
    });
    expect(reloadFlags).toEqual([false, false, false, false]);

    const spins = await page.evaluate(async () => {
      await game.settings.set("monks-combat-marker", "token-highlight-animate", 200);
      const fast = CONFIG.Combat.settings.getTurnMarkerAnimation("mcm-clockwise").config.spin;
      await game.settings.set("monks-combat-marker", "token-highlight-animate", 100);
      const normal = CONFIG.Combat.settings.getTurnMarkerAnimation("mcm-clockwise").config.spin;
      return { fast, normal };
    });
    expect(spins.fast).toBeCloseTo(spins.normal * 2, 1);
  });
});
