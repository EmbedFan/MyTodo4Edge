// The empty states of the workspace (feature 4.8): the view has no items (with a "+ New TODO" button), a search finds nothing (with
// [Clear search]) or the filters leave nothing (with [Clear filters]). The editor's "Select an item to edit it" is its own placeholder.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

const REFRESH = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.VIEW_CHANGED,
    EVENTS.FIND_CHANGED, EVENTS.GROUP_DELETED, EVENTS.IMPORT_COMPLETED];

// host: the workspace; find / pipeline: core/find-state; onNew(): starts a new item; focusSearch(): puts the focus in the search field.
export function createEmptyState({ host, find, pipeline, events, onNew, focusSearch = () => {} }) {
    const element = h("div", { class: "empty-state", role: "status" });
    element.hidden = true;
    host.append(element);

    function render() {
        const items = pipeline.source();
        const visible = pipeline.visible(items);
        const shown = visible === null ? items.length : visible.size;
        if (shown > 0) { element.hidden = true; element.replaceChildren(); return null; }
        const state = find.get();
        let kind;
        const actions = [];
        if (items.length === 0 && !find.searching()) {
            kind = "empty";
            element.replaceChildren(h("p", {}, t("workspaceEmpty")));
            actions.push(h("button", { type: "button", class: "primary", onclick: () => onNew() }, t("headerNewTodo")));
        } else if (find.searching()) {
            kind = "search";
            element.replaceChildren(h("p", {}, t("emptySearch", [state.text.trim()])));
            actions.push(h("button", { type: "button", onclick: () => { find.setText(""); focusSearch(); } }, t("emptyClearSearch")));
            if (Object.values(state.filters).some((v) => (Array.isArray(v) ? v.length > 0 : v === true))) actions.push(h("button", { type: "button", onclick: () => find.clearFilters() }, t("filterClear")));
        } else {
            kind = "filters";
            element.replaceChildren(h("p", {}, t("emptyFilters")));
            actions.push(h("button", { type: "button", onclick: () => find.clearFilters() }, t("filterClear")));
        }
        element.append(h("div", { class: "empty-actions" }, actions));
        element.dataset.kind = kind;
        element.hidden = false;
        return kind;
    }
    for (const name of REFRESH) events.on(name, render);
    render();
    return { render, element };
}
