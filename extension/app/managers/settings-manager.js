// SettingsManager: preferences (`settings`, synced live, changed through the transaction, not undoable)
// and the access to layout state (`uiState`, per tab, debounced). Plan sections 14.2, 14.4 and 18.
import { EVENTS, LIMITS, PRIORITY_LIST } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { t } from "../utils/i18n.js";
import { isNormalGroupId, normalGroups } from "../models/group-model.js";
import { cleanGroupName, isValidColor } from "../utils/validation.js";

export const VIEW_KEYS = Object.freeze(["all", "opened", "new", "done"]);
const VIEW_NAME_KEYS = { all: "viewNameAll", opened: "viewNameOpened", new: "viewNameNew", done: "viewNameDone" };

export const SETTING_RANGES = Object.freeze({
    autosaveDebounceMs: { min: 5000, max: 60 * 60 * 1000, errorKey: "settingsAutosaveRange" },
    undoLevels: { min: 1, max: 200, errorKey: "settingsUndoRange" }
});

// Defaults of the settings (plan 14.2). Virtual view names come from messages.json at the time they are asked for;
// once saved they stay as saved.
export function defaultSettings() {
    return {
        defaultView: "list",
        defaultGroupId: null,
        defaultPriority: 0,
        autosaveDebounceMs: 300000,
        undoLevels: 50,
        hintsDismissed: false,
        exportReminder: true,
        defaultColor: null,
        newTodoState: "opened",
        theme: "system",
        virtualViews: defaultVirtualViews()
    };
}

export function defaultVirtualViews() {
    return Object.fromEntries(VIEW_KEYS.map((key) => [key, { name: t(VIEW_NAME_KEYS[key]), color: null }]));
}

export function defaultUiState() {
    return {
        sidebarCollapsed: false,
        panelWidths: { editor: null, navigation: null },
        tileSize: "medium",
        last: { view: null, itemId: null },
        views: {}
    };
}

const isIntegerIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const asNumber = (value) => (typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : value);

// Checks one setting without touching storage. Returns { ok: true, value } (value normalized) or { ok: false, errorKey }.
// defaultGroupId and virtualViews need more context and are checked in SettingsManager.
export function validateSetting(key, input) {
    const bad = (errorKey = "settingsInvalidValue") => ({ ok: false, errorKey });
    const value = asNumber(input);
    switch (key) {
        case "defaultView": return value === "list" || value === "tiles" ? { ok: true, value } : bad();
        case "defaultPriority": return PRIORITY_LIST.includes(value) ? { ok: true, value } : bad();
        case "autosaveDebounceMs":
        case "undoLevels": {
            const range = SETTING_RANGES[key];
            return isIntegerIn(value, range.min, range.max) ? { ok: true, value } : bad(range.errorKey);
        }
        case "hintsDismissed":
        case "exportReminder": return typeof value === "boolean" ? { ok: true, value } : bad();
        case "defaultColor": return isValidColor(value) ? { ok: true, value } : bad();
        case "newTodoState": return value === "new" || value === "opened" ? { ok: true, value } : bad();
        case "theme": return value === "system" || value === "light" || value === "dark" ? { ok: true, value } : bad();
        case "defaultGroupId": return value === null || typeof value === "string" ? { ok: true, value } : bad();
        default: throw new TypeError(`Unknown setting: ${String(key)}`);
    }
}

export class SettingsManager {
    #storage;
    #events;

    // storage: StorageManager; events: the event bus (tests pass their own).
    constructor(storage, { events = eventBus } = {}) {
        this.#storage = storage;
        this.#events = events;
        // Settings changed in another tab, and groups or items deleted there.
        events.on(EVENTS.STORAGE_SYNCED, (detail) => {
            if (detail.keys.includes("settings")) events.emit(EVENTS.SETTINGS_CHANGED, { keys: null, source: "remote" });
            if (detail.keys.includes("todos") || detail.keys.includes("groups")) this.pruneUiState();
        });
    }

    // ---------------------------------------------------------------- reading

    // All settings: the defaults with the stored values on top (a virtual view is merged per view).
    getAll() {
        const stored = this.#storage.getSettings();
        const defaults = defaultSettings();
        const result = { ...defaults, ...stored };
        result.virtualViews = Object.fromEntries(VIEW_KEYS.map((key) => [key, { ...defaults.virtualViews[key], ...(stored.virtualViews?.[key] ?? {}) }]));
        return result;
    }

    get(key) {
        return this.getAll()[key];
    }

    getVirtualView(viewKey) {
        return this.getAll().virtualViews[viewKey];
    }

    // ---------------------------------------------------------------- changing

    // Changes one setting. Returns { ok: true } or { ok: false, errorKey } (nothing written).
    set(key, value) {
        return this.setMany({ [key]: value });
    }

    // Changes several settings in ONE transaction; all are valid or none is written.
    async setMany(patch) {
        let refusal = null;
        await this.#storage.transaction(async (tx) => {
            const writes = [];
            for (const [key, input] of Object.entries(patch)) {
                const check = key === "virtualViews" ? this.#checkVirtualViews(input) : validateSetting(key, input);
                if (!check.ok) { refusal = { ...check, key }; return; }
                if (key === "defaultGroupId" && check.value !== null && !isNormalGroupId(tx.workingGroups(), check.value)) { refusal = { ok: false, errorKey: "settingsGroupUnknown", key }; return; }
                writes.push([key, check.value]);
            }
            for (const [key, value] of writes) this.#apply(tx, key, value);
        }, { label: "settings", undo: false });
        if (refusal) return refusal;
        this.#events.emit(EVENTS.SETTINGS_CHANGED, { keys: Object.keys(patch), source: "local" });
        return { ok: true };
    }

    // Sets name and/or color of one virtual view. An empty name restores the default name.
    async setVirtualView(viewKey, { name, color } = {}) {
        if (!VIEW_KEYS.includes(viewKey)) throw new TypeError(`Unknown view: ${String(viewKey)}`);
        const current = this.getVirtualView(viewKey);
        const next = { ...current };
        if (name !== undefined) {
            const cleaned = cleanGroupName(name);
            if (Array.from(cleaned).length > LIMITS.GROUP_NAME_MAX) return { ok: false, errorKey: "settingsViewNameTooLong", key: viewKey };
            next.name = cleaned === "" ? defaultVirtualViews()[viewKey].name : cleaned;
        }
        if (color !== undefined) next.color = color;
        return this.setMany({ virtualViews: { ...this.getAll().virtualViews, [viewKey]: next } });
    }

    resetVirtualView(viewKey) {
        return this.setVirtualView(viewKey, { name: "", color: null });
    }

    // Back to the default of one setting. The default group becomes the first group by sortOrder.
    async reset(key) {
        if (key === "defaultGroupId") return this.set(key, this.#firstGroupId());
        if (key === "virtualViews") return this.setMany({ virtualViews: defaultVirtualViews() });
        return this.set(key, defaultSettings()[key]);
    }

    // "Reset all settings": every preference back to its default. Data and the default group stay as they are.
    async resetAll() {
        const { defaultGroupId, ...defaults } = defaultSettings();
        return this.setMany(defaults);
    }

    // How many undo steps would be dropped by lowering the levels (the dialog asks before doing it).
    undoStepsToDrop(newLevels) {
        return Math.max(0, this.#storage.getUndoHistory().length - newLevels);
    }

    #firstGroupId() {
        return normalGroups(this.#storage.getGroups())[0]?.id ?? null;
    }

    #checkVirtualViews(input) {
        const bad = { ok: false, errorKey: "settingsInvalidValue" };
        if (input === null || typeof input !== "object") return bad;
        const value = {};
        for (const key of VIEW_KEYS) {
            const view = input[key];
            if (view === null || typeof view !== "object") return bad;
            const name = cleanGroupName(view.name);
            if (Array.from(name).length > LIMITS.GROUP_NAME_MAX) return { ok: false, errorKey: "settingsViewNameTooLong" };
            if (!isValidColor(view.color)) return bad;
            value[key] = { name: name === "" ? defaultVirtualViews()[key].name : name, color: view.color };
        }
        return { ok: true, value };
    }

    #apply(tx, key, value) {
        tx.setSetting(key, value);
        if (key === "undoLevels") {
            // A lower limit drops the oldest undo steps in the same write.
            const history = tx.getUndoHistory();
            if (history.length > value) tx.setUndoHistory(history.slice(-value));
        }
    }

    // ---------------------------------------------------------------- uiState (layout)

    // The stored layout state on top of the defaults.
    getUiState() {
        const defaults = defaultUiState();
        const stored = this.#storage.getUiState();
        return {
            ...defaults, ...stored,
            panelWidths: { ...defaults.panelWidths, ...(stored.panelWidths ?? {}) },
            last: { ...defaults.last, ...(stored.last ?? {}) },
            views: stored.views ?? {}
        };
    }

    // Layout of one view ("group:<groupId>" or "view:all|opened|new|done"); a missing entry means the defaults.
    getViewLayout(viewKey) {
        const stored = this.#storage.getUiState().views?.[viewKey] ?? {};
        const isVirtual = viewKey.startsWith("view:");
        return {
            mode: this.get("defaultView"),
            sort: isVirtual ? { column: "modified", direction: "desc" } : "manual",
            expanded: [],
            columns: {},
            ...stored
        };
    }

    // Merges a layout patch (views by key, null removes a view); written after a 1 s pause and when the tab is hidden.
    setUiState(patch) {
        this.#storage.setUiState(patch);
    }

    // Drops layout entries for groups and items that no longer exist (in memory now, saved with the next debounced write).
    // Returns true when something was dropped.
    pruneUiState() {
        const groups = this.#storage.getGroups();
        const todos = this.#storage.getAllTodos();
        const stored = this.#storage.getUiState();
        const patch = {};
        const groupExists = (id) => Object.hasOwn(groups, id);
        const itemExists = (id) => Object.hasOwn(todos, id);
        const viewKnown = (key) => (key.startsWith("group:") ? groupExists(key.slice(6)) : VIEW_KEYS.some((v) => key === `view:${v}`));

        const views = {};
        for (const [key, view] of Object.entries(stored.views ?? {})) {
            if (!viewKnown(key)) { views[key] = null; continue; }
            if (Array.isArray(view.expanded)) {
                const kept = view.expanded.filter(itemExists);
                if (kept.length !== view.expanded.length) views[key] = { ...view, expanded: kept };
            }
        }
        if (Object.keys(views).length > 0) patch.views = views;

        const last = stored.last;
        if (last) {
            const viewOk = last.view === null || last.view === undefined || viewKnown(last.view);
            const itemOk = last.itemId === null || last.itemId === undefined || itemExists(last.itemId);
            if (!viewOk || !itemOk) patch.last = { view: viewOk ? (last.view ?? null) : null, itemId: itemOk ? (last.itemId ?? null) : null };
        }

        if (Object.keys(patch).length === 0) return false;
        this.#storage.setUiState(patch);
        return true;
    }
}
