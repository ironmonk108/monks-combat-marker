# Foundry v13/v14 Compatibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Monk's Combat Marker fully functional on Foundry VTT v13 and v14 by rebuilding it as an extension of core's native turn-marker system.

**Architecture:** Core's `TokenTurnMarker` renders and manages the marker; the module registers five custom animations and wraps four core methods (config resolution, animate, size refresh, marker refresh) to add per-disposition images/animations, marker scale, fade animations, and remove-on-move. Roughly half the current module code is deleted.

**Tech Stack:** Vanilla JS ES modules (Foundry client APIs), libWrapper (optional dependency), Playwright for e2e tests against a live Foundry v13 server.

**Spec:** `docs/superpowers/specs/2026-08-18-foundry-v13-v14-compat-design.md`

## Global Constraints

- Target Foundry v13 (13.351) and v14 (14.365) with ONE code path — no version guards (patched core files verified byte-identical between v13/v14).
- No deprecated globals: use `foundry.canvas.placeables.Token`, `foundry.canvas.placeables.tokens.TokenTurnMarker`, `foundry.data.CombatConfiguration`, `foundry.canvas.loadTexture`, `foundry.applications.apps.FilePicker.implementation`. Never bare `getProperty`/`mergeObject` (hard-removed in v14).
- No jQuery in any new/rewritten UI code (AppV2 hooks pass `HTMLElement`).
- lib-wrapper stays an OPTIONAL dependency; every patch must work through the eval fallback too, except where noted (getter wrap uses `Object.defineProperty` directly).
- All module setting keys and token flag keys keep their existing names — no user data migration.
- `module.json` compatibility: `{"minimum": "13", "verified": "14"}`, version `13.01`.
- Test env: Foundry v13 at `/Users/danbularzik/FoundryVTT/FoundryVTT-Node-13.351`, data at `/Users/danbularzik/FoundryVTT/Data`, node binary `/opt/homebrew/opt/node@22/bin/node`. The harness uses **port 30013** and must NEVER touch port 30000 (the user's own server) nor stop any process it did not start.
- **NEVER install into, launch, or modify `~/FoundryVTT-14` without explicit user go-ahead in that session** (another process may be using it). Reading its files is fine.
- Test fixtures are prefixed `TT-`.
- Work on branch `foundry-v13-v14`. Commit after every task.
- Release rule (repo policy): every release gets an annotated git tag named exactly after the release, on the release commit, pushed to origin.

## File Structure

- `module.json` — modify: compatibility, version, URLs, drop legacy keys.
- `monks-combat-marker.js` — heavy modification: delete the sprite/ticker pipeline; add animation registration + four core wraps + slim hooks. Stays a single file (matches upstream style; eases the upstream PR).
- `settings.js` — modify: drop `requiresReload` where live refresh works; add onChange refresh.
- `package.json` — create (dev only): Playwright dependency + test script.
- `playwright.config.mjs` — create: single project, workers 1, baseURL `http://localhost:30013`.
- `test/helpers/foundry.mjs` — create: server lifecycle, world bootstrap, login, fixtures.
- `test/global-setup.mjs` — create: symlink module, ensure world, start server.
- `test/e2e/TT-00-baseline.spec.mjs` … `test/e2e/TT-08-settings.spec.mjs` — create: one spec file per feature task.
- `.gitignore` — create: `node_modules/`, `test/.auth/`, `test-results/`.
- `CHANGELOG.md`, `README.md` — modify in the docs task.

---

### Task 1: Playwright harness bootstrap + baseline spec

**Files:**
- Create: `package.json`, `playwright.config.mjs`, `.gitignore`, `test/helpers/foundry.mjs`, `test/global-setup.mjs`, `test/e2e/TT-00-baseline.spec.mjs`

**Interfaces:**
- Produces: `test/helpers/foundry.mjs` exporting `BASE_URL` (string), `loginGM(page): Promise<void>`, `ensureFixtures(page): Promise<void>`, `startCombat(page): Promise<void>`, `endCombats(page): Promise<void>`, `evalActive(page, fn): Promise<any>` (evaluate against the active combatant's token). All later specs consume these.

- [ ] **Step 1: Create `package.json`, `.gitignore`, and `playwright.config.mjs`**

`package.json`:
```json
{
  "name": "monks-combat-marker-dev",
  "private": true,
  "type": "module",
  "scripts": { "test": "playwright test" },
  "devDependencies": { "@playwright/test": "^1.48.0" }
}
```

`.gitignore`:
```
node_modules/
test-results/
playwright-report/
test/.auth/
.DS_Store
```

`playwright.config.mjs`:
```js
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  globalSetup: "./test/global-setup.mjs",
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: process.env.FOUNDRY_URL ?? "http://localhost:30013",
    screenshot: "only-on-failure",
    viewport: { width: 1600, height: 1000 }
  }
});
```

- [ ] **Step 2: Write `test/helpers/foundry.mjs`**

```js
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const BASE_URL = process.env.FOUNDRY_URL ?? "http://localhost:30013";
export const PORT = new URL(BASE_URL).port;
export const WORLD_ID = "mcm-test";
export const MODULE_ID = "monks-combat-marker";

export const FOUNDRY_APP = process.env.FOUNDRY_APP
  ?? "/Users/danbularzik/FoundryVTT/FoundryVTT-Node-13.351";
export const FOUNDRY_DATA = process.env.FOUNDRY_DATA
  ?? "/Users/danbularzik/FoundryVTT/Data";
export const FOUNDRY_NODE = process.env.FOUNDRY_NODE
  ?? "/opt/homebrew/opt/node@22/bin/node";
const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const PID_FILE = path.join(FOUNDRY_DATA, ".pid-mcm-test");

export async function serverStatus() {
  try {
    const res = await fetch(`${BASE_URL}/api/status`, { signal: AbortSignal.timeout(3000) });
    return await res.json();
  } catch { return null; }
}

/** Kill only a server WE started (recorded in PID_FILE). Never touches port 30000. */
export function stopOwnServer() {
  if (!fs.existsSync(PID_FILE)) return;
  const pid = Number(fs.readFileSync(PID_FILE, "utf8").trim());
  if (pid) { try { process.kill(pid); } catch { /* already gone */ } }
  fs.rmSync(PID_FILE, { force: true });
}

export function ensureModuleSymlink() {
  const link = path.join(FOUNDRY_DATA, "Data", "modules", MODULE_ID);
  const st = fs.lstatSync(link, { throwIfNoEntry: false });
  if (st && !st.isSymbolicLink()) {
    throw new Error(`${link} exists and is not a symlink — refusing to replace it.`);
  }
  if (st) fs.unlinkSync(link);
  fs.symlinkSync(REPO_ROOT, link);
}

export function ensureWorld() {
  const worldDir = path.join(FOUNDRY_DATA, "Data", "worlds", WORLD_ID);
  if (fs.existsSync(worldDir)) return;
  fs.mkdirSync(worldDir, { recursive: true });
  fs.writeFileSync(path.join(worldDir, "world.json"), JSON.stringify({
    id: WORLD_ID,
    title: "MCM Test",
    system: "dnd5e",
    coreVersion: "13.351",
    systemVersion: "5.3.3",
    compatibility: { minimum: "13", verified: "13.351" },
    description: "Dedicated world for the Monk's Combat Marker Playwright harness.",
    version: "1.0.0"
  }, null, 2));
}

export async function ensureServer() {
  let status = await serverStatus();
  if (status?.active && status.world === WORLD_ID) return;
  if (status) {
    // Something else answers on OUR port. Only recycle it if we own it.
    if (!fs.existsSync(PID_FILE)) {
      throw new Error(`Port ${PORT} is occupied by a server this harness did not start. Aborting.`);
    }
    stopOwnServer();
    await new Promise(r => setTimeout(r, 2000));
  }
  const log = fs.openSync(path.join(FOUNDRY_DATA, "Logs", "mcm-test.log"), "a");
  const child = spawn(FOUNDRY_NODE,
    ["main.js", `--dataPath=${FOUNDRY_DATA}`, `--port=${PORT}`, `--world=${WORLD_ID}`],
    { cwd: FOUNDRY_APP, detached: true, stdio: ["ignore", log, log] });
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));
  for (let i = 0; i < 45; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const s = await serverStatus();
    if (s?.active && s.world === WORLD_ID) return;
  }
  throw new Error(`Foundry did not come up with world "${WORLD_ID}" on ${BASE_URL}`);
}

export async function loginGM(page) {
  await page.goto(`${BASE_URL}/join`);
  await page.waitForSelector('select[name="userid"]');
  await page.selectOption('select[name="userid"]', { label: "Gamemaster" });
  await page.click('button[name="join"]');
  await page.waitForFunction(() => globalThis.game?.ready === true, null, { timeout: 30_000 });
}

/** Enable lib-wrapper + the module, reloading if that changed anything. */
export async function ensureModulesEnabled(page) {
  const changed = await page.evaluate(async (moduleId) => {
    const cfg = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    if (cfg[moduleId] && cfg["lib-wrapper"]) return false;
    cfg[moduleId] = true;
    cfg["lib-wrapper"] = true;
    await game.settings.set("core", "moduleConfiguration", cfg);
    return true;
  }, MODULE_ID);
  if (changed) {
    await page.reload();
    await page.waitForFunction(() => globalThis.game?.ready === true, null, { timeout: 30_000 });
  }
}

/** Create TT-Scene with three TT- tokens (friendly/hostile/neutral) once. */
export async function ensureFixtures(page) {
  await page.evaluate(async () => {
    let scene = game.scenes.getName("TT-Scene");
    if (!scene) {
      scene = await getDocumentClass("Scene").create({
        name: "TT-Scene", width: 2000, height: 1500,
        grid: { size: 100 }, backgroundColor: "#333333",
        tokenVision: false, fog: { exploration: false }
      });
    }
    if (!scene.active) await scene.activate();
    const dispositions = [
      { name: "TT-Friendly", disposition: 1, x: 300 },
      { name: "TT-Hostile", disposition: -1, x: 600 },
      { name: "TT-Neutral", disposition: 0, x: 900 }
    ];
    for (const d of dispositions) {
      let actor = game.actors.getName(d.name);
      if (!actor) actor = await getDocumentClass("Actor").create({ name: d.name, type: "npc" });
      if (!scene.tokens.find(t => t.name === d.name)) {
        await scene.createEmbeddedDocuments("Token", [{
          name: d.name, actorId: actor.id, x: d.x, y: 400,
          disposition: d.disposition, displayName: CONST.TOKEN_DISPLAY_MODES.ALWAYS
        }]);
      }
    }
  });
  await page.waitForFunction(() => canvas?.ready === true);
}

export async function endCombats(page) {
  await page.evaluate(async () => {
    for (const c of [...game.combats]) await c.delete();
  });
}

/** Start a combat with the three TT- tokens; first turn goes to TT-Friendly. */
export async function startCombat(page) {
  await page.evaluate(async () => {
    for (const c of [...game.combats]) await c.delete();
    const tokens = canvas.tokens.placeables
      .filter(t => t.name.startsWith("TT-"))
      .sort((a, b) => a.name.localeCompare(b.name));  // Friendly, Hostile, Neutral
    const combat = await getDocumentClass("Combat").create({ scene: canvas.scene.id });
    await combat.createEmbeddedDocuments("Combatant", tokens.map((t, i) => ({
      tokenId: t.id, actorId: t.document.actorId, initiative: 30 - (i * 10)
    })));
    await combat.startCombat();
  });
  // Marker draw is async; give it a beat.
  await page.waitForTimeout(1000);
}

/** Evaluate fn against the active combatant's Token placeable. */
export async function evalActive(page, fn) {
  return page.evaluate(
    fnText => {
      const token = game.combat?.combatant?.token?.object;
      return (0, eval)(`(${fnText})`)(token);
    },
    fn.toString()
  );
}
```

- [ ] **Step 3: Write `test/global-setup.mjs`**

```js
import { ensureModuleSymlink, ensureWorld, ensureServer } from "./helpers/foundry.mjs";

export default async function globalSetup() {
  ensureModuleSymlink();
  ensureWorld();
  await ensureServer();
}
```

- [ ] **Step 4: Write the baseline spec `test/e2e/TT-00-baseline.spec.mjs`**

This asserts stock v13 behavior (core native turn marker) works in the harness, with the module NOT yet enabled. It's the control the later specs build on.

```js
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

    // The module is installed but must not yet be active in this world.
    const active = await page.evaluate(id => game.modules.get(id)?.active ?? false, MODULE_ID);
    expect(active).toBe(false);

    await page.screenshot({ path: "test-results/TT-00-native-marker.png" });
    await endCombats(page);
  });
});
```

- [ ] **Step 5: Install dependencies and run the spec**

Run: `cd /Users/danbularzik/Claude/Projects/monks-combat-marker && npm install && npx playwright install chromium && npm test -- test/e2e/TT-00-baseline.spec.mjs`
Expected: PASS. (First run boots the freshly created `mcm-test` world — allow the 45s startup loop. If the world fails validation, inspect `~/FoundryVTT/Data/Logs/mcm-test.log` and adjust `world.json` — e.g. `systemVersion` must match the installed dnd5e.)

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json playwright.config.mjs .gitignore test/
git commit -m "test: add Playwright harness with dedicated v13 world and baseline spec"
```

---

### Task 2: module.json for v13/v14 + patchFunc module-id fix

**Files:**
- Modify: `module.json`, `monks-combat-marker.js:31-47`
- Test: `test/e2e/TT-01-module-loads.spec.mjs`

**Interfaces:**
- Produces: `patchFunc(prop, func, type)` registering under `"monks-combat-marker"`; module manifest declaring v13/v14.

- [ ] **Step 1: Write the failing spec `test/e2e/TT-01-module-loads.spec.mjs`**

```js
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-01-module-loads.spec.mjs`
Expected: FAIL — `mod.version` is `"12.01"` / `minimum` is `"12"` (Foundry may also refuse to activate a v12-only module without a compatibility confirmation).

- [ ] **Step 3: Update `module.json`**

Change/remove these keys (leave title, description, authors, languages, esmodules untouched):

```json
{
  "version": "13.01",
  "url": "https://github.com/bularzik/monks-combat-marker",
  "download": "https://github.com/bularzik/monks-combat-marker/releases/download/13.01/module.zip",
  "manifest": "https://github.com/bularzik/monks-combat-marker/releases/latest/download/module.json",
  "bugs": "https://github.com/bularzik/monks-combat-marker/issues",
  "id": "monks-combat-marker",
  "compatibility": { "minimum": "13", "verified": "14" },
  "relationships": { "recommends": [{ "id": "lib-wrapper", "type": "module" }] },
  "flags": { "allowBugReporter": true }
}
```

Delete the legacy keys `name`, `minimumCoreVersion`, `compatibleCoreVersion`.

- [ ] **Step 4: Fix the libWrapper module id in `patchFunc`**

In `monks-combat-marker.js`, the line inside `patchFunc`:

```js
            libWrapper.register("monks-enhanced-journal", prop, func, type);
```

becomes:

```js
            libWrapper.register("monks-combat-marker", prop, func, type);
```

- [ ] **Step 5: Run the spec to verify it passes**

Run: `npm test -- test/e2e/TT-01-module-loads.spec.mjs`
Expected: PASS. (The v12-era code paths still run under v13 deprecation shims at this point — deprecation *warnings* are fine, console *errors* are not.)

- [ ] **Step 6: Commit**

```bash
git add module.json monks-combat-marker.js test/e2e/TT-01-module-loads.spec.mjs
git commit -m "feat: declare Foundry v13/v14 compatibility; fix libWrapper module id"
```

---

### Task 3: Strip the legacy rendering pipeline

**Files:**
- Modify: `monks-combat-marker.js` (large deletion)
- Test: `test/e2e/TT-02-no-double-marker.spec.mjs`

**Interfaces:**
- Consumes: harness helpers from Task 1.
- Produces: `game.modules.get("monks-combat-marker").api === MonksCombatMarker` (set in `ready()`); `MonksCombatMarker.isDefeated(token): boolean` retained; class no longer owns any PIXI objects.

- [ ] **Step 1: Write the failing spec `test/e2e/TT-02-no-double-marker.spec.mjs`**

```js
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-02-no-double-marker.spec.mjs`
Expected: FAIL — `legacySprite` and `legacyContainer` are both true (double marker on screen).

- [ ] **Step 3: Delete the legacy pipeline from `monks-combat-marker.js`**

Delete entirely:
- In `init()`: both `patchFunc("Token.prototype._onDragStart", ...)` and `patchFunc("Token.prototype._onDragEnd", ...)` blocks (core handles drag visibility now). `init()` keeps only `registerSettings()` for now.
- Static methods: `toggleTurnMarker`, `clearTurnMarker`, `removeTurnMarker`, `animateMarkers`, `tokenHighlightScale`, `tokenHighlightAnimation` (scale/animation resolution returns in Tasks 5–6 in new form), and the `markerCache` static.
- Hooks (whole `Hooks.on(...)` blocks at the bottom of the file): `updateCombatant`, `deleteCombatant`, `createCombatant`, `updateToken`, `refreshToken`, `sightRefresh`, `canvasReady`, `deleteCombat`, `updateCombat`, `renderTokenConfig`, `destroyToken`, `drawRegionLayer`.

Keep: the log/debug helpers, `i18n`, `setting`, `patchFunc`, `_setting` cache + `ready()` + the `updateSetting` hook, `transferSettings`, `isDefeated`, and the `init`/`ready` hook registrations.

- [ ] **Step 4: Expose the API handle in `ready()`**

Add as the first line of `static async ready()`:

```js
        game.modules.get("monks-combat-marker").api = MonksCombatMarker;
```

- [ ] **Step 5: Run the spec to verify it passes; run TT-00/01 for no regression**

Run: `npm test -- test/e2e/TT-00-baseline.spec.mjs test/e2e/TT-01-module-loads.spec.mjs test/e2e/TT-02-no-double-marker.spec.mjs`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add monks-combat-marker.js test/e2e/TT-02-no-double-marker.spec.mjs
git commit -m "refactor!: remove legacy marker rendering pipeline in favor of core turn markers"
```

---

### Task 4: Register the five module animations + animate wrapper for fades

**Files:**
- Modify: `monks-combat-marker.js`
- Test: `test/e2e/TT-03-animations.spec.mjs`

**Interfaces:**
- Consumes: `patchFunc`, `setting`.
- Produces: `MonksCombatMarker.registerAnimations(cfg)` (called on the `initializeCombatConfiguration` hook and on speed-setting changes); animation ids `"mcm-none"`, `"mcm-clockwise"`, `"mcm-counterclockwise"`, `"mcm-pulse"`, `"mcm-fadein"`, `"mcm-fadeout"` in `CONFIG.Combat.settings`; `MonksCombatMarker.LEGACY_ANIMATION_MAP` (`{none: "mcm-none", clockwise: "mcm-clockwise", counterclockwise: "mcm-counterclockwise", pulse: "mcm-pulse", fadein: "mcm-fadein", fadeout: "mcm-fadeout"}`) consumed by Task 5's config resolution.

- [ ] **Step 1: Write the failing spec `test/e2e/TT-03-animations.spec.mjs`**

```js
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
    const samples = [];
    for (let i = 0; i < 6; i++) {
      samples.push(await evalActive(page, token => ({
        alpha: token.turnMarker?.alpha, scale: token.turnMarker?.scale?.x
      })));
      await page.waitForTimeout(400);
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-03-animations.spec.mjs`
Expected: FAIL — all animation lookups return null.

- [ ] **Step 3: Implement registration + the animate wrapper**

Add to `MonksCombatMarker` (the speed formulas reproduce the v12 look: legacy interval 100 ≈ one rotation per ~10.5s ≈ 5.7 rpm):

```js
    static LEGACY_ANIMATION_MAP = {
        none: "mcm-none",
        clockwise: "mcm-clockwise",
        counterclockwise: "mcm-counterclockwise",
        pulse: "mcm-pulse",
        fadein: "mcm-fadein",
        fadeout: "mcm-fadeout"
    };

    static registerAnimations(combatSettings) {
        const interval = setting("token-highlight-animate");
        const spin = interval * 0.0573;      // legacy interval -> revolutions per minute
        const pulseSpeed = interval * 0.3;   // legacy interval -> pulses per minute
        const noPulse = { speed: 0, min: 1, max: 1 };
        const anims = {
            "mcm-none": { label: "MonksCombatMarker.animation.none", config: { spin: 0, pulse: { ...noPulse } } },
            "mcm-clockwise": { label: "MonksCombatMarker.animation.clockwise", config: { spin, pulse: { ...noPulse } } },
            "mcm-counterclockwise": { label: "MonksCombatMarker.animation.counterclockwise", config: { spin: -spin, pulse: { ...noPulse } } },
            "mcm-pulse": { label: "MonksCombatMarker.animation.pulse", config: { spin: 0, pulse: { speed: pulseSpeed, min: 0.85, max: 1.15 } } },
            "mcm-fadein": { label: "MonksCombatMarker.animation.fadein", config: { spin: 0, pulse: { ...noPulse }, mcmFade: "in", mcmPeriod: Math.max(60000 / Math.max(pulseSpeed, 1), 500) } },
            "mcm-fadeout": { label: "MonksCombatMarker.animation.fadeout", config: { spin: 0, pulse: { ...noPulse }, mcmFade: "out", mcmPeriod: Math.max(60000 / Math.max(pulseSpeed, 1), 500) } }
        };
        for (const [id, data] of Object.entries(anims))
            combatSettings.addTurnMarkerAnimation(id, { id, ...data });
    }
```

Register the hook (top level, next to the other `Hooks.on` calls):

```js
Hooks.on("initializeCombatConfiguration", (combatSettings) => {
    MonksCombatMarker.registerAnimations(combatSettings);
});
```

Add the animate wrapper in `init()` (after `registerSettings()`):

```js
        patchFunc("foundry.canvas.placeables.tokens.TokenTurnMarker.prototype.animate", function (wrapped, ...args) {
            wrapped.call(this, ...args);
            const fade = this.animation?.mcmFade;
            if (!fade) return;
            const period = this.animation.mcmPeriod ?? 4000;
            const p = (canvas.app.ticker.lastTime % period) / period;   // 0..1 cycle progress
            if (fade === "out") {
                // Grow from nothing to 7/6 size; fade alpha out over the last sixth.
                const s = p * (7 / 6);
                this.scale.set(s);
                this.alpha = s <= 1 ? 1 : Math.max(1 - ((s - 1) * 6), 0);
            } else {
                // Appear faded-in at full size, then shrink to nothing.
                const s = 1 - p;
                this.scale.set(s);
                this.alpha = s > (5 / 6) ? (1 - s) * 6 : 1;
            }
        });
```

Note: `this.animation` is the merged config core built in `TokenTurnMarker#draw` — unknown keys like `mcmFade`/`mcmPeriod` survive `foundry.utils.mergeObject` and reach the wrapper. Third-party/core animations lack `mcmFade`, so the wrapper is a no-op for them.

- [ ] **Step 4: Run the spec to verify it passes**

Run: `npm test -- test/e2e/TT-03-animations.spec.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add monks-combat-marker.js test/e2e/TT-03-animations.spec.mjs
git commit -m "feat: register module animations with core registry; add fade animations via animate wrapper"
```

---

### Task 5: Per-disposition defaults and legacy flags (draw-config injection)

**Files:**
- Modify: `monks-combat-marker.js`
- Test: `test/e2e/TT-04-disposition-config.spec.mjs`

**Interfaces:**
- Consumes: `MonksCombatMarker.LEGACY_ANIMATION_MAP` (Task 4), `patchFunc`, `setting`.
- Produces: `MonksCombatMarker.effectiveDefaults(base, tokenDoc): {src, animation, ...}` — the resolution-order function Tasks 6–8 and their specs rely on; a `_drawingToken` static used only between the draw wrapper and the getter wrap.

- [ ] **Step 1: Write the failing spec `test/e2e/TT-04-disposition-config.spec.mjs`**

```js
import { test, expect } from "@playwright/test";
import { loginGM, ensureModulesEnabled, ensureFixtures, startCombat, endCombats } from "../helpers/foundry.mjs";

async function markerSrcOf(page, tokenName) {
  return page.evaluate(async (name) => {
    const token = canvas.tokens.placeables.find(t => t.name === name);
    // Advance combat until this token is active.
    while (game.combat.combatant?.token?.object !== token) await game.combat.nextTurn();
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-04-disposition-config.spec.mjs`
Expected: FAIL — all three tokens show the core world-default marker (module settings ignored).

- [ ] **Step 3: Implement the config injection**

Add to `MonksCombatMarker`:

```js
    static _drawingToken = null;

    /** Spec resolution order: core CUSTOM > legacy module flags > module per-disposition settings > core world settings. */
    static effectiveDefaults(base, tokenDoc) {
        if (tokenDoc.turnMarker?.mode === CONST.TOKEN_TURN_MARKER_MODES.CUSTOM) return base;
        const bydispo = (friendly, hostile, neutral) =>
            tokenDoc.disposition === 1 ? friendly : tokenDoc.disposition === -1 ? hostile : neutral;
        const flagSrc = tokenDoc.getFlag("monks-combat-marker", "token-highlight");
        const flagAnim = tokenDoc.getFlag("monks-combat-marker", "token-combat-animation");
        const src = flagSrc
            || bydispo(setting("token-highlight-picture"), setting("token-highlight-picture-hostile"), setting("token-highlight-picture-neutral"))
            || base.src;
        const legacyAnim = flagAnim
            || bydispo(setting("token-combat-animation"), setting("token-combat-animation-hostile"), setting("token-combat-animation-neutral"));
        const animation = MonksCombatMarker.LEGACY_ANIMATION_MAP[legacyAnim] ?? legacyAnim ?? base.animation;
        return { ...base, src, animation };
    }

    static injectConfigGetter() {
        const proto = foundry.data.CombatConfiguration.prototype;
        const desc = Object.getOwnPropertyDescriptor(proto, "turnMarker");
        const original = desc.get;
        Object.defineProperty(proto, "turnMarker", {
            ...desc,
            get() {
                const base = original.call(this);
                const token = MonksCombatMarker._drawingToken;
                if (!token) return base;
                try { return MonksCombatMarker.effectiveDefaults(base, token.document); }
                catch (err) { error(err); return base; }
            }
        });
    }
```

In `init()`, call `MonksCombatMarker.injectConfigGetter();` and add the draw wrapper:

```js
        patchFunc("foundry.canvas.placeables.tokens.TokenTurnMarker.prototype.draw", async function (wrapped, ...args) {
            // Config resolution inside draw() is synchronous (before its first await),
            // so setting the context here and clearing in finally is safe even with
            // concurrent draws — see spec "Getter-wrapping subtlety" risk.
            MonksCombatMarker._drawingToken = this.token;
            try { return await wrapped.call(this, ...args); }
            finally { MonksCombatMarker._drawingToken = null; }
        });
```

Note on old png→webp handling: `toggleTurnMarker` used to rewrite legacy `markerNN.png` paths to `.webp`. Preserve that inside `effectiveDefaults` — after computing `src`, add:

```js
        let resolvedSrc = src;
        if (resolvedSrc?.startsWith("modules/monks-combat-marker/markers/marker") && resolvedSrc.endsWith("png"))
            resolvedSrc = resolvedSrc.substring(0, resolvedSrc.length - 3) + "webp";
        return { ...base, src: resolvedSrc, animation };
```

(Replace the earlier `return` with this block.)

- [ ] **Step 4: Run the spec to verify it passes; re-run TT-03**

Run: `npm test -- test/e2e/TT-03-animations.spec.mjs test/e2e/TT-04-disposition-config.spec.mjs`
Expected: PASS. (TT-03 must still pass: with no module image settings changed and DEFAULT mode, `base.src` flows through.)

- [ ] **Step 5: Commit**

```bash
git add monks-combat-marker.js test/e2e/TT-04-disposition-config.spec.mjs
git commit -m "feat: per-disposition marker images/animations and legacy flag support via config injection"
```

---

### Task 6: Marker scale wrapper

**Files:**
- Modify: `monks-combat-marker.js`
- Test: `test/e2e/TT-05-scale.spec.mjs`

**Interfaces:**
- Consumes: `patchFunc`, `setting`.
- Produces: `MonksCombatMarker.effectiveScale(tokenDoc): number` (also used by Task 8's slider default).

- [ ] **Step 1: Write the failing spec `test/e2e/TT-05-scale.spec.mjs`**

```js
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
```

(No dependency on Task 9: the `_refreshSize` wrapper reads settings at refresh time, and this task's own `updateToken`/`updateSetting` hook additions trigger the refresh.)

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-05-scale.spec.mjs`
Expected: FAIL — mesh/radius stays 3.0 (core hardcoded 150%) regardless of settings.

- [ ] **Step 3: Implement scale**

Add to `MonksCombatMarker`:

```js
    static effectiveScale(tokenDoc) {
        let scale = tokenDoc.getFlag("monks-combat-marker", "token-highlight-scale")
            || setting("token-highlight-scale") || 1.5;
        if (tokenDoc.texture.scaleX < 1) scale *= tokenDoc.texture.scaleX;   // parity with v12 behavior
        return scale;
    }
```

In `init()`:

```js
        patchFunc("foundry.canvas.placeables.Token.prototype._refreshSize", function (wrapped, ...args) {
            wrapped.call(this, ...args);
            if (this.turnMarker?.mesh) {
                const scale = MonksCombatMarker.effectiveScale(this.document);
                this.turnMarker.mesh.width = this.turnMarker.mesh.height = this.externalRadius * 2 * scale;
            }
        });
```

Add a slim `updateToken` hook (top level) so scale changes take effect live — this hook grows in Task 7:

```js
Hooks.on("updateToken", (document, data, options, userId) => {
    const token = document.object;
    if (!token) return;
    if (foundry.utils.hasProperty(data, "flags.monks-combat-marker"))
        token.renderFlags.set({ refreshSize: true, refreshTurnMarker: true });
});
```

And extend the existing `updateSetting` hook body (which currently just syncs `_setting`) with:

```js
        if (canvas?.ready) {
            for (const t of canvas.tokens.placeables) {
                if (t.turnMarker) t.renderFlags.set({ refreshSize: true, refreshTurnMarker: true });
            }
        }
```

- [ ] **Step 4: Run the spec to verify it passes**

Run: `npm test -- test/e2e/TT-05-scale.spec.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add monks-combat-marker.js test/e2e/TT-05-scale.spec.mjs
git commit -m "feat: honor world and per-token marker scale via _refreshSize wrapper"
```

---

### Task 7: Remove-on-move and defeated hiding

**Files:**
- Modify: `monks-combat-marker.js`
- Test: `test/e2e/TT-06-suppression.spec.mjs`

**Interfaces:**
- Consumes: `MonksCombatMarker.isDefeated(token)` (retained in Task 3), `patchFunc`.
- Produces: `MonksCombatMarker.suppressed: Set<string>` (token ids hidden until next turn).

- [ ] **Step 1: Write the failing spec `test/e2e/TT-06-suppression.spec.mjs`**

```js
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-06-suppression.spec.mjs`
Expected: FAIL — marker stays visible after movement and when defeated.

- [ ] **Step 3: Implement suppression**

Add `static suppressed = new Set();` to `MonksCombatMarker`. In `init()`:

```js
        patchFunc("foundry.canvas.placeables.Token.prototype._refreshTurnMarker", function (wrapped, ...args) {
            wrapped.call(this, ...args);
            if (!this.turnMarker) return;
            const hide = MonksCombatMarker.suppressed.has(this.id) || MonksCombatMarker.isDefeated(this);
            this.turnMarker.visible = !hide;
        });
```

Extend the Task 6 `updateToken` hook with movement handling (final hook body):

```js
Hooks.on("updateToken", (document, data, options, userId) => {
    const token = document.object;
    if (!token) return;
    if (foundry.utils.hasProperty(data, "flags.monks-combat-marker"))
        token.renderFlags.set({ refreshSize: true, refreshTurnMarker: true });
    if (setting("token-highlight-remove") && (data.x !== undefined || data.y !== undefined)) {
        MonksCombatMarker.suppressed.add(token.id);
        token.renderFlags.set({ refreshTurnMarker: true });
    }
});
```

Add turn-change clearing and defeated refresh (top level):

```js
Hooks.on("updateCombat", (combat, delta) => {
    if (("turn" in delta) || ("round" in delta)) {
        MonksCombatMarker.suppressed.clear();
        // Core already refreshes old/new combatants; refresh any token we hid.
        for (const t of canvas.tokens?.placeables ?? []) {
            if (t.turnMarker) t.renderFlags.set({ refreshTurnMarker: true });
        }
    }
});

Hooks.on("updateCombatant", (combatant, data, options, userId) => {
    if (("defeated" in data) && combatant.token?.object)
        combatant.token.object.renderFlags.set({ refreshTurnMarker: true });
});

Hooks.on("deleteCombat", () => MonksCombatMarker.suppressed.clear());
```

- [ ] **Step 4: Run the spec to verify it passes; re-run TT-02 through TT-05**

Run: `npm test`
Expected: all specs PASS.

- [ ] **Step 5: Commit**

```bash
git add monks-combat-marker.js test/e2e/TT-06-suppression.spec.mjs
git commit -m "feat: remove-on-move suppression and defeated-token hiding on core markers"
```

---

### Task 8: Token Config scale slider (Resources tab)

**Files:**
- Modify: `monks-combat-marker.js`
- Test: `test/e2e/TT-07-token-config.spec.mjs`

**Interfaces:**
- Consumes: `MonksCombatMarker.effectiveScale` (Task 6), `i18n`.
- Produces: an idempotent `renderTokenConfig` hook injecting `input[name="flags.monks-combat-marker.token-highlight-scale"]`.

- [ ] **Step 1: Write the failing spec `test/e2e/TT-07-token-config.spec.mjs`**

```js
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-07-token-config.spec.mjs`
Expected: FAIL — slider count 0.

- [ ] **Step 3: Implement the injection (plain DOM, idempotent)**

Top level in `monks-combat-marker.js`:

```js
Hooks.on("renderTokenConfig", (app, element) => {
    if (!game.user.isGM) return;
    // AppV2 re-fires this hook on partial re-renders; bail if already injected.
    if (element.querySelector('input[name="flags.monks-combat-marker.token-highlight-scale"]')) return;
    const anchor = element.querySelector('.tab[data-tab="resources"] [name="turnMarker.mode"]')?.closest("fieldset");
    if (!anchor) return;

    const value = app.token?.getFlag("monks-combat-marker", "token-highlight-scale")
        ?? setting("token-highlight-scale") ?? 1.5;
    const group = document.createElement("div");
    group.classList.add("form-group");
    group.innerHTML = `
        <label>${i18n("MonksCombatMarker.token-highlight-scale.name")}</label>
        <div class="form-fields">
            <input type="range" name="flags.monks-combat-marker.token-highlight-scale"
                   min="0.2" max="3" step="0.05" value="${value}">
            <span class="range-value">${value}</span>
        </div>`;
    group.querySelector("input").addEventListener("input", ev => {
        group.querySelector(".range-value").textContent = ev.currentTarget.value;
    });
    anchor.appendChild(group);
});
```

- [ ] **Step 4: Run the spec to verify it passes**

Run: `npm test -- test/e2e/TT-07-token-config.spec.mjs`
Expected: PASS. If the tab-switch selector in the spec proves brittle against the real DOM, fix the SPEC's `changeTab` lookup (the app instance registry is `foundry.applications.instances`, a Map) — not the implementation.

- [ ] **Step 5: Commit**

```bash
git add monks-combat-marker.js test/e2e/TT-07-token-config.spec.mjs
git commit -m "feat: inject marker scale slider into TokenConfig resources tab (AppV2, no jQuery)"
```

---

### Task 9: Settings polish — live refresh, MLD transfer guard

**Files:**
- Modify: `settings.js`, `monks-combat-marker.js` (transferSettings)
- Test: `test/e2e/TT-08-settings.spec.mjs`

**Interfaces:**
- Consumes: `MonksCombatMarker.registerAnimations` (Task 4).
- Produces: settings without `requiresReload`; animation-speed changes re-register animations live.

- [ ] **Step 1: Write the failing spec `test/e2e/TT-08-settings.spec.mjs`**

```js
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- test/e2e/TT-08-settings.spec.mjs`
Expected: FAIL — `requiresReload` flags are true, and spin doesn't change with the speed setting.

- [ ] **Step 3: Implement**

In `settings.js`: delete every `requiresReload: true` line (settings `token-highlight-picture`, `token-highlight-picture-hostile`, `token-highlight-picture-neutral`, `token-highlight-scale`).

In `monks-combat-marker.js`, extend the existing `updateSetting` hook: after the `_setting` sync and the render-flag refresh from Task 6, add:

```js
        if (key === "token-highlight-animate")
            MonksCombatMarker.registerAnimations(CONFIG.Combat.settings);
```

(Registration overwrites the Map entries; markers pick up new configs on their next `draw()`, which the render-flag refresh triggers.)

In `transferSettings`, harden `setSetting` against missing MLD settings (from upstream PR #20's one good idea):

```js
        let setSetting = async function (name) {
            const markerSetting = game.settings.settings.get(`monks-combat-marker.${name}`);
            if (!markerSetting) return;
            if (!game.settings.storage.get("world")?.getSetting?.(`monks-little-details.${name}`)) return;
            const oldChange = markerSetting.onChange;
            markerSetting.onChange = null;
            let value = swapFilename(game.settings.get("monks-little-details", name), name);
            await game.settings.set("monks-combat-marker", name, value);
            markerSetting.onChange = oldChange;
        }
```

- [ ] **Step 4: Run the spec to verify it passes; full suite**

Run: `npm test`
Expected: all TT-00 … TT-08 PASS.

- [ ] **Step 5: Commit**

```bash
git add settings.js monks-combat-marker.js test/e2e/TT-08-settings.spec.mjs
git commit -m "feat: live settings refresh without reload; guard MLD settings transfer"
```

---

### Task 10: Docs and full verification pass

**Files:**
- Modify: `CHANGELOG.md`, `README.md`

- [ ] **Step 1: Prepend to `CHANGELOG.md`**

```markdown
## v13.01

Foundry v13 and v14 compatibility. The module has been rebuilt on top of Foundry's native turn-marker system (added in v13):

- Core now renders and positions the marker; the module extends it with per-disposition marker images and animations, marker scale, fade in/out animations, and remove-marker-on-move.
- All existing world settings and per-token flags keep working. Per-token marker *image/animation* overrides are now configured through Foundry's own Turn Marker fields (Token Config → Resources); legacy module flags remain honored.
- The module's five animations (clockwise, counterclockwise, pulse, fade in, fade out) are registered with core and can also be selected in Foundry's combat tracker settings.
- Fixed a bug where libWrapper patches were registered under the wrong module id.
- Foundry v12 is no longer supported by this release; use 12.01 for v12.
```

- [ ] **Step 2: Update `README.md`**

Add a "Foundry v13/v14" section after the opening description stating: requires Foundry v13+; built on core turn markers; where per-token configuration moved (Token Config → Resources tab); lib-wrapper recommended.

- [ ] **Step 3: Run the full suite one more time and capture screenshots**

Run: `npm test`
Expected: all PASS. Screenshots land in `test-results/` for visual review — check `TT-00-native-marker.png` plus failure screenshots (none expected).

- [ ] **Step 4: Commit**

```bash
git add CHANGELOG.md README.md
git commit -m "docs: changelog and readme for 13.01 native turn-marker rebuild"
```

---

### Task 11: Delivery — fork, release 13.01, upstream PR

**NOTE:** This task has two explicit user checkpoints. Do not skip them.

- [ ] **Step 1: Create the fork and push**

```bash
cd /Users/danbularzik/Claude/Projects/monks-combat-marker
gh repo fork ironmonk108/monks-combat-marker --clone=false
git remote add fork https://github.com/bularzik/monks-combat-marker.git 2>/dev/null || true
git push fork foundry-v13-v14
```

(If the authenticated account's fork lands under a different owner name, use that owner for the remote URL and the module.json URLs — verify with `gh repo view --json owner`.)

- [ ] **Step 2: USER CHECKPOINT — v14 validation**

Ask the user whether the `~/FoundryVTT-14` environment is free. If yes: symlink the module into `/Users/danbularzik/FoundryVTT-14/Data/Data/modules/monks-combat-marker`, run the suite with env overrides:

```bash
FOUNDRY_URL=http://localhost:30014 \
FOUNDRY_APP=/Users/danbularzik/FoundryVTT-14/FoundryVTT-Node-14.365 \
FOUNDRY_DATA=/Users/danbularzik/FoundryVTT-14/Data \
FOUNDRY_NODE=/opt/homebrew/bin/node \
npm test
```

(The harness creates its own `mcm-test` world there too — `ensureWorld` writes `coreVersion: "13.351"`/dnd5e `5.3.3`, which v14 will prompt to migrate; if world validation rejects it, parameterize those two fields via `FOUNDRY_CORE_VERSION`/`FOUNDRY_SYSTEM_VERSION` env vars in `ensureWorld` and pass the v14 install's values.) If the user says the env is busy, note it in the release and proceed — v14 confidence rests on the byte-identical core files plus v13 results, per the spec.

- [ ] **Step 3: Build the release artifacts and cut the release**

```bash
cd /Users/danbularzik/Claude/Projects/monks-combat-marker
zip -r /tmp/module.zip module.json monks-combat-marker.js settings.js CHANGELOG.md README.md LICENSE lang markers -x "*.DS_Store"
git tag -a 13.01 -m "Release 13.01: Foundry v13/v14 compatibility (native turn-marker rebuild)"
git push fork 13.01
gh release create 13.01 --repo bularzik/monks-combat-marker \
  --title "13.01 — Foundry v13/v14" \
  --notes "Foundry v13/v14 compatibility. Rebuilt on core's native turn-marker system. See CHANGELOG." \
  /tmp/module.zip module.json
```

(Annotated tag on the release commit, pushed — repo release policy.)

- [ ] **Step 4: USER CHECKPOINT — upstream PR**

Show the user the drafted PR body and get a go-ahead before opening. Then:

```bash
gh pr create --repo ironmonk108/monks-combat-marker \
  --head bularzik:foundry-v13-v14 --base main \
  --title "Foundry v13/v14 compatibility via native turn-marker integration" \
  --body "$(cat <<'EOF'
Rebuilds the module on Foundry v13's native turn-marker system instead of a parallel PIXI sprite pipeline:

- Core renders/positions the marker; this module registers its five animations with `CONFIG.Combat.settings` and wraps `TokenTurnMarker#draw`/`#animate`, `Token#_refreshSize`, and `Token#_refreshTurnMarker` to add per-disposition images/animations, marker scale, fades, and remove-on-move.
- Fixes the libWrapper registration id (was "monks-enhanced-journal").
- TokenConfig injection rewritten for ApplicationV2 (plain DOM, Resources tab); existing settings and token flags keep working unchanged.
- Verified on v13.351 and targeted at v14.365 (the wrapped core files are identical between the two); includes a Playwright test suite under `test/`.

Supersedes #20; resolves the marker-sorting concern from #17 by construction (the marker is a token child drawn beneath it).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 5: Final report**

Summarize for the user: release URL, tag, PR URL, v14 test status (run or deferred), and any follow-ups.

---

## Self-review notes

- **Spec coverage:** compatibility declaration (T2), legacy pipeline removal + coexistence (T3), five animations + fades + speed mapping (T4), per-disposition/legacy-flag resolution order incl. png→webp swap (T5), scale (T6), remove-on-move + defeated (T7), AppV2 TokenConfig injection (T8), live refresh + MLD guard (T9), docs (T10), fork/tag/release/PR + gated v14 (T11). Error-handling requirement is embedded: getter wrap try/catches to base config (T5); patchFunc falls back without libWrapper (existing); animate wrapper no-ops without `mcmFade` (T4).
- **Type consistency:** `effectiveDefaults(base, tokenDoc)` and `effectiveScale(tokenDoc)` take the TokenDocument; wrappers pass `this.token.document` / `this.document` accordingly. `LEGACY_ANIMATION_MAP` defined T4, consumed T5. `suppressed` defined T7 only.
- **Known judgment calls:** the TT-07 tab-switch selector and the v14 world-version fields are called out inline as adjust-the-spec/parameterize points rather than silent assumptions.
