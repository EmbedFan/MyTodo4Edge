// The view of an overview group: one block per item whose comment has a KEY block for the group's name, oldest first, matching
// children inside their parent's block. Read-only: the only action is the header, which jumps to the item. Texts are set as text.
// While it is shown it replaces the table and the tiles (data-overview on the host, see layout.css) and new items are off.
// Search and filters apply to it; a search over ALL groups shows the usual result list instead.
import { EVENTS } from "../core/constants.js";
import { SCOPE_ALL } from "../core/find-state.js";
import { textColorFor } from "../core/theme.js";
import { isOverviewKey, overviewBlocks, parseViewKey } from "../core/views.js";
import { h, clear } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";
import { isValidColor } from "../utils/validation.js";

const REFRESH = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.GROUP_CREATED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED,
    EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.IMPORT_COMPLETED, EVENTS.VIEW_CHANGED, EVENTS.FIND_CHANGED];

// host: the workspace; storage: cached state; find / pipeline: core/find-state; onOpen(id): jump to the item;
// newButton (optional): the "+ New TODO" button.
export function createOverviewView({ host, storage, activeView, find, pipeline, events, onOpen, newButton = null }) {
    const heading = h("h2", { class: "overview-heading" });
    const status = h("p", { class: "overview-count", role: "status" });
    const list = h("ul", { class: "overview-list" });
    const element = h("section", { class: "overview", hidden: true }, heading, status, list);
    host.append(element);
    let blockedNew = false;

    const active = () => isOverviewKey(activeView.key(), storage.getGroups()) && !(find.searching() && find.get().scope === SCOPE_ALL);

    function block({ todo, text, children }) {
        const header = h("button", { type: "button", class: "overview-header", dataset: { id: todo.id }, onclick: () => onOpen(todo.id) },
            h("span", { class: "overview-title" }, todo.title),
            h("span", { class: "pill", dataset: { state: todo.state } }, t(`state${todo.state[0].toUpperCase()}${todo.state.slice(1)}`)),
            h("span", { class: "pill", dataset: { priority: todo.priority } }, t(`priority${todo.priority}`)));
        if (todo.color !== null && isValidColor(todo.color)) {
            header.style.backgroundColor = todo.color;
            header.style.color = textColorFor(todo.color);
            header.classList.add("has-color");
        }
        return h("li", { class: "overview-block" }, header,
            text !== "" ? h("p", { class: "overview-text" }, text) : null,
            children.length > 0 ? h("ul", { class: "overview-children" }, children.map(block)) : null);
    }

    function render() {
        const on = active();
        element.hidden = !on;
        if (on) host.dataset.overview = "true"; else delete host.dataset.overview;
        // Only what this component switched off is switched on again.
        if (newButton && on !== blockedNew) { newButton.disabled = on; blockedNew = on; }
        if (!on) { clear(list); return; }

        const group = storage.getGroup(parseViewKey(activeView.key()).id);
        const items = pipeline.source();
        const visible = pipeline.visible(items);
        const shown = visible === null ? items : items.filter((todo) => visible.has(todo.id));
        const focused = host.ownerDocument.activeElement?.closest?.(".overview-header")?.dataset.id ?? null;

        heading.textContent = group.name;
        list.setAttribute("aria-label", t("overviewListLabel", [group.name]));
        clear(list).append(...overviewBlocks(Object.fromEntries(shown.map((todo) => [todo.id, todo])), group).map(block));
        const message = shown.length > 0 ? tPlural("itemCount", shown.length)
            : items.length > 0 ? t("overviewNoMatch") : t("overviewEmpty", [group.name]);
        if (status.textContent !== message) status.textContent = message;          // announced only when it changes
        if (focused) list.querySelector(`.overview-header[data-id="${CSS.escape(focused)}"]`)?.focus();
    }

    for (const name of REFRESH) events.on(name, render);
    render();
    return { render, element, active };
}
