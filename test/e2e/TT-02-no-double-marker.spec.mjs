import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, ensureFixtures, startCombat, endCombats, evalActive, MODULE_ID } from "../helpers/foundry.mjs";

test.describe("TT-02: module coexists with the native marker", () => {
  test("exactly one marker; no legacy container; api exposed", async ({ page }) => {
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    await loginGM(page);
    await ensureModulesEnabled(page);
    await ensureFixtures(page);
    await startCombat(page);

    const state = await evalActive(page, token => ({
      nativeMarker: !!token.turnMarker,
      legacySprite: !!token.combatMarker,
      legacyContainer: !!canvas.regions.combatmarkers,
      api: !!game.modules.get("monks-combat-marker").api
    }));
    expect(state.nativeMarker).toBe(true);
    expect(state.legacySprite).toBe(false);
    expect(state.legacyContainer).toBe(false);
    expect(state.api).toBe(true);
    expect(errors.filter(e => e.includes(MODULE_ID))).toEqual([]);
    await endCombats(page);
  });
});
