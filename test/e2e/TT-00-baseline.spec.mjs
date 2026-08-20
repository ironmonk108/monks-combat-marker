import { test, expect } from "@playwright/test";
import { loginGM, ensureFixtures, startCombat, endCombats, evalActive, MODULE_ID } from "../helpers/foundry.mjs";

test.describe("TT-00 baseline: stock core turn marker", () => {
  test("native marker appears on the active combatant", async ({ page }) => {
    await loginGM(page);
    await ensureFixtures(page);
    await startCombat(page);

    const marker = await evalActive(page, token => ({
      exists: !!token.turnMarker,
      isChildOfToken: token.turnMarker ? token.children.includes(token.turnMarker) : false,
      hasMesh: !!token.turnMarker?.mesh,
      registered: canvas.tokens.turnMarkers.has(token)
    }));
    expect(marker.exists).toBe(true);
    expect(marker.isChildOfToken).toBe(true);
    expect(marker.hasMesh).toBe(true);
    expect(marker.registered).toBe(true);

    // The module is installed (active state may vary between test runs).
    const moduleInstalled = await page.evaluate(id => game.modules.get(id) !== undefined, MODULE_ID);
    expect(moduleInstalled).toBe(true);

    await page.screenshot({ path: "test-results/TT-00-native-marker.png" });
    await endCombats(page);
  });
});
