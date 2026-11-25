// The related-items panel (feature 5.5): everything that belongs to the open item, on the right of the editor.
//   Subitems         the direct children in manual order
//   Linked items     with their group names
//   Items in <group> the other items of the open item's group, the open one highlighted, with a find field that searches only these items
// Each section has a header with a count and can be collapsed (the choice is kept in uiState). Choosing an item replaces the content of the
// editor and does NOT change the active group. Rows follow the keyboard rules of the other lists (Up/Down, Home/End, Enter, Space for the
// preview, Shift+F10 / Menu for the action menu); the data is redrawn from the stored state after every change, so deleted items vanish.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";

const REFRESH = [EVENTS.TODO_UPDATED, EVENTS.TODO_CREATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED, EVENTS.IMPORT_COMPLETED];
const ICONS = { new: "○", opened: "◐", done: "●" };
const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);
const SECTIONS = ["subitems", "links", "group"];

// host: #area-related; search: SearchManager; settings (optional): keeps the collapsed sections in uiState.relatedCollapsed;
// onSelect(id): the item was chosen; onPreview(id, at, opener) / onActionMenu(id, at, opener) (optional): right-click and keys.
export function createRelatedItems({ host, storage, search, events, settings = null, onSelect, onPreview = null, onActionMenu = null, dragSource = null, dropTarget = null, announce = () => {}, wordStart = () => true }) {
    let openId = null;
    let query = "";
    const collapsed = new Set(Object.entries(settings?.getUiState().relatedCollapsed ?? {}).filter(([, value]) => value === true).map(([key]) => key));

    const empty = h("p", { class: "placeholder related-empty" }, t("relatedNone"));
    const sections = Object.fromEntries(SECTIONS.map((key) => {
        const title = h("span", { class: "related-title" });
        const toggle = h("button", { type: "button", class: "related-toggle", "aria-expanded": "true", "aria-controls": `related-${key}`, onclick: () => setCollapsed(key, !collapsed.has(key)) }, h("span", { class: "related-caret", "aria-hidden": "true" }, "▾"), title);
        const list = h("ul", { class: "related-list", id: `related-${key}`, role: "listbox", "aria-labelledby": `related-h-${key}` });
        const head = h("h3", { class: "related-head", id: `related-h-${key}` }, toggle);
        return [key, { key, title, toggle, list, head, body: h("div", { class: "related-body" }, list), element: h("section", { class: `related-section related-${key}` }, head) }];
    }));
    const finder = h("input", { type: "search", class: "related-find", "aria-label": "", placeholder: "" });
    sections.group.body.prepend(finder);
    for (const section of Object.values(sections)) section.element.append(section.body);
    const content = h("div", { class: "related-content" }, ...SECTIONS.map((key) => sections[key].element));
    host.append(empty, content);

    function setCollapsed(key, value) {
        if (value) collapsed.add(key); else collapsed.delete(key);
        settings?.setUiState({ relatedCollapsed: Object.fromEntries(SECTIONS.map((k) => [k, collapsed.has(k)])) });
        paintSection(key);
    }
    function paintSection(key) {
        const section = sections[key];
        const isCollapsed = collapsed.has(key);
        section.toggle.setAttribute("aria-expanded", String(!isCollapsed));
        section.toggle.firstChild.textContent = isCollapsed ? "▸" : "▾";
        section.body.hidden = isCollapsed;
    }

    // section is part of the id: an item can be in two sections (a subitem of the same group), and ids must stay unique.
    function row(item, { selected, section }) {
        const groupName = storage.getGroup(item.groupId)?.name ?? "";
        const el = h("li", { role: "option", class: `related-row${selected ? " is-selected" : ""}`, id: `related-${section}-row-${item.id}`, tabindex: "-1", "aria-selected": String(selected), dataset: { id: item.id },
            title: item.title, onclick: () => choose(item.id),
            oncontextmenu: (event) => { const handler = event.shiftKey ? onActionMenu : onPreview; if (!handler) return; event.preventDefault(); handler(item.id, { x: event.clientX, y: event.clientY }, el); } },
            h("span", { class: "state-icon", "aria-hidden": "true" }, ICONS[item.state] ?? ""), h("span", { class: "visually-hidden" }, `${stateLabel(item.state)}: `),
            h("span", { class: "related-row-title" }, item.title), h("span", { class: "related-row-group" }, groupName));
        dragSource?.(el, item.id);
        dropTarget?.(el, item.id);
        return el;
    }

    function choose(id) { onSelect(id); }

    function render() {
        const open = openId === null ? null : storage.getTodo(openId);
        empty.hidden = open !== null;
        content.hidden = open === null;
        if (open === null) return;
        const all = Object.values(storage.getAllTodos());
        const kids = all.filter((item) => item.parentId === open.id).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
        const links = open.linkedItemIds.map((id) => storage.getTodo(id)).filter(Boolean);
        const groupName = storage.getGroup(open.groupId)?.name ?? "";
        const inGroup = all.filter((item) => item.groupId === open.groupId).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
        // The find field of the panel searches only the items of this group (never the other groups or the main list).
        const shownInGroup = query.trim() === "" ? inGroup : (() => { const ids = search.search(query, { wordStart: wordStart(), candidates: inGroup }); return inGroup.filter((item) => ids.has(item.id)); })();

        const focusedId = host.contains(document.activeElement) ? document.activeElement.dataset?.id ?? null : null;
        const fill = (key, items, countText, selectedId = null) => {
            const section = sections[key];
            section.title.textContent = countText;
            section.list.replaceChildren(...(items.length > 0 ? items.map((item) => row(item, { selected: item.id === selectedId, section: key })) : [h("li", { class: "related-none", role: "presentation" }, t("relatedNothing"))]));
        };
        fill("subitems", kids, t("relatedSubitems", [String(kids.length)]));
        fill("links", links, t("relatedLinks", [String(links.length)]));
        fill("group", shownInGroup, query.trim() === "" ? t("relatedGroup", [groupName, String(inGroup.length)]) : t("relatedGroupFiltered", [groupName, String(shownInGroup.length), String(inGroup.length)]), open.id);
        finder.setAttribute("aria-label", t("relatedFind", [groupName]));
        finder.placeholder = t("relatedFind", [groupName]);
        for (const key of SECTIONS) paintSection(key);

        // One Tab stop for the panel: the open item's row in the group section, else the first row.
        const rows = rowsAll();
        const stop = rows.find((r) => r.dataset.id === focusedId) ?? rows.find((r) => r.classList.contains("is-selected")) ?? rows[0];
        for (const r of rows) r.tabIndex = r === stop ? 0 : -1;
        if (focusedId) host.querySelector(`[data-id="${CSS.escape(focusedId)}"]`)?.focus();
    }

    const rowsAll = () => [...content.querySelectorAll(".related-row")].filter((r) => !r.closest("[hidden]"));

    // ---- keyboard
    content.addEventListener("keydown", (event) => {
        const current = event.target.closest?.(".related-row");
        if (!current || event.target !== current) return;
        const rows = rowsAll();
        const at = rows.indexOf(current);
        const move = (i) => { event.preventDefault(); const next = rows[Math.max(0, Math.min(rows.length - 1, i))]; for (const r of rows) r.tabIndex = -1; next.tabIndex = 0; next.focus(); };
        if (event.key === "ArrowDown") move(at + 1);
        else if (event.key === "ArrowUp") move(at - 1);
        else if (event.key === "Home") move(0);
        else if (event.key === "End") move(rows.length - 1);
        else if (event.key === "Enter") { event.preventDefault(); choose(current.dataset.id); }
        else if (event.key === " " && onPreview) { event.preventDefault(); onPreview(current.dataset.id, current, current); }
        else if (onActionMenu && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) { event.preventDefault(); onActionMenu(current.dataset.id, current, current); }
    });
    let announceTimer = null;
    finder.addEventListener("input", () => {
        query = finder.value;
        render();
        clearTimeout(announceTimer);
        announceTimer = setTimeout(() => announce(sections.group.list.querySelectorAll(".related-row").length === 0 ? t("findNoResults") : tPlural("findResults", sections.group.list.querySelectorAll(".related-row").length)), 500);
    });
    finder.addEventListener("keydown", (event) => { if (event.key === "Escape" && finder.value !== "") { event.preventDefault(); event.stopPropagation(); finder.value = ""; query = ""; render(); } });

    events.on(EVENTS.TODO_SELECTED, (detail) => {
        if (detail.revert) return;
        if ((detail.id ?? null) !== openId) { query = ""; finder.value = ""; }
        openId = detail.id ?? null;
        render();
    });
    for (const name of REFRESH) events.on(name, () => { if (openId !== null && !storage.getTodo(openId)) openId = null; render(); });
    render();
    return { render, openId: () => openId, element: content, finder, sections };
}
