// Where the user is (feature 4.10): the active view and the open item are kept in `uiState.last` and in the address hash, restored at
// start, and fed into the Back / Forward history.
//   - Start: a well-formed hash whose ids exist wins; else uiState.last; a view or item that is gone falls back to the default group and no
//     selection (the active view does this itself).
//   - The hash is updated with replaceState (no browser history entries) - except when following a link (an item opened from a link, the
//     preview or the breadcrumb): then pushState, so the browser Back button returns.
//   - The hash is untrusted: it is parsed strictly and checked against the data.
import { EVENTS } from "../core/constants.js";
import { buildHash, parseHash, resolveLocation } from "../core/location.js";
import { createVisitHistory } from "../core/visit-history.js";
import { groupViewKey, itemsInView } from "../core/views.js";
import { t } from "../utils/i18n.js";

// list: the workspace views (select); storage: cached state; win: window (tests give a fake with location and history).
// notifier (optional): the toasts "Showing <group>" and the note about a cleared filter; isHidden(id): is the item hidden by the filter or search;
// clearFind(): removes them.
export function createLocationSync({ activeView, settings, storage, list, events, win = window, notifier = null, isHidden = () => false, clearFind = () => {} }) {
    const history = createVisitHistory({ exists: (id) => storage.getTodo(id) !== undefined && storage.getTodo(id) !== null });
    let selectedId = null;
    let navigating = false;                 // a move of Back / Forward / popstate: it does not record a visit
    let following = false;                  // a link is being followed: the address gets a new entry
    let applying = false;

    const here = () => ({ view: activeView.key(), item: selectedId });

    function writeAddress({ push = false } = {}) {
        const { view, item } = here();
        const hash = buildHash(view, item);
        settings.setUiState({ last: { view, itemId: item } });
        try {
            const url = new URL(win.location.href);
            if (url.hash === hash || (hash === "" && url.hash === "")) return;
            url.hash = hash;
            win.history[push ? "pushState" : "replaceState"](null, "", url);
        } catch { /* an address that cannot be changed is not a reason to fail */ }
    }

    // Opens a place: the view first, then the item (its group's view when the item is not in the shown view).
    function open({ view, item }, { record = false } = {}) {
        applying = true;
        navigating = true;
        try {
            const { view: targetView, item: targetItem } = resolveLocation({ view, item }, { groups: storage.getGroups(), todos: storage.getAllTodos() });
            if (targetView) activeView.set(targetView);
            if (targetItem) reveal(targetItem);
            if (targetItem) list.select(targetItem);
            selectedId = targetItem ?? selectedId;
            if (record && targetItem) history.visit(targetItem);
        } finally { navigating = false; applying = false; }
        writeAddress();
    }

    // The item must be in the shown list: in a group view it has to be in that group, a virtual view may not show it at all.
    function reveal(id) {
        const todo = storage.getTodo(id);
        if (!todo) return;
        const shown = itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
        if (!shown.some((item) => item.id === id)) activeView.set(groupViewKey(todo.groupId));
    }

    // At start.
    function restore() {
        const fromHash = resolveLocation(parseHash(win.location.hash), { groups: storage.getGroups(), todos: storage.getAllTodos() });
        if (fromHash.view || fromHash.item) { open(fromHash, { record: true }); return "address"; }
        const last = settings.getUiState().last ?? {};
        const item = last.itemId && storage.getTodo(last.itemId) ? last.itemId : null;
        if (item) { open({ view: last.view ?? null, item }, { record: true }); return "last"; }
        writeAddress();
        return "none";
    }

    function walk(direction) {
        const id = direction < 0 ? history.back() : history.forward();
        if (id === null) return false;
        open({ view: null, item: id });
        return true;
    }

    // A link is followed (preview, breadcrumb, parent link): open the item and give the address its own entry.
    function follow(id) {
        following = true;
        try {
            const before = activeView.key();
            reveal(id);
            const todo = storage.getTodo(id);
            if (todo && isHidden(id)) {
                clearFind();
                notifier?.toast({ key: "follow-filter", message: t("followFilterCleared", [todo.title]) });
                notifier?.announce(t("followFilterCleared", [todo.title]));
            }
            list.select(id);
            if (todo && activeView.key() !== before) {
                const name = storage.getGroup(todo.groupId)?.name ?? "";
                notifier?.toast({ key: "follow-group", message: t("followShowingGroup", [name]) });
                notifier?.announce(t("followShowingGroup", [name]));
            }
        } finally { following = false; }
    }

    events.on(EVENTS.TODO_SELECTED, (detail) => {
        if (applying) return;
        selectedId = detail.id ?? null;
        if (selectedId !== null && !navigating && !detail.revert) history.visit(selectedId);
        writeAddress({ push: following || detail.follow === true });
    });
    events.on(EVENTS.VIEW_CHANGED, () => { if (!applying) writeAddress(); });
    const dropGone = () => {
        if (selectedId !== null && !storage.getTodo(selectedId)) { selectedId = null; writeAddress(); }
    };
    for (const name of [EVENTS.TODO_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED]) events.on(name, dropGone);

    // The browser's Back / Forward (for pushed entries) and a typed or bookmarked address.
    const onHashChange = () => open(parseHash(win.location.hash), { record: true });
    win.addEventListener("hashchange", onHashChange);

    return { restore, walk, follow, history, selectedId: () => selectedId, destroy: () => win.removeEventListener("hashchange", onHashChange) };
}
