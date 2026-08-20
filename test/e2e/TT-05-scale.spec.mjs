import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, ensureFixtures, startCombat, endCombats, evalActive } from "../helpers/foundry.mjs";

test.describe("TT-05: marker scale", () => {
  test("world scale and per-token flag scale the mesh", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);
    await ensureFixtures(page);
    await startCombat(page);

    const at = async () => evalActive(page, token => ({
      mesh: token.turnMarker?.mesh?.width, radius: token.externalRadius
    }));

    await page.evaluate(() => game.settings.set("monks-combat-marker", "token-highlight-scale", 1.5));
    await page.waitForTimeout(600);
    const base = await at();
    expect(base.mesh / base.radius).toBeCloseTo(3.0, 1);   // 1.5 × diameter — matches core default

    await page.evaluate(() => game.settings.set("monks-combat-marker", "token-highlight-scale", 2));
    await page.waitForTimeout(600);
    const scaled = await at();
    expect(scaled.mesh / scaled.radius).toBeCloseTo(4.0, 1);

    // Per-token flag wins over the world setting.
    await page.evaluate(async () => {
      const t = game.combat.combatant.token;
      await t.setFlag("monks-combat-marker", "token-highlight-scale", 0.5);
    });
    await page.waitForTimeout(600);
    const flagged = await at();
    expect(flagged.mesh / flagged.radius).toBeCloseTo(1.0, 1);

    await page.evaluate(async () => {
      await game.combat.combatant.token.unsetFlag("monks-combat-marker", "token-highlight-scale");
      await game.settings.set("monks-combat-marker", "token-highlight-scale", 1.5);
    });
    await endCombats(page);
  });
});
