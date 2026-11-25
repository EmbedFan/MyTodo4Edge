// The state of the find controls of ONE tab (not stored, not synced) and the pipeline from the items of a view to the rows:
// filters first, then the search on the filtered result (feature 4.4). Only the "match from the start of the field" choice is remembered
// (uiState.findFieldStart).
import { EVENTS } from "./constants.js";
import { eventBus } from "./event-bus.js";
import { applyFilters, emptyFilters, hasActiveFilters } from "./filters.js";
import { flatRows, treeRows } from "./view-rows.js";
import { itemsInView } from "./views.js";

export const SCOPE_VIEW = "view";
export const SCOPE_ALL = "all";

export function createFindState({ settings, events = eventBus }) {
    const state = { text: "", scope: SCOPE_VIEW, filters: emptyFilters() };
    const wordStart = () => settings.getUiState().findFieldStart !== true;
    const emit = () => events.emit(EVENTS.FIND_CHANGED, {});
    return {
        get: () => ({ text: state.text, scope: state.scope, wordStart: wordStart(), filters: state.filters }),
        setText(text) { state.text = String(text ?? ""); emit(); },
        setScope(scope) { state.scope = scope === SCOPE_ALL ? SCOPE_ALL : SCOPE_VIEW; emit(); },
        setWordStart(value) { settings.setUiState({ findFieldStart: !value }); emit(); },
        setFilters(patch) { state.filters = { ...state.filters, ...patch }; emit(); },
        clearFilters() { state.filters = emptyFilters(); emit(); },
        clearAll() { state.text = ""; state.scope = SCOPE_VIEW; state.filters = emptyFilters(); emit(); },
        searching: () => state.text.trim() !== "",
        active: () => state.text.trim() !== "" || hasActiveFilters(state.filters)
    };
}

// storage: the cached state; search: SearchManager; activeView: core/active-view.
export function createFindPipeline({ storage, search, find, activeView }) {
    let count = null;                                // how many items match now (null: no find is active)

    // Searching all groups ignores the selected group; without text the selected view is shown.
    function source() {
        const { text, scope } = find.get();
        const key = scope === SCOPE_ALL && text.trim() !== "" ? "view:all" : activeView.key();
        return itemsInView(storage.getAllTodos(), key, storage.getGroups());
    }

    function matchedIds(items) {
        const { text, wordStart, filters } = find.get();
        const filtered = applyFilters(items, filters, storage.getAllTodos());
        return search.search(text, { wordStart, candidates: filtered });
    }

    // Rows for the table (nested) or the tiles (flat). A match under a collapsed parent shows the parent greyed; while a search is
    // active the parents open (not saved), with filters only they stay closed with the "n matches inside" badge.
    function rowsFor(items, layout, { nested }) {
        if (!find.active()) { count = null; return nested ? treeRows(items, layout.sort, { expanded: layout.expanded }) : flatRows(items, layout.sort); }
        const matched = matchedIds(items);
        count = matched.size;
        if (!nested) return flatRows(items.filter((todo) => matched.has(todo.id)), layout.sort);
        const byId = new Map(items.map((todo) => [todo.id, todo]));
        const shown = new Set(matched);
        const greyed = new Set();
        for (const id of matched) {
            const seen = new Set([id]);
            for (let parent = byId.get(byId.get(id).parentId); parent && !seen.has(parent.id); parent = byId.get(parent.parentId)) {
                seen.add(parent.id);
                if (!matched.has(parent.id)) { shown.add(parent.id); greyed.add(parent.id); }
                else shown.add(parent.id);
            }
        }
        const parents = new Set(items.filter((todo) => shown.has(todo.id) && todo.parentId !== null && shown.has(todo.parentId)).map((todo) => todo.parentId));
        return treeRows(items.filter((todo) => shown.has(todo.id)), layout.sort, {
            expanded: layout.expanded, forceExpanded: find.searching() ? parents : new Set(), greyedIds: greyed, matches: matched
        });
    }

    // The ids that pass the filters and the search, or null when no find is active (status bar and empty states).
    const visible = (items = source()) => (find.active() ? matchedIds(items) : null);

    return { source, rowsFor, visible, count: () => count };
}
