import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, ensureFixtures, startCombat, endCombats, evalActive } from "../helpers/foundry.mjs";

test.describe("TT-06: marker suppression", () => {
  test("remove-on-move hides marker until next turn", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);
    await ensureFixtures(page);
    await page.evaluate(() => game.settings.set("monks-combat-marker", "token-highlight-remove", true));
    await startCombat(page);

    expect(await evalActive(page, t => t.turnMarker?.visible ?? false)).toBe(true);

    await page.evaluate(async () => {
      const t = game.combat.combatant.token;
      await t.update({ x: t.x + 100 }, { animate: false });
    });
    await page.waitForTimeout(600);
    expect(await evalActive(page, t => t.turnMarker?.visible ?? false)).toBe(false);

    // Cycling the full round back to this combatant restores the marker.
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await game.combat.nextTurn();
    });
    await page.waitForTimeout(800);
    expect(await evalActive(page, t => t.turnMarker?.visible ?? false)).toBe(true);

    await page.evaluate(() => game.settings.set("monks-combat-marker", "token-highlight-remove", false));
    await endCombats(page);
  });

  test("defeated active combatant shows no marker", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);
    await ensureFixtures(page);
    await startCombat(page);
    await page.evaluate(async () => {
      await game.combat.combatant.update({ defeated: true });
    });
    await page.waitForTimeout(600);
    expect(await evalActive(page, t => t.turnMarker?.visible ?? false)).toBe(false);
    await page.evaluate(async () => { await game.combat.combatant.update({ defeated: false }); });
    await endCombats(page);
  });
});
