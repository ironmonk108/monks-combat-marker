import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, ensureFixtures, startCombat, endCombats } from "../helpers/foundry.mjs";

async function markerSrcOf(page, tokenName) {
  return page.evaluate(async (name) => {
    const token = canvas.tokens.placeables.find(t => t.name === name);
    // Advance combat until this token is active. A brief pause between calls avoids
    // a race where game.combat reads transiently null mid round/turn-advance socket
    // round-trip on rapid back-to-back nextTurn() calls (observed on Foundry v14).
    while (game.combat?.combatant?.token?.object !== token) {
      await game.combat.nextTurn();
      await new Promise(r => setTimeout(r, 250));
    }
    await new Promise(r => setTimeout(r, 800));   // let the marker redraw
    return token.turnMarker?.mesh?.texture?.baseTexture?.resource?.src ?? null;
  }, tokenName);
}

test.describe("TT-04: per-disposition images and legacy flags", () => {
  test("marker image follows disposition settings and legacy token flag", async ({ page }) => {
    await loginGM(page);
    await ensureModulesEnabled(page);
    await ensureFixtures(page);
    await page.evaluate(async () => {
      await game.settings.set("monks-combat-marker", "token-highlight-picture", "modules/monks-combat-marker/markers/marker02.webp");
      await game.settings.set("monks-combat-marker", "token-highlight-picture-hostile", "modules/monks-combat-marker/markers/marker01.webp");
      await game.settings.set("monks-combat-marker", "token-highlight-picture-neutral", "modules/monks-combat-marker/markers/marker05.webp");
      // Legacy per-token flag on the neutral token overrides its disposition default.
      const neutral = canvas.tokens.placeables.find(t => t.name === "TT-Neutral");
      await neutral.document.setFlag("monks-combat-marker", "token-highlight", "modules/monks-combat-marker/markers/marker03.webp");
    });
    await startCombat(page);

    expect(await markerSrcOf(page, "TT-Friendly")).toContain("marker02.webp");
    expect(await markerSrcOf(page, "TT-Hostile")).toContain("marker01.webp");
    expect(await markerSrcOf(page, "TT-Neutral")).toContain("marker03.webp");

    // Core CUSTOM mode outranks everything from the module.
    const customSrc = await page.evaluate(async () => {
      const hostile = canvas.tokens.placeables.find(t => t.name === "TT-Hostile");
      await hostile.document.update({ turnMarker: {
        mode: CONST.TOKEN_TURN_MARKER_MODES.CUSTOM,
        src: "modules/monks-combat-marker/markers/marker04.webp"
      }});
      return true;
    });
    expect(customSrc).toBe(true);
    expect(await markerSrcOf(page, "TT-Hostile")).toContain("marker04.webp");

    await page.evaluate(async () => {
      const hostile = canvas.tokens.placeables.find(t => t.name === "TT-Hostile");
      await hostile.document.update({ "turnMarker.mode": CONST.TOKEN_TURN_MARKER_MODES.DEFAULT, "turnMarker.src": "" });
      const neutral = canvas.tokens.placeables.find(t => t.name === "TT-Neutral");
      await neutral.document.unsetFlag("monks-combat-marker", "token-highlight");
    });
    await endCombats(page);
  });
});
