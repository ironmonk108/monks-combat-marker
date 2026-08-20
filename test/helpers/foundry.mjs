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
  const coreVersion = process.env.FOUNDRY_CORE_VERSION ?? "13.351";
  fs.writeFileSync(path.join(worldDir, "world.json"), JSON.stringify({
    id: WORLD_ID,
    title: "MCM Test",
    system: "dnd5e",
    coreVersion,
    systemVersion: "5.3.3",
    compatibility: { minimum: "13", verified: coreVersion },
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
    // v14 worlds ship a pre-activated "Foundry Virtual Tabletop" onboarding scene;
    // a freshly-joined client (every Playwright test opens a new session) keeps
    // viewing that scene even once TT-Scene.active is true, so canvas.tokens.placeables
    // stays empty until we explicitly switch this client's view.
    if (canvas?.scene?.id !== scene.id) await scene.view();
    const dispositions = [
      { name: "TT-Friendly", disposition: 1, x: 300 },
      { name: "TT-Hostile", disposition: -1, x: 600 },
      { name: "TT-Neutral", disposition: 0, x: 900 }
    ];
    for (const d of dispositions) {
      let actor = game.actors.getName(d.name);
      // dnd5e gates canvas token movement on actor walk speed; a bare NPC actor
      // defaults to 0 and would make every token.update({x/y}) a no-op (silently
      // constrained away before the updateToken hook ever fires).
      if (!actor) actor = await getDocumentClass("Actor").create({
        name: d.name, type: "npc", system: { attributes: { movement: { walk: 30 } } }
      });
      else if (!actor.system.attributes?.movement?.walk)
        await actor.update({ "system.attributes.movement.walk": 30 });
      const existing = scene.tokens.find(t => t.name === d.name);
      if (!existing) {
        await scene.createEmbeddedDocuments("Token", [{
          name: d.name, actorId: actor.id, x: d.x, y: 400,
          disposition: d.disposition, displayName: CONST.TOKEN_DISPLAY_MODES.ALWAYS
        }]);
      } else if (existing.x !== d.x || existing.y !== 400) {
        // Movement specs (TT-06) nudge tokens; pin them back to their canonical
        // spot so repeated runs don't drift into a neighboring TT- token and
        // get blocked by collision avoidance.
        await existing.update({ x: d.x, y: 400 }, { animate: false, teleport: true });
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
