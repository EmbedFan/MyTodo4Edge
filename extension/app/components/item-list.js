// Minimal flat item list (feature 2.1): title, state and priority per item; a click selects the item and opens the editor.
// Phase 4 replaces this with the table and tile views. The list only reads; it never changes data.
import { EVENTS } from "../core/constants.js";
import { textColorFor } from "../core/theme.js";
import { h, clear } from "../utils/dom-utils.js";
import { focusAfterRemoval as focusAfterRemovalIn } from "../utils/focus-utils.js";
import { t } from "../utils/i18n.js";
import { isValidColor } from "../utils/validation.js";

// host: the element to fill; todos: TodoManager; storage: StorageManager; events: the event bus.
// Returns { render, select, focusItem, selectedId }.
// source(): the items to show, in order (default: all items; the active view supplies the items of its group or filter).
export function createItemList({ host, todos, storage, events, source = () => todos.list() }) {
    let selectedId = null;
    const list = h("ul", { class: "item-list", "aria-label": t("itemListLabel") });
    const empty = h("p", { class: "placeholder" }, t("workspaceEmpty"));
    host.append(list, empty);

    function row(todo) {
        const button = h("button", {
            type: "button", class: "item-row", dataset: { id: todo.id },
            "aria-label": t("itemListOpen", [todo.title]),
            "aria-current": todo.id === selectedId ? "true" : null,
            onclick: () => select(todo.id)
        },
            h("span", { class: "item-title" }, todo.title),
            h("span", { class: "pill", dataset: { state: todo.state } }, t(`state${todo.state[0].toUpperCase()}${todo.state.slice(1)}`)),
            h("span", { class: "pill", dataset: { priority: todo.priority } }, t(`priority${todo.priority}`)));
        // Only an explicit, validated color reaches CSS; null follows the theme. The text color is chosen for readability.
        if (todo.color !== null && isValidColor(todo.color)) {
            button.style.backgroundColor = todo.color;
            button.style.color = textColorFor(todo.color);
            button.classList.add("has-color");
        }
        return h("li", {}, button);
    }

    function render() {
        const items = source();
        clear(list).append(...items.map(row));
        empty.hidden = items.length > 0;
        list.hidden = items.length === 0;
        if (selectedId !== null && !items.some((item) => item.id === selectedId)) selectedId = null;
    }

    // Selects an item and tells the editor. detail.focusTitle asks the editor to select the title text.
    function select(id, { focusTitle = false } = {}) {
        selectedId = id;
        render();
        events.emit(EVENTS.TODO_SELECTED, { id, focusTitle });
    }

    // After a delete: the focus goes to the item that moved into the place, else the last one, else the list itself.
    function focusAfterRemoval(removedIndex) {
        return focusAfterRemovalIn({ items: [...list.querySelectorAll(".item-row")], removedIndex, fallback: host });
    }

    function focusItem(id) {
        list.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();
    }

    // The list follows changes of this tab and of other tabs.
    // The editor may put the selection back on the item it could not leave (an unsaved invalid draft).
    events.on(EVENTS.TODO_SELECTED, ({ id }) => { if (id !== selectedId) { selectedId = id; render(); } });
    for (const name of [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.VIEW_CHANGED, EVENTS.TODO_MOVED, EVENTS.GROUP_DELETED]) events.on(name, render);
    render();
    // After an undo the restored item gets the focus (plan 5, focus rules).
    events.on(EVENTS.UNDO_PERFORMED, ({ touched }) => {
        const restored = (touched?.todos ?? []).find((id) => todos.get(id));
        if (restored) focusItem(restored);
    });
    return { render, select, focusItem, focusAfterRemoval, ids: () => source().map((item) => item.id), selectedId: () => selectedId };
}
