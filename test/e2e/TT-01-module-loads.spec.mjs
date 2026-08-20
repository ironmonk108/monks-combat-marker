import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, MODULE_ID } from "../helpers/foundry.mjs";

test.describe("TT-01: module activates cleanly on v13", () => {
  test("module is active, compatible, and throws no load errors", async ({ page }) => {
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("console", msg => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await loginGM(page);
    await ensureModulesEnabled(page);

    const mod = await page.evaluate(id => {
      const m = game.modules.get(id);
      return { active: m?.active, version: m?.version,
               minimum: m?.compatibility?.minimum, verified: m?.compatibility?.verified };
    }, MODULE_ID);
    expect(mod.active).toBe(true);
    expect(mod.version).toBe("13.01");
    expect(mod.minimum).toBe("13");
    expect(mod.verified).toBe("14");

    const moduleErrors = errors.filter(e => e.includes("monks-combat-marker"));
    expect(moduleErrors).toEqual([]);
  });
});
