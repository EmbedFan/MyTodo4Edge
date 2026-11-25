// The tile view (feature 4.2): the items of the active view as cards in a responsive grid.
//
// A card shows the title, the priority and state pills, an excerpt of the comments, the number of links and of direct subitems
// ("3 subitems, 1 done"; the count opens the children in the list), in the item color with an automatic text color; in a virtual view
// a small group label switches to that group with the item selected. The grid is flat (no nesting). ARIA: a `listbox` of `option`s
// with aria-activedescendant; the arrow keys move in two dimensions. The card size is uiState.tileSize (small, medium, large).
import { EVENTS } from "../core/constants.js";
import { textColorFor } from "../core/theme.js";
import { directChildStats, flatRows } from "../core/view-rows.js";
import { groupViewKey } from "../core/views.js";
import { h, clear } from "../utils/dom-utils.js";
import { makeFocusable, pickIndexAfterRemoval } from "../utils/focus-utils.js";
import { t } from "../utils/i18n.js";
import { isValidColor } from "../utils/validation.js";

const EXCERPT_MAX = 160;
const REFRESH = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.VIEW_CHANGED, EVENTS.TODO_MOVED,
    EVENTS.GROUP_DELETED, EVENTS.GROUP_UPDATED, EVENTS.LAYOUT_CHANGED, EVENTS.FIND_CHANGED];
const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);

// The comment excerpt: whitespace collapsed, cut with an ellipsis. Plain text only.
export function excerptOf(comments, max = EXCERPT_MAX) {
    const flat = String(comments ?? "").replace(/\s+/g, " ").trim();
    const chars = Array.from(flat);
    return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : flat;      // never longer than max, the ellipsis included
}

// host: the element to fill; source(): the items to show; viewLayout: core/view-layout; settings: SettingsManager (tile size);
// activeView: core/active-view (switching to a group); rowsFor(items, layout): filters and search (4.4) may replace the order.
export function createTodoTiles({ host, todos, storage, events, source, viewLayout, settings, activeView, rowsFor = null, onPreview = null, onActionMenu = null, onDelete = null, dragSource = null, dropTarget = null, onRows = () => {}, emptyKey = "workspaceEmpty" }) {
    let selectedId = null;
    let activeId = null;
    let lastRows = [];
    const grid = h("div", { class: "todo-tiles", role: "listbox", tabindex: "0", "aria-label": t("tilesLabel") });
    const empty = h("p", { class: "placeholder" }, emptyKey === null ? "" : t(emptyKey));
    host.append(grid, empty);

    function tile(row, virtual) {
        const { todo } = row;
        const stats = directChildStats(storage.getAllTodos(), todo.id);
        const color = todo.color !== null && isValidColor(todo.color) ? todo.color : null;
        const excerpt = excerptOf(todo.comments);
        const counts = [
            todo.linkedItemIds.length > 0 ? h("span", { class: "tile-links", title: t("tableLinksCount", [String(todo.linkedItemIds.length)]) }, `🔗 ${todo.linkedItemIds.length}`) : null,
            stats.count > 0 ? h("button", { type: "button", class: "tile-subitems", tabindex: "-1", onclick: (event) => { event.stopPropagation(); openChildren(todo.id); } }, t("tileSubitems", [String(stats.count), String(stats.done)])) : null
        ];
        const el = h("div", {
            class: `item-row tile${todo.id === selectedId ? " is-selected" : ""}${color ? " has-color" : ""}`, role: "option", id: `tile-${todo.id}`, dataset: { id: todo.id },
            "aria-selected": String(todo.id === selectedId), "aria-label": t("itemListOpen", [todo.title]),
            onclick: () => { activeId = todo.id; select(todo.id); },
            oncontextmenu: (event) => { const handler = event.shiftKey ? onActionMenu : onPreview; if (!handler) return; event.preventDefault(); handler(todo.id, { x: event.clientX, y: event.clientY }, el); }
        },
            h("div", { class: "tile-title item-title", title: todo.title }, todo.title),
            h("div", { class: "tile-pills" }, h("span", { class: "pill", dataset: { priority: todo.priority } }, t(`priority${todo.priority}`)), h("span", { class: "pill", dataset: { state: todo.state } }, stateLabel(todo.state))),
            excerpt ? h("p", { class: "tile-excerpt" }, excerpt) : null,
            h("div", { class: "tile-foot" }, counts,
                virtual ? h("button", { type: "button", class: "tile-group", tabindex: "-1", title: t("tileGroupShow", [storage.getGroup(todo.groupId)?.name ?? ""]), onclick: (event) => { event.stopPropagation(); activeView.set(groupViewKey(todo.groupId)); select(todo.id); } }, storage.getGroup(todo.groupId)?.name ?? "") : null));
        if (onActionMenu) el.append(h("button", { type: "button", class: "row-actions", tabindex: "-1", "aria-haspopup": "menu", "aria-label": t("rowActions", [todo.title]), onclick: (event) => { event.stopPropagation(); onActionMenu(todo.id, event.currentTarget, grid); } }, "⋯"));
        dragSource?.(el, todo.id, row);
        dropTarget?.(el, todo.id, row);
        if (color) { el.style.backgroundColor = color; el.style.color = textColorFor(color); }
        return el;
    }

    // The count of subitems opens the children in the list: the table with the parent expanded.
    function openChildren(id) {
        const layout = viewLayout.get();
        viewLayout.patch({ mode: "list", expanded: new Set([...layout.expanded, id]) });
        select(id);
    }

    function render() {
        const layout = viewLayout.get();
        grid.dataset.size = settings.getUiState().tileSize ?? "medium";
        const items = source();
        const rows = rowsFor ? rowsFor(items, layout) : flatRows(items, layout.sort);
        lastRows = rows;
        if (selectedId !== null && !items.some((i) => i.id === selectedId)) selectedId = null;
        if (activeId === null || !rows.some((r) => r.todo.id === activeId)) activeId = selectedId && rows.some((r) => r.todo.id === selectedId) ? selectedId : rows[0]?.todo.id ?? null;
        const focused = grid.contains(document.activeElement) || document.activeElement === grid;
        clear(grid).append(...rows.map((row) => tile(row, layout.virtual)));
        grid.setAttribute("aria-activedescendant", activeId ? `tile-${activeId}` : "");
        grid.querySelector(`#tile-${CSS.escape(activeId ?? "")}`)?.classList.add("is-active");
        empty.hidden = emptyKey === null || rows.length > 0;
        grid.hidden = rows.length === 0;
        if (focused && rows.length > 0) grid.focus();
        onRows(rows, items);
    }

    function select(id, { focusTitle = false } = {}) {
        selectedId = id;
        activeId = id;
        render();
        events.emit(EVENTS.TODO_SELECTED, { id, focusTitle });
    }

    function setActive(id) {
        activeId = id;
        for (const el of grid.querySelectorAll(".tile")) el.classList.toggle("is-active", el.dataset.id === id);
        grid.setAttribute("aria-activedescendant", `tile-${id}`);
        grid.querySelector(`#tile-${CSS.escape(id)}`)?.scrollIntoView?.({ block: "nearest" });
    }

    // Two-dimensional navigation by position: left/right are the neighbours in reading order; up/down are the tile in the next row
    // whose center is closest to the active tile's center.
    function neighbour(direction) {
        const tiles = [...grid.querySelectorAll(".tile")];
        const at = tiles.findIndex((el) => el.dataset.id === activeId);
        if (at < 0) return tiles[0] ?? null;
        if (direction === "left") return tiles[Math.max(0, at - 1)];
        if (direction === "right") return tiles[Math.min(tiles.length - 1, at + 1)];
        const here = tiles[at].getBoundingClientRect();
        const cx = here.left + here.width / 2;
        const rowsByTop = [...new Set(tiles.map((el) => Math.round(el.getBoundingClientRect().top)))].sort((a, b) => a - b);
        const currentRow = rowsByTop.indexOf(Math.round(here.top));
        const target = rowsByTop[currentRow + (direction === "down" ? 1 : -1)];
        if (target === undefined) return tiles[at];
        const candidates = tiles.filter((el) => Math.round(el.getBoundingClientRect().top) === target);
        return candidates.reduce((best, el) => { const r = el.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - cx) < Math.abs(best.getBoundingClientRect().left + best.getBoundingClientRect().width / 2 - cx) ? el : best; });
    }

    grid.addEventListener("keydown", (event) => {
        const keys = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
        if (event.target !== grid) return;
        if (keys[event.key]) { event.preventDefault(); const next = neighbour(keys[event.key]); if (next) setActive(next.dataset.id); }
        else if (event.key === "Home") { event.preventDefault(); const first = grid.querySelector(".tile"); if (first) setActive(first.dataset.id); }
        else if (event.key === "End") { event.preventDefault(); const all = grid.querySelectorAll(".tile"); if (all.length) setActive(all[all.length - 1].dataset.id); }
        else if (event.key === "Enter" && activeId) { event.preventDefault(); select(activeId); }
        else if (onActionMenu && activeId && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) { event.preventDefault(); onActionMenu(activeId, grid.querySelector(`#tile-${CSS.escape(activeId)}`) ?? grid, grid); }
        else if (event.key === "Delete" && activeId && onDelete) { event.preventDefault(); onDelete(activeId, grid.querySelector(`#tile-${CSS.escape(activeId)}`) ?? grid); }
        else if (event.key === " " && activeId && onPreview) { event.preventDefault(); onPreview(activeId, grid.querySelector(`#tile-${CSS.escape(activeId)}`) ?? grid, grid); }
    });

    // After a delete: the tile that moved into the place, else the last one, else the area itself.
    function focusAfterRemoval(removedIndex) {
        const tiles = [...grid.querySelectorAll(".tile")];
        const index = pickIndexAfterRemoval(removedIndex, tiles.length);
        if (index === -1) { const area = makeFocusable(host); area.focus(); return area; }
        setActive(tiles[index].dataset.id);
        grid.focus();
        return grid;
    }

    function focusItem(id) {
        if (!grid.querySelector(`#tile-${CSS.escape(id)}`)) return;
        setActive(id);
        grid.focus();
    }

    events.on(EVENTS.TODO_SELECTED, ({ id }) => { if (id !== selectedId) { selectedId = id; activeId = id; render(); } });
    for (const name of REFRESH) events.on(name, render);
    events.on(EVENTS.UNDO_PERFORMED, ({ touched }) => {
        const restored = (touched?.todos ?? []).find((id) => todos.get(id));
        if (restored) focusItem(restored);
    });
    render();
    return { render, select, focusItem, focusAfterRemoval, ids: () => lastRows.map((r) => r.todo.id), rows: () => lastRows, selectedId: () => selectedId, element: grid };
}
