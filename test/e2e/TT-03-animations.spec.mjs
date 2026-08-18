import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, ensureFixtures, startCombat, endCombats, evalActive } from "../helpers/foundry.mjs";

test.describe("TT-03: module animations", () => {
  test("five animations registered with expected configs", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);
    const anims = await page.evaluate(() => {
      const ids = ["mcm-none", "mcm-clockwise", "mcm-counterclockwise", "mcm-pulse", "mcm-fadein", "mcm-fadeout"];
      return Object.fromEntries(ids.map(id => [id, CONFIG.Combat.settings.getTurnMarkerAnimation(id)?.config ?? null]));
    });
    expect(anims["mcm-none"]).toEqual({ spin: 0, pulse: { speed: 0, min: 1, max: 1 } });
    expect(anims["mcm-clockwise"].spin).toBeGreaterThan(0);
    expect(anims["mcm-counterclockwise"].spin).toBeLessThan(0);
    expect(anims["mcm-pulse"].pulse.speed).toBeGreaterThan(0);
    expect(anims["mcm-fadein"].mcmFade).toBe("in");
    expect(anims["mcm-fadeout"].mcmFade).toBe("out");
  });

  test("fadeout ramps alpha and scale over time", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);
    await ensureFixtures(page);
    // Point core's world default animation at the module fadeout.
    await page.evaluate(async () => {
      const cfg = game.settings.get("core", "combatTrackerConfig");
      cfg.turnMarker = { ...cfg.turnMarker, enabled: true, animation: "mcm-fadeout" };
      await game.settings.set("core", "combatTrackerConfig", cfg);
    });
    await startCombat(page);
    // mcmPeriod for this animation is 2000ms and alpha only dips below 1 in the
    // last ~1/7 of the cycle (~285ms window). Sample finer than that window and
    // for longer than a full period so the dip is reliably captured.
    const samples = [];
    for (let i = 0; i < 25; i++) {
      samples.push(await evalActive(page, token => ({
        alpha: token.turnMarker?.alpha, scale: token.turnMarker?.scale?.x
      })));
      await page.waitForTimeout(100);
    }
    const scales = samples.map(s => s.scale);
    const alphas = samples.map(s => s.alpha);
    // Scale must actually move (ramp), and alpha must dip below 1 at some point in the cycle.
    expect(new Set(scales.map(v => v?.toFixed(3))).size).toBeGreaterThan(2);
    expect(Math.min(...alphas)).toBeLessThan(0.95);
    await page.evaluate(async () => {
      const cfg = game.settings.get("core", "combatTrackerConfig");
      cfg.turnMarker = { ...cfg.turnMarker, animation: "spin" };
      await game.settings.set("core", "combatTrackerConfig", cfg);
    });
    await endCombats(page);
  });
});
