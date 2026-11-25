// The table view (features 4.1 and 4.3): the items of the active view as an ARIA `treegrid`.
//
// Columns: color, title, priority, state, modified, links (+ group in the virtual views). Sorting by title, priority, state, modified
// (header buttons, aria-sort) and by creation date or manual order through the sort control of the toolbar; resizable columns and
// column visibility, all stored per view (core/view-layout.js). Long titles are cut with an ellipsis and have a full tooltip.
// Subitems are nested under their parent with expand/collapse (feature 4.3, `nested`).
// The table only reads: every change goes through the managers. API as the minimal list: render, select, focusItem, focusAfterRemoval, ids.
import { EVENTS } from "../core/constants.js";
import { flatRows, treeRows } from "../core/view-rows.js";
import { GROUP_COLUMN, MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from "../core/view-layout.js";
import { formatDateTime } from "../utils/date-utils.js";
import { h, clear } from "../utils/dom-utils.js";
import { focusAfterRemoval as focusAfterRemovalIn } from "../utils/focus-utils.js";
import { t } from "../utils/i18n.js";
import { isValidColor } from "../utils/validation.js";

const SORTABLE = { title: "title", priority: "priority", state: "state", modified: "modified" };
const HEADER_KEYS = { color: "tableColColor", title: "tableColTitle", priority: "tableColPriority", state: "tableColState", modified: "tableColModified", links: "tableColLinks", [GROUP_COLUMN]: "tableColGroup" };
const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);
const REFRESH = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.VIEW_CHANGED, EVENTS.TODO_MOVED,
    EVENTS.GROUP_DELETED, EVENTS.GROUP_UPDATED, EVENTS.LAYOUT_CHANGED, EVENTS.FIND_CHANGED];

// host: the workspace element; source(): the items to show (after the view and the filters); viewLayout: core/view-layout;
// groups: StorageManager-like { getGroup(id), getGroups() } for the group names and the manual order of groups; onHeaderMenu(event, anchor): opens the column menu.
// options: nested (true: subitems under their parent), rowsFor(items, layout): replaces the row building (filters and search of 4.4).
export function createTodoTable({ host, todos, storage, events, source, viewLayout, nested = false, rowsFor = null, onHeaderMenu = null, onPreview = null, onActionMenu = null, onDelete = null, dragSource = null, dropTarget = null, onRows = () => {}, emptyKey = "workspaceEmpty" }) {
    let selectedId = null;
    let columnsNow = [];
    const wrap = h("div", { class: "todo-table", role: "treegrid", "aria-label": t("tableLabel") });
    const head = h("div", { class: "todo-head", role: "row" });
    const body = h("div", { class: "todo-body" });
    const empty = h("p", { class: "placeholder" }, emptyKey === null ? "" : t(emptyKey));
    wrap.append(head, body);
    host.append(wrap, empty);

    const groupName = (id) => storage.getGroup(id)?.name ?? "";
    const gridTemplate = (columns) => columns.filter((c) => !c.hidden).map((c) => (c.width === null ? "minmax(160px, 1fr)" : `${c.width}px`)).join(" ");

    // ---------------------------------------------------------------- header

    function renderHead(layout) {
        columnsNow = viewLayout.columnsOf(layout).filter((c) => !c.hidden);
        wrap.style.setProperty("--cols", gridTemplate(columnsNow));
        const cells = columnsNow.map((column) => {
            const sortable = SORTABLE[column.id];
            const sorted = sortable && layout.sort !== "manual" && layout.sort.column === sortable;
            const label = t(HEADER_KEYS[column.id]);
            const content = sortable
                ? h("button", { type: "button", class: "col-sort", onclick: () => toggleSort(layout, sortable) }, label, sorted ? h("span", { class: "sort-arrow", "aria-hidden": "true" }, layout.sort.direction === "asc" ? " ▲" : " ▼") : null)
                : h("span", { class: "col-label" }, column.id === "color" ? h("span", { class: "visually-hidden" }, label) : label);
            const handle = h("div", {
                class: "col-resize", role: "separator", "aria-orientation": "vertical", tabindex: "0", "aria-label": t("tableResizeColumn", [label]),
                "aria-valuenow": column.width === null ? null : String(column.width), "aria-valuemin": String(MIN_COLUMN_WIDTH), "aria-valuemax": String(MAX_COLUMN_WIDTH)
            });
            attachResize(handle, column, layout);
            return h("div", { class: "col-head", role: "columnheader", dataset: { column: column.id }, "aria-sort": sortable ? (sorted ? (layout.sort.direction === "asc" ? "ascending" : "descending") : "none") : null }, content, handle);
        });
        clear(head).append(...cells);
        head.oncontextmenu = (event) => { if (onHeaderMenu) { event.preventDefault(); onHeaderMenu(event, head); } };
        head.onkeydown = (event) => { if (onHeaderMenu && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) { event.preventDefault(); onHeaderMenu(event, event.target.closest(".col-head") ?? head); } };
    }

    // A header click sorts by that column: ascending first, descending on the second click.
    function toggleSort(layout, column) {
        const same = layout.sort !== "manual" && layout.sort.column === column;
        viewLayout.patch({ sort: { column, direction: same && layout.sort.direction === "asc" ? "desc" : "asc" } });
    }

    // Column width: drag the handle or use the arrow keys on it. The width is kept while moving and stored when it ends.
    function attachResize(handle, column, layout) {
        const apply = (width) => {
            const clamped = Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));
            columnsNow.find((c) => c.id === column.id).width = clamped;
            wrap.style.setProperty("--cols", gridTemplate(columnsNow));
            return clamped;
        };
        const current = () => handle.parentElement.getBoundingClientRect().width;
        handle.addEventListener("pointerdown", (event) => {
            event.preventDefault();
            event.stopPropagation();
            const startX = event.clientX;
            const startWidth = current();
            handle.setPointerCapture?.(event.pointerId);
            let width = startWidth;
            const move = (e) => { width = apply(startWidth + (e.clientX - startX)); };
            const stop = () => {
                handle.removeEventListener("pointermove", move);
                handle.removeEventListener("pointerup", stop);
                handle.removeEventListener("pointercancel", stop);
                viewLayout.patch({ columns: { [column.id]: { ...(layout.columns[column.id] ?? {}), width } } });
            };
            handle.addEventListener("pointermove", move);
            handle.addEventListener("pointerup", stop);
            handle.addEventListener("pointercancel", stop);
        });
        handle.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            event.stopPropagation();
            const width = apply(current() + (event.key === "ArrowRight" ? 16 : -16));
            viewLayout.patch({ columns: { [column.id]: { ...(layout.columns[column.id] ?? {}), width } } });
        });
        handle.addEventListener("click", (event) => event.stopPropagation());
    }

    // ---------------------------------------------------------------- rows

    function cell(column, todo, row) {
        switch (column.id) {
            case "color": {
                const valid = todo.color !== null && isValidColor(todo.color);
                const swatch = h("span", { class: `cell-swatch${valid ? "" : " is-default"}`, role: "img", "aria-label": valid ? t("tableColorValue", [todo.color]) : t("tableColorDefault") });
                if (valid) swatch.style.backgroundColor = todo.color;
                return h("div", { class: "cell cell-color", role: "gridcell" }, swatch);
            }
            case "title": {
                const toggle = nested && row.hasChildren
                    ? h("button", { type: "button", class: "row-toggle", tabindex: "-1", "aria-label": t(row.expanded ? "tableCollapse" : "tableExpand", [todo.title]), onclick: (event) => { event.stopPropagation(); toggleExpanded(todo.id); } }, row.expanded ? "▾" : "▸")
                    : (nested ? h("span", { class: "row-toggle-space", "aria-hidden": "true" }) : null);
                const badge = nested && row.matchInside > 0 ? h("span", { class: "match-badge" }, t(row.matchInside === 1 ? "tableMatchInsideOne" : "tableMatchInsideOther", [String(row.matchInside)])) : null;
                const text = h("span", { class: "item-title", title: todo.title }, todo.title);
                const inner = h("div", { class: "title-inner", style: nested ? `padding-inline-start: ${row.depth * 20}px` : null }, toggle, text, badge);
                const more = onActionMenu ? h("button", { type: "button", class: "row-actions", tabindex: "-1", "aria-haspopup": "menu", "aria-label": t("rowActions", [todo.title]), onclick: (event) => { event.stopPropagation(); onActionMenu(todo.id, event.currentTarget, event.currentTarget.closest(".item-row")); } }, "⋯") : null;
                return h("div", { class: "cell cell-title", role: "gridcell" }, inner, more);
            }
            case "priority": return h("div", { class: "cell", role: "gridcell" }, h("span", { class: "pill", dataset: { priority: todo.priority } }, t(`priority${todo.priority}`)));
            case "state": return h("div", { class: "cell", role: "gridcell" }, h("span", { class: "pill", dataset: { state: todo.state } }, stateLabel(todo.state)));
            case "modified": return h("div", { class: "cell cell-date", role: "gridcell" }, h("time", { datetime: todo.modifiedAt, title: todo.modifiedAt }, formatDateTime(todo.modifiedAt)));
            case "links": return h("div", { class: "cell cell-links", role: "gridcell", "aria-label": t("tableLinksCount", [String(todo.linkedItemIds.length)]) }, todo.linkedItemIds.length > 0 ? String(todo.linkedItemIds.length) : "");
            case GROUP_COLUMN: return h("div", { class: "cell cell-group", role: "gridcell" }, h("span", { title: groupName(todo.groupId) }, groupName(todo.groupId)));
            default: return h("div", { class: "cell", role: "gridcell" });
        }
    }

    function rowElement(row, index, tabStopId) {
        const { todo } = row;
        const selected = todo.id === selectedId;
        const el = h("div", {
            class: `item-row${selected ? " is-selected" : ""}${row.greyed ? " is-greyed" : ""}`, role: "row", dataset: { id: todo.id },
            "aria-level": String(row.depth + 1), "aria-rowindex": String(index + 2), "aria-selected": String(selected),
            "aria-expanded": nested && row.hasChildren ? String(row.expanded) : null,
            "aria-label": t("itemListOpen", [todo.title]), tabindex: todo.id === tabStopId ? "0" : "-1",
            onclick: () => select(todo.id),
            // Right-click: the read-only preview near the pointer. Shift+right-click is left to the action menu (feature 4.6).
            // Right-click: the read-only preview; Shift+right-click: the action menu (feature 4.6).
            oncontextmenu: (event) => { const handler = event.shiftKey ? onActionMenu : onPreview; if (!handler) return; event.preventDefault(); handler(todo.id, { x: event.clientX, y: event.clientY }, el); }
        }, columnsNow.map((column) => cell(column, todo, row)));
        dragSource?.(el, todo.id, row);
        dropTarget?.(el, todo.id, row);
        return el;
    }

    function toggleExpanded(id) {
        const layout = viewLayout.get();
        const expanded = new Set(layout.expanded);
        if (!expanded.delete(id)) expanded.add(id);
        viewLayout.patch({ expanded });
    }

    let lastRows = [];
    function render() {
        const layout = viewLayout.get();
        renderHead(layout);
        const items = source();
        const rows = rowsFor ? rowsFor(items, layout) : nested ? treeRows(items, layout.sort, { expanded: layout.expanded }) : flatRows(items, layout.sort);
        lastRows = rows;
        if (selectedId !== null && !rows.some((r) => r.todo.id === selectedId) && !items.some((i) => i.id === selectedId)) selectedId = null;
        const tabStop = rows.some((r) => r.todo.id === selectedId) ? selectedId : rows[0]?.todo.id ?? null;
        const focused = body.contains(document.activeElement) ? document.activeElement.dataset?.id : null;
        wrap.setAttribute("aria-rowcount", String(rows.length + 1));
        clear(body).append(...rows.map((row, index) => rowElement(row, index, tabStop)));
        if (focused) body.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus();
        empty.hidden = emptyKey === null || rows.length > 0;
        wrap.hidden = false;
        onRows(rows, items);
    }

    // Selects an item and tells the editor. detail.focusTitle asks the editor to select the title text.
    // Only the selection marks change (no full re-render of the rows, plan 21); a row that is not in the DOM needs a render.
    function markSelected() {
        const rows = [...body.querySelectorAll(".item-row")];
        if (!rows.some((r) => r.dataset.id === selectedId)) return false;
        for (const row of rows) {
            const on = row.dataset.id === selectedId;
            row.classList.toggle("is-selected", on);
            row.setAttribute("aria-selected", String(on));
            row.tabIndex = on ? 0 : -1;
        }
        return true;
    }

    function select(id, { focusTitle = false } = {}) {
        selectedId = id;
        if (!markSelected()) render();
        events.emit(EVENTS.TODO_SELECTED, { id, focusTitle });
    }

    // After a delete: the focus goes to the row that moved into the place, else the last one, else the table itself.
    function focusAfterRemoval(removedIndex) {
        return focusAfterRemovalIn({ items: [...body.querySelectorAll(".item-row")], removedIndex, fallback: host });
    }

    function focusItem(id) {
        body.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();
    }

    // ---------------------------------------------------------------- keyboard (the rest of the model is feature 4.9)

    body.addEventListener("keydown", (event) => {
        const row = event.target.closest?.(".item-row");
        if (!row || event.target !== row) return;
        const rows = [...body.querySelectorAll(".item-row")];
        const at = rows.indexOf(row);
        const move = (i) => { event.preventDefault(); const next = rows[Math.max(0, Math.min(rows.length - 1, i))]; for (const r of rows) r.tabIndex = -1; next.tabIndex = 0; next.focus(); };
        if (event.key === "ArrowDown") move(at + 1);
        else if (event.key === "ArrowUp") move(at - 1);
        else if (event.key === "Home") move(0);
        else if (event.key === "End") move(rows.length - 1);
        else if (event.key === "Enter") { event.preventDefault(); select(row.dataset.id); focusItem(row.dataset.id); }
        else if (onActionMenu && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) { event.preventDefault(); onActionMenu(row.dataset.id, row, row); }
        else if (event.key === "Delete" && onDelete) { event.preventDefault(); onDelete(row.dataset.id, row); }          // always with the confirmation of the delete flow
        else if (event.key === " " && onPreview) { event.preventDefault(); onPreview(row.dataset.id, row, row); }
        else if (nested && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
            const info = lastRows.find((r) => r.todo.id === row.dataset.id);
            if (!info) return;
            event.preventDefault();
            if (event.key === "ArrowRight") {
                if (info.hasChildren && !info.expanded) toggleExpanded(info.todo.id);
                else if (info.hasChildren) move(at + 1);                                  // already open: into the first child
            } else if (info.hasChildren && info.expanded) toggleExpanded(info.todo.id);
            else if (info.todo.parentId) {                                               // collapsed or leaf: to the parent
                const parentAt = rows.findIndex((r) => r.dataset.id === info.todo.parentId);
                if (parentAt >= 0) move(parentAt);
            }
        }
    });

    events.on(EVENTS.TODO_SELECTED, ({ id }) => { if (id !== selectedId) { selectedId = id; render(); } });
    for (const name of REFRESH) events.on(name, render);
    events.on(EVENTS.UNDO_PERFORMED, ({ touched }) => {
        const restored = (touched?.todos ?? []).find((id) => todos.get(id));
        if (restored) focusItem(restored);
    });
    render();
    return { render, select, focusItem, focusAfterRemoval, ids: () => lastRows.map((r) => r.todo.id), rows: () => lastRows, selectedId: () => selectedId, element: wrap };
}
