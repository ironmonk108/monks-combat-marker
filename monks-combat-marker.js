import { registerSettings } from "./settings.js";

export let debugEnabled = 0;

export let debug = (...args) => {
    if (debugEnabled > 1) console.log("DEBUG: monks-combat-marker | ", ...args);
};
export let log = (...args) => console.log("monks-combat-marker | ", ...args);
export let warn = (...args) => {
    if (debugEnabled > 0) console.warn("WARN: monks-combat-marker | ", ...args);
};
export let error = (...args) => console.error("monks-combat-marker | ", ...args);

export const setDebugLevel = (debugText) => {
    debugEnabled = { none: 0, warn: 1, debug: 2, all: 3 }[debugText] || 0;
    // 0 = none, warnings = 1, debug = 2, all = 3
    if (debugEnabled >= 3)
        CONFIG.debug.hooks = true;
};

export let i18n = key => {
    return game.i18n.localize(key);
};
export let setting = key => {
    if (MonksCombatMarker._setting.hasOwnProperty(key))
        return MonksCombatMarker._setting[key];
    else
        return game.settings.get("monks-combat-marker", key);
};

export let patchFunc = (prop, func, type = "WRAPPER") => {
    let nonLibWrapper = () => {
        const oldFunc = eval(prop);
        eval(`${prop} = function (event) {
            return func.call(this, ${type != "OVERRIDE" ? "oldFunc.bind(this)," : ""} ...arguments);
        }`);
    }
    if (game.modules.get("lib-wrapper")?.active) {
        try {
            libWrapper.register("monks-combat-marker", prop, func, type);
        } catch (e) {
            nonLibWrapper();
        }
    } else {
        nonLibWrapper();
    }
}

export class MonksCombatMarker {
    static _setting = {};

    static _drawingToken = null;

    static suppressed = new Set();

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
        let resolvedSrc = src;
        if (resolvedSrc?.startsWith("modules/monks-combat-marker/markers/marker") && resolvedSrc.endsWith("png"))
            resolvedSrc = resolvedSrc.substring(0, resolvedSrc.length - 3) + "webp";
        return { ...base, src: resolvedSrc, animation };
    }

    static injectConfigGetter() {
        const proto = foundry.data.CombatConfiguration.prototype;
        const desc = Object.getOwnPropertyDescriptor(proto, "turnMarker");
        if (!desc?.get) { error("CombatConfiguration#turnMarker getter not found; per-disposition defaults disabled"); return; }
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
        // interval === 0 means "no animation" (per spec); fadein/fadeout must not ramp
        // over the mcmPeriod clamp's fallback rate when the user has selected speed 0 —
        // omit mcmFade/mcmPeriod entirely so they behave as static markers.
        const fadeKeys = dir => interval === 0 ? {} : { mcmFade: dir, mcmPeriod: Math.max(60000 / Math.max(pulseSpeed, 1), 500) };
        const anims = {
            "mcm-none": { label: "MonksCombatMarker.animation.none", config: { spin: 0, pulse: { ...noPulse } } },
            "mcm-clockwise": { label: "MonksCombatMarker.animation.clockwise", config: { spin, pulse: { ...noPulse } } },
            "mcm-counterclockwise": { label: "MonksCombatMarker.animation.counterclockwise", config: { spin: -spin, pulse: { ...noPulse } } },
            "mcm-pulse": { label: "MonksCombatMarker.animation.pulse", config: { spin: 0, pulse: { speed: pulseSpeed, min: 0.85, max: 1.15 } } },
            "mcm-fadein": { label: "MonksCombatMarker.animation.fadein", config: { spin: 0, pulse: { ...noPulse }, ...fadeKeys("in") } },
            "mcm-fadeout": { label: "MonksCombatMarker.animation.fadeout", config: { spin: 0, pulse: { ...noPulse }, ...fadeKeys("out") } }
        };
        for (const [id, data] of Object.entries(anims))
            combatSettings.addTurnMarkerAnimation(id, { id, ...data });
    }

    static init() {
        registerSettings();

        try {
            MonksCombatMarker.injectConfigGetter();
        } catch (err) { error(err); }

        try {
            patchFunc("foundry.canvas.placeables.tokens.TokenTurnMarker.prototype.draw", async function (wrapped, ...args) {
                // Config resolution inside draw() is synchronous (before its first await),
                // so setting the context here and clearing in finally is safe even with
                // concurrent draws — see spec "Getter-wrapping subtlety" risk.
                MonksCombatMarker._drawingToken = this.token;
                try { return await wrapped.call(this, ...args); }
                finally { MonksCombatMarker._drawingToken = null; }
            });
        } catch (err) { error(err); }

        try {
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
        } catch (err) { error(err); }

        try {
            patchFunc("foundry.canvas.placeables.Token.prototype._refreshSize", function (wrapped, ...args) {
                wrapped.call(this, ...args);
                if (this.turnMarker?.mesh) {
                    const scale = MonksCombatMarker.effectiveScale(this.document);
                    this.turnMarker.mesh.width = this.turnMarker.mesh.height = this.externalRadius * 2 * scale;
                }
            });
        } catch (err) { error(err); }

        try {
            patchFunc("foundry.canvas.placeables.Token.prototype._refreshTurnMarker", function (wrapped, ...args) {
                wrapped.call(this, ...args);
                if (!this.turnMarker) return;
                const hide = MonksCombatMarker.suppressed.has(this.id) || MonksCombatMarker.isDefeated(this);
                this.turnMarker.visible = !hide;
            });
        } catch (err) { error(err); }
    }

    static async ready() {
        game.modules.get("monks-combat-marker").api = MonksCombatMarker;

        MonksCombatMarker._setting["token-highlight-animate"] = setting("token-highlight-animate");
        MonksCombatMarker._setting["token-combat-animation"] = setting("token-combat-animation");
        MonksCombatMarker._setting["token-combat-animation-hostile"] = setting("token-combat-animation-hostile");
        MonksCombatMarker._setting["token-combat-animation-neutral"] = setting("token-combat-animation-neutral");
        MonksCombatMarker._setting["token-highlight-scale"] = setting("token-highlight-scale");

        if (!setting("transfer-settings") && game.user.isGM && game.modules.get("monks-little-details")?.active) {
            MonksCombatMarker.transferSettings();
        }
    }

    static async transferSettings() {
        let swapFilename = function (value, name) {
            if (value && (name === "token-highlight-picture" || name === "token-highlight-picture-hostile" || name ===  true)) {
                if (value.startsWith("modules/monks-little-details/markers/marker") && value.endsWith(".png")) {
                    value = value.replace(".png", ".webp");
                }
                value = value.replace("monks-little-details", "monks-combat-marker");
            }

            return value;
        }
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

        await setSetting("token-highlight-remove");
        await setSetting("token-highlight-animate");
        await setSetting("token-highlight-picture");
        await setSetting("token-highlight-picture-hostile");
        await setSetting("token-highlight-scale");
        await setSetting("token-combat-animation");
        await setSetting("token-combat-animation-hostile");

        for (let scene of game.scenes) {
            for (let token of scene.tokens) {
                if (foundry.utils.getProperty(token, "flags.monks-little-details.token-highlight")) {
                    await token.update({ "flags.monks-combat-marker.token-highlight": swapFilename(foundry.utils.getProperty(token, "flags.monks-little-details.token-highlight"), true) });
                }
                if (foundry.utils.getProperty(token, "flags.monks-little-details.token-highlight-scale")) {
                    await token.update({ "flags.monks-combat-marker.token-highlight-scale": foundry.utils.getProperty(token, "flags.monks-little-details.token-highlight-scale") });
                }
                if (foundry.utils.getProperty(token, "flags.monks-little-details.token-combat-animation")) {
                    await token.update({ "flags.monks-combat-marker.token-combat-animation": foundry.utils.getProperty(token, "flags.monks-little-details.token-combat-animation") });
                }
                if (foundry.utils.getProperty(token, "flags.monks-little-details.token-combat-animation-hostile")) {
                    await token.update({ "flags.monks-combat-marker.token-combat-animation-hostile": foundry.utils.getProperty(token, "flags.monks-little-details.token-combat-animation-hostile") });
                }
            }
        }

        for (let actor of game.actors) {
            if (foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-highlight")) {
                await actor.prototypeToken.update({ "flags.monks-combat-marker.token-highlight": swapFilename(foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-highlight"), true) });
            }
            if (foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-highlight-scale")) {
                await actor.prototypeToken.update({ "flags.monks-combat-marker.token-highlight-scale": foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-highlight-scale") });
            }
            if (foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-combat-animation")) {
                await actor.prototypeToken.update({ "flags.monks-combat-marker.token-combat-animation": foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-combat-animation") });
            }
            if (foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-combat-animation-hostile")) {
                await actor.prototypeToken.update({ "flags.monks-combat-marker.token-combat-animation-hostile": foundry.utils.getProperty(actor.prototypeToken, "flags.monks-little-details.token-combat-animation-hostile") });
            }
        }

        ui.notifications.warn("Monk's Combat Marker has transfered over settings from Monk's Little Details, you will need to refresh your browser for some settings to take effect.", { permanent: true });

        await game.settings.set("monks-combat-marker", "transfer-settings", true);
    }

    static isDefeated(token) {
        return (token && (token.combatant && token.combatant.defeated) || !!token.actor?.statuses.has(CONFIG.specialStatusEffects.DEFEATED));
    }

    static effectiveScale(tokenDoc) {
        let scale = tokenDoc.getFlag("monks-combat-marker", "token-highlight-scale")
            || setting("token-highlight-scale") || 1.5;
        if (tokenDoc.texture.scaleX < 1) scale *= tokenDoc.texture.scaleX;   // parity with v12 behavior
        return scale;
    }

}

Hooks.once('init', MonksCombatMarker.init);
Hooks.on("ready", MonksCombatMarker.ready);

Hooks.on("initializeCombatConfiguration", (combatSettings) => {
    MonksCombatMarker.registerAnimations(combatSettings);
});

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

// Core fires this hook for both apply and remove of a status effect; the _refreshTurnMarker
// wrapper re-evaluates visibility either way, so applying/removing the defeated status
// (independent of the combat-tracker "defeated" toggle) needs to trigger a refresh too.
Hooks.on("applyTokenStatusEffect", (token, statusId, active) => {
    if (statusId === CONFIG.specialStatusEffects.DEFEATED)
        token.renderFlags.set({ refreshTurnMarker: true });
});

Hooks.on("deleteCombat", () => MonksCombatMarker.suppressed.clear());

/**
 * Shared by "createSetting", "updateSetting", and "clientSettingChanged": a fresh world
 * fires "createSetting" (not "updateSetting") on a setting's first-ever write, so the
 * module-key guard, the `_setting` cache sync, and the marker refresh all need to run for
 * all three hooks. Client-scoped settings (e.g. token-highlight-animate) never go through the
 * Setting document workflow at all in v13 — ClientSettings#set writes directly to client
 * storage and fires "clientSettingChanged" instead, so that hook is wired in too, with a
 * `{ key }` shim standing in for the Setting document since only `.key` is used below.
 */
function onSettingChange(setting, data, options, userid) {
    if (setting.key.startsWith("monks-combat-marker")) {
        const key = setting.key.replace("monks-combat-marker.", "");
        if (MonksCombatMarker._setting.hasOwnProperty(key))
            MonksCombatMarker._setting[key] = game.settings.get("monks-combat-marker", key);

        if (key === "token-highlight-animate")
            MonksCombatMarker.registerAnimations(CONFIG.Combat.settings);

        if (canvas?.ready) {
            for (const t of canvas.tokens.placeables) {
                if (t.turnMarker) t.renderFlags.set({ refreshSize: true, refreshTurnMarker: true });
            }
        }
    }
}

Hooks.on("createSetting", onSettingChange);
Hooks.on("updateSetting", onSettingChange);
Hooks.on("clientSettingChanged", (key, value, options) => onSettingChange({ key }, value, options));

Hooks.on("renderTokenConfig", (app, element) => {
    if (!game.user.isGM) return;
    // AppV2 re-fires this hook on partial re-renders; bail if already injected.
    if (element.querySelector('input[name="flags.monks-combat-marker.token-highlight-scale"]')) return;
    const anchor = element.querySelector('.tab[data-tab="resources"] [name="turnMarker.mode"]')?.closest("fieldset");
    if (!anchor) return;

    const value = Number(app.token?.getFlag("monks-combat-marker", "token-highlight-scale") ?? setting("token-highlight-scale") ?? 1.5) || 1.5;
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

