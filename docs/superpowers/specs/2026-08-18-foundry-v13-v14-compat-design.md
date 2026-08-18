# Monk's Combat Marker — Foundry v13/v14 Compatibility Design

**Date:** 2026-08-18
**Status:** Approved
**Target versions:** Foundry VTT v13 (13.351) and v14 (14.365). Foundry v12 support is dropped; upstream release 12.01 continues to serve v12 users.

## Context

Monk's Combat Marker (v12.01) draws an animated PIXI sprite behind the active combatant's token. It is verified only for Foundry v12. Foundry v13 introduced a **native token turn marker** (`TokenTurnMarker`), enabled by default, with world settings (`core.combatTrackerConfig`), per-token document fields (`TokenDocument#turnMarker`, modes DISABLED/DEFAULT/CUSTOM), a pluggable animation registry (`CONFIG.Combat.settings.addTurnMarkerAnimation`), and a dedicated `refreshTurnMarker` render flag. The v14 implementation is byte-identical to v13's except for one import statement (verified against both local installs).

A naive port of the module would draw a second marker on top of core's. The module's current rendering home (`canvas.regions`) is also broken for this purpose in v13 (the layer is vision-masked, so players without sight of a token cannot see its marker) and has a different child structure in v14. Several APIs the module uses changed:

- `token._animation` — removed in v13; replaced by `token.animationContexts` / `movementAnimationName`.
- Global `Token`, `FilePicker`, `loadTexture`, `TokenConfig` — deprecated since v13, removal targeted v15; namespaced equivalents required.
- `TokenConfig` is ApplicationV2 in v13+: the `renderTokenConfig` hook passes an `HTMLElement` (not jQuery), the document is `app.document`/`app.token` (`app.object` does not exist), the hook re-fires on partial re-renders, and `[name="alpha"]` lives in the Appearance tab.
- Latent bug: `patchFunc` registers libWrapper patches under the id `"monks-enhanced-journal"` instead of `"monks-combat-marker"`.

Upstream (`ironmonk108/monks-combat-marker`) is dormant (last release 2024-06). Open PR #20 is a lightly-tested AI-generated v13 patch (used as hints only); PR #17 proposed moving the marker to `canvas.primary` for correct sorting — a concern this design resolves by construction.

## Goals

- Full functionality on Foundry v13 and v14 from a single codebase with no version guards.
- Preserve every module feature: per-disposition marker images and animations, five animation styles (clockwise, counterclockwise, pulse, fadein, fadeout), marker scale (world 1–2×, per-token 0.2–3×), remove-marker-on-move, defeated-token hiding, animation speed slider, legacy Monk's Little Details settings transfer.
- No double marker: integrate with, not compete against, core's turn marker.
- Existing user data (world settings, token flags) keeps working with no migration step.
- Repeatable browser-based test coverage.

## Non-goals

- Foundry v12 support.
- New features beyond parity (except where core now provides something better for free).
- Migrating legacy module token flags into core's `turnMarker` document fields.

## Architecture

The module stops drawing and animating its own sprite and becomes an **extension of core's turn-marker system**. Core owns marker lifecycle: creation/destruction, positioning (movement, drag, elevation), visibility (vision, hidden tokens), the animation ticker, and turn-change refresh.

Deleted from the module: `toggleTurnMarker`, `animateMarkers`, ticker management, `clearTurnMarker`/`removeTurnMarker`, the `Token._onDragStart`/`_onDragEnd` patches, and the `refreshToken`, `sightRefresh`, `canvasReady`, `drawRegionLayer`, `destroyToken`, `updateCombatant`, `createCombatant`, `deleteCombatant`, `deleteCombat`, and `updateCombat` hooks (core's `Combat#_updateTurnMarkers` covers turn changes). Roughly half of `monks-combat-marker.js` is removed.

### Components (what remains and what is added)

1. **Animation registration** — on the `initializeCombatConfiguration` hook, register five animations in `CONFIG.Combat.settings`:
   - `clockwise`, `counterclockwise`: core config `{spin: ±n}`.
   - `pulse`: core config `{pulse: {speed, min, max}}`.
   - `fadein`, `fadeout`: registered with a module-specific config key (e.g. `config.mcmFade`) consumed by the animate wrapper.
   - Spin/pulse speeds in these configs are derived from the module's `token-highlight-animate` speed setting; value 0 maps to no animation.
2. **`TokenTurnMarker#animate` wrapper** (libWrapper WRAPPER) — after core's spin/pulse pass, apply the alpha/size ramp for fadein/fadeout when the active animation config carries the module key. Non-module animations pass through untouched.
3. **Draw-config injection** — a WRAPPER on `TokenTurnMarker#draw` plus a wrapper on the `CombatConfiguration#turnMarker` settings getter: while a token's marker is drawing, the getter returns disposition-adjusted defaults (module's per-disposition image/animation world settings, and legacy per-token module flags) unless the token uses core CUSTOM mode. No core logic is duplicated.
4. **`Token#_refreshSize` wrapper** — after core sizing (hardcoded 150% of token external radius), apply the module's effective marker scale (per-token flag or world setting).
5. **`Token#_refreshTurnMarker` wrapper + slim `updateToken` hook** — implements remove-on-move (a module-scoped suppression set: token ids whose marker is hidden after movement until the next turn change) and defeated-token hiding (`actor.statuses.has(CONFIG.specialStatusEffects.DEFEATED)` / combatant defeated).
6. **Token Config injection** — on `renderTokenConfig`, inject a marker-scale slider into the Resources tab beside core's turn-marker fieldset. Plain DOM (no jQuery), reads `app.token`, idempotent against AppV2 partial re-renders. The old Appearance-tab fieldset (scale/animation/image trio) is retired; per-token image and animation are configured through core's native CUSTOM-mode fields.
7. **Settings module** (`settings.js`) — unchanged keys; `requiresReload` dropped where live refresh is possible (setting changes set `refreshTurnMarker` render flags on tokens in active combats instead).
8. **`patchFunc`** — kept for the wrappers, with the module-id bug fixed (`"monks-combat-marker"`); lib-wrapper remains optional via the existing eval fallback.
9. **MLD transfer** — the one-shot Monk's Little Details `transferSettings` migration stays, guarded so absent MLD settings don't crash it (`game.settings.storage.get("world")?.has(...)`).

### API migrations (cross-cutting)

All deprecated globals are replaced with namespaced paths: `foundry.canvas.placeables.Token`, `foundry.canvas.loadTexture`, `foundry.applications.apps.FilePicker.implementation`. No bare `getProperty`/`mergeObject` (hard-removed in v14); `foundry.utils.*` is already used and stays. `token._animation` disappears along with the code that used it.

### module.json

`compatibility: {minimum: "13", verified: "14"}`, version `13.01`. Legacy `minimumCoreVersion`/`compatibleCoreVersion`/`name` keys removed. `manifest`/`download` URLs point at the `bularzik/monks-combat-marker` fork releases.

## Data flow: effective marker configuration

Resolution order for a given token's marker image/animation (highest priority first):

1. Core per-token CUSTOM mode fields (`TokenDocument#turnMarker.src/.animation`) — native UI, wins outright.
2. Legacy module token flags (`flags.monks-combat-marker.token-highlight`, `token-combat-animation`).
3. Module per-disposition world settings (`token-highlight-picture[-hostile|-neutral]`, `token-combat-animation[-hostile|-neutral]`).
4. Core world settings (`core.combatTrackerConfig.turnMarker.src/.animation`).
5. Core fallback icon (`CONFIG.Combat.fallbackTurnMarker`).

Scale resolution: per-token module flag (`token-highlight-scale`, 0.2–3×) → module world setting (1–2×) → core default (1.5×). A token with `turnMarker.mode === DISABLED`, or core markers disabled world-wide, shows no marker — the module does not resurrect it.

## Error handling

Every wrapper degrades to stock core behavior: if libWrapper registration or a wrapper body throws, users get Foundry's native marker rather than a broken canvas. Texture load failures fall back to core's fallback icon (core behavior). The animate wrapper ignores animations without the module config key, so third-party registered animations are unaffected. Errors log through the module's existing `error()` console helper; no custom error UI.

## Testing

A `test/` Playwright harness in the repo, modeled on the MEJ harness pattern (runner script, TT-prefixed scenarios):

- Launches the Foundry v13 server at `~/FoundryVTT` against a **dedicated test world** (created for the harness; the user's play worlds world-a/world-b are not touched), joins as GM.
- Scenario: place friendly/hostile/neutral tokens, start combat, advance turns; assert per step:
  - marker exists as a child of the active token only;
  - per-disposition texture resolved per the priority order (including a legacy-flag token);
  - scale applied (mesh dimensions);
  - each of the five animations registered and selectable; fade animations change alpha over ticks;
  - remove-on-move suppresses the marker until next turn when enabled;
  - defeated current combatant shows no marker;
  - Resources-tab scale slider renders, saves, and survives a partial re-render;
  - core-only configuration (module defaults untouched) still behaves like stock Foundry.
- Screenshots captured at each assertion for visual review.
- The same suite runs against `~/FoundryVTT-14` **only after explicit user go-ahead** (another process may be using that environment). Until then, v14 confidence rests on the verified byte-identical core turn-marker files plus v13 results.

## Delivery

1. Work on branch `foundry-v13-v14` in the local repo.
2. Create GitHub fork `bularzik/monks-combat-marker`; push the branch.
3. Cut release `13.01` on the fork: zip artifact + `module.json` pointing at fork releases; **annotated git tag `13.01`** on the release commit, pushed (per repo release rules).
4. Open upstream PR (`ironmonk108/monks-combat-marker` ← fork branch) describing the native-turn-marker integration; note it supersedes PR #20 and resolves PR #17's sorting concern by construction.
5. Update `CHANGELOG.md`.

## Risks

- **Core-internals dependency:** wrappers target protected core methods (`_refreshSize`, `_refreshTurnMarker`, `TokenTurnMarker#draw/animate`). Mitigated by graceful degradation and by the v13/v14 implementations being identical; v15 will need a re-verification pass (the v13-era global aliases the module no longer uses are removed then anyway).
- **Getter-wrapping subtlety:** the draw-config injection relies on a transient "currently drawing token" context between the `draw` wrapper and the settings getter wrapper. `draw` is async; the context must be captured synchronously before the first await. The implementation plan must pin this down and the harness must cover simultaneous multi-combat scenes.
- **Speed-setting semantics:** mapping the legacy 0–1000 speed slider onto core's per-minute spin/pulse rates changes perceived speed slightly; calibrate so the default (100) roughly matches the v12 look.
