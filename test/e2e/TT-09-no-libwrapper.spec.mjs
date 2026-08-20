import { test, expect } from "@playwright/test";
import { loginGM, ensureFixtures, startCombat, endCombats, evalActive, MODULE_ID } from "../helpers/foundry.mjs";

/** Toggle core module activation flags directly (bypassing ensureModulesEnabled,
 *  which always forces lib-wrapper on) and reload if anything changed. */
async function setModuleConfig(page, { moduleEnabled, libWrapperEnabled }) {
  const changed = await page.evaluate(async ({ moduleId, moduleEnabled, libWrapperEnabled }) => {
    const cfg = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    const before = JSON.stringify(cfg);
    cfg[moduleId] = moduleEnabled;
    cfg["lib-wrapper"] = libWrapperEnabled;
    await game.settings.set("core", "moduleConfiguration", cfg);
    return JSON.stringify(cfg) !== before;
  }, { moduleId: MODULE_ID, moduleEnabled, libWrapperEnabled });
  if (changed) {
    await page.reload();
    await page.waitForFunction(() => globalThis.game?.ready === true, null, { timeout: 30_000 });
  }
}

test.describe("TT-09: no-libWrapper coverage", () => {
  test("module works via patchFunc eval fallback when lib-wrapper is disabled", async ({ page }) => {
    await loginGM(page);
    try {
      await setModuleConfig(page, { moduleEnabled: true, libWrapperEnabled: false });

      const libWrapperActive = await page.evaluate(() => game.modules.get("lib-wrapper")?.active ?? false);
      expect(libWrapperActive).toBe(false);
      const mcmActive = await page.evaluate(() => game.modules.get("monks-combat-marker")?.active ?? false);
      expect(mcmActive).toBe(true);

      await ensureFixtures(page);
      await startCombat(page);

      // (a) the active token's turnMarker exists — proves the non-libWrapper eval
      // fallback in patchFunc successfully wrapped TokenTurnMarker#draw / Token#_refreshTurnMarker.
      const hasTurnMarker = await evalActive(page, token => !!token.turnMarker);
      expect(hasTurnMarker).toBe(true);

      // (b) the module's scale is applied — proves the eval fallback wrapped
      // Token#_refreshSize too (same assertion pattern as TT-05).
      await page.evaluate(() => game.settings.set("monks-combat-marker", "token-highlight-scale", 2));
      await page.waitForTimeout(600);
      const at = await evalActive(page, token => ({
        mesh: token.turnMarker?.mesh?.width, radius: token.externalRadius
      }));
      expect(at.mesh / at.radius).toBeCloseTo(4.0, 1);

      await endCombats(page);
    } finally {
      // Cleanup must run even on assertion failure so later suite runs are unaffected.
      await page.evaluate(async () => {
        for (const c of [...game.combats]) await c.delete();
      }).catch(() => {});
      await page.evaluate(() => game.settings.set("monks-combat-marker", "token-highlight-scale", 1.5)).catch(() => {});
      await setModuleConfig(page, { moduleEnabled: true, libWrapperEnabled: true }).catch(() => {});
    }
  });
});
