// The layout of the active view (feature 4.1, completed by 4.7): mode (list or tiles), sort, expanded items and columns.
// Stored per view ("group:<id>" or "view:all|opened|new|done") in uiState.views through the SettingsManager: not synced between tabs,
// written after a pause. A missing entry means the defaults. Changing it emits layout:changed so the views redraw.
import { EVENTS } from "./constants.js";
import { eventBus } from "./event-bus.js";
import { TABLE_COLUMNS, defaultSort, isValidSort } from "./view-rows.js";

export const GROUP_COLUMN = "group";
export const MIN_COLUMN_WIDTH = 48;
export const MAX_COLUMN_WIDTH = 800;
export const DEFAULT_WIDTHS = Object.freeze({ color: 36, title: null, priority: 84, state: 88, modified: 124, links: 56, group: 120 });

export const isVirtualKey = (key) => typeof key === "string" && key.startsWith("view:");

// settings: SettingsManager; activeView: core/active-view.
export function createViewLayout({ settings, activeView, events = eventBus }) {
    const stored = (key) => settings.getUiState().views?.[key] ?? {};

    function get(key = activeView.key()) {
        const base = settings.getViewLayout(key);
        const virtual = isVirtualKey(key);
        const columns = {};
        for (const [id, value] of Object.entries(base.columns ?? {})) {
            if (![...TABLE_COLUMNS, GROUP_COLUMN].includes(id) || value === null || typeof value !== "object") continue;
            const width = Number.isFinite(value.width) ? Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(value.width))) : null;
            columns[id] = { width, hidden: value.hidden === true };
        }
        return {
            key, virtual,
            mode: base.mode === "tiles" ? "tiles" : "list",
            sort: isValidSort(base.sort) ? base.sort : defaultSort(virtual),
            expanded: new Set(Array.isArray(base.expanded) ? base.expanded.filter((id) => typeof id === "string") : []),
            columns
        };
    }

    // The columns of the table in order with their width (null = takes the rest) and visibility. The Group column exists only in
    // the virtual views (and is shown by default there); the title column cannot be hidden.
    function columnsOf(layout) {
        const ids = layout.virtual ? [...TABLE_COLUMNS, GROUP_COLUMN] : [...TABLE_COLUMNS];
        return ids.map((id) => ({ id, width: layout.columns[id]?.width ?? DEFAULT_WIDTHS[id], hidden: id !== "title" && layout.columns[id]?.hidden === true }));
    }

    // Changes some properties of one view's layout. patch: { mode?, sort?, expanded? (Set or array), columns? }.
    function patch(changes, key = activeView.key()) {
        const next = { ...stored(key) };
        if ("mode" in changes) next.mode = changes.mode === "tiles" ? "tiles" : "list";
        if ("sort" in changes) next.sort = isValidSort(changes.sort) ? changes.sort : defaultSort(isVirtualKey(key));
        if ("expanded" in changes) next.expanded = [...changes.expanded];
        if ("columns" in changes) next.columns = { ...(next.columns ?? {}), ...changes.columns };
        settings.setUiState({ views: { [key]: next } });
        events.emit(EVENTS.LAYOUT_CHANGED, { key });
    }

    // "Reset this view's layout": back to the defaults of this one view.
    function reset(key = activeView.key()) {
        settings.setUiState({ views: { [key]: null } });
        events.emit(EVENTS.LAYOUT_CHANGED, { key });
    }

    return { get, columnsOf, patch, reset };
}
