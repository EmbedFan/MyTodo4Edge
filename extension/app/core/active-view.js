// The active view: which group or virtual view the workspace shows. Kept per tab, remembered in uiState (`last.view`) so a
// reload comes back to the same view, and corrected when the group behind it disappears (deleted here or in another tab).
import { EVENTS } from "./constants.js";
import { eventBus } from "./event-bus.js";
import { normalGroups } from "../models/group-model.js";
import { groupViewKey, parseViewKey, viewExists, virtualViewKey } from "./views.js";

// storage: StorageManager (groups); settings: SettingsManager (default group, uiState, virtual view names).
export function createActiveView({ storage, settings, events = eventBus }) {
    let key = null;

    // The view to start with: the remembered one if it still exists, else the default group, else the first group, else All Items.
    function fallback() {
        const groups = storage.getGroups();
        const defaultId = settings.get("defaultGroupId");
        if (defaultId !== null && Object.hasOwn(groups, defaultId)) return groupViewKey(defaultId);
        const first = normalGroups(groups)[0];
        return first ? groupViewKey(first.id) : virtualViewKey("all");
    }
    const remembered = settings.getUiState().last?.view;
    key = viewExists(remembered, storage.getGroups()) ? remembered : fallback();

    const api = {
        key: () => key,
        parsed: () => parseViewKey(key),
        // The physical group of the view, or null in a virtual view or an overview (new items then go to the default group).
        groupId: () => { const p = parseViewKey(key); return p?.type === "group" && storage.getGroup(p.id)?.isOverview !== true ? p.id : null; },
        // The name shown for the view: the group's name, or the (customizable) name of the virtual view.
        name: () => {
            const p = parseViewKey(key);
            if (p?.type === "group") return storage.getGroup(p.id)?.name ?? null;
            return p ? settings.getVirtualView(p.name).name : null;
        },
        color: () => {
            const p = parseViewKey(key);
            if (p?.type === "group") return storage.getGroup(p.id)?.color ?? null;
            return p ? settings.getVirtualView(p.name).color : null;
        },
        // Switches the view. Returns false for a view that does not exist.
        // reason / from: set by the automatic switches ("deleted" here, "syncDeleted" after another tab deleted the group).
        set(next, { remember = true, reason = null, from = null } = {}) {
            if (!viewExists(next, storage.getGroups())) return false;
            if (next === key) return true;
            key = next;
            if (remember) settings.setUiState({ last: { view: key, itemId: settings.getUiState().last?.itemId ?? null } });
            const parsed = parseViewKey(key);
            events.emit(EVENTS.VIEW_CHANGED, { key, type: parsed.type, reason, from });
            if (parsed.type === "group") events.emit(EVENTS.GROUP_SELECTED, { id: parsed.id });
            return true;
        }
    };

    // The group of the active view was deleted: go to a view that exists.
    const check = (reason) => { if (!viewExists(key, storage.getGroups())) api.set(fallback(), { reason, from: key }); };
    for (const name of [EVENTS.GROUP_DELETED, EVENTS.UNDO_PERFORMED]) events.on(name, () => check("deleted"));
    events.on(EVENTS.STORAGE_SYNCED, () => check("syncDeleted"));
    return api;
}
