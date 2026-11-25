// The floating preview (feature 4.5): a read-only look at an item that does not change the selection.
//
// Opened by a right-click (or Space) on an item. A non-modal dialog placed near the item and kept inside the window; Escape or [X] closes it
// and the focus goes back to the item. Shows the breadcrumb, created/modified, priority, state (and "Done: <date>"), the group, the comments
// (they scroll), the URLs (links; more than 5 behind "Show all (n)"), the linked items and the direct subitems with state icons.
// Buttons: Edit, Duplicate, Close. All text is set as text; links open in a new tab with rel="noopener noreferrer".
import { BREADCRUMB_SEPARATOR, breadcrumbOf } from "../core/breadcrumb.js";
import { h } from "../utils/dom-utils.js";
import { formatDateTime } from "../utils/date-utils.js";
import { getLocale, t } from "../utils/i18n.js";
import { openNonModalDialog } from "./dialog-base.js";

export const URL_PREVIEW_LIMIT = 5;
const STATE_ICONS = { new: "○", opened: "◐", done: "●" };
const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);

// storage: cached state; onEdit(id), onDuplicate(id, opener), onOpenItem(id): the actions of the buttons and of the item lists.
export function createPreview({ storage, onEdit, onDuplicate, onOpenItem, breadcrumb = null }) {
    let current = null;

    function close() { current?.close(); }

    function itemList(ids, label) {
        const todos = storage.getAllTodos();
        const list = h("ul", { class: "preview-items", "aria-label": label });
        for (const id of ids) {
            const item = todos[id];
            if (!item) continue;
            list.append(h("li", {}, h("button", { type: "button", class: "preview-item", onclick: () => { close(); onOpenItem(id); } },
                h("span", { class: "state-icon", "aria-hidden": "true" }, STATE_ICONS[item.state] ?? ""), h("span", { class: "visually-hidden" }, `${stateLabel(item.state)}: `), item.title)));
        }
        return list;
    }

    // at: { x, y } or an element; opener: gets the focus back.
    function open(id, { at, opener = document.activeElement } = {}) {
        const todos = storage.getAllTodos();
        const todo = todos[id];
        if (!todo) return null;
        close();
        const groups = storage.getGroups();
        const locale = getLocale();
        const children = Object.values(todos).filter((item) => item.parentId === id).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
        const done = children.filter((child) => child.state === "done").length;
        const titleId = `preview-title-${id.slice(0, 8)}`;

        const crumbs = breadcrumbOf(todo, todos, groups);
        // With the breadcrumb component every part but the item is a link; without it (tests) a plain line.
        let crumbLine;
        if (breadcrumb) { crumbLine = breadcrumb(todo, { onNavigate: close }); crumbLine.classList.add("preview-breadcrumb"); }
        else {
            crumbLine = h("p", { class: "preview-breadcrumb" }, crumbs.map((crumb, i) => [i > 0 ? BREADCRUMB_SEPARATOR : "", h("span", {}, crumb.kind === "group" ? crumb.name : crumb.title)]).flat());
            crumbLine.setAttribute("aria-label", t("previewBreadcrumb"));
        }

        const row = (label, value) => [h("dt", {}, label), h("dd", {}, value)];
        const facts = h("dl", { class: "preview-facts" },
            row(t("previewGroup"), groups[todo.groupId]?.name ?? ""),
            row(t("previewState"), `${STATE_ICONS[todo.state] ?? ""} ${stateLabel(todo.state)}`),
            todo.state === "done" && todo.doneAt ? row(t("previewDoneLabel"), formatDateTime(todo.doneAt, locale)) : [],
            row(t("previewPriority"), t(`priority${todo.priority}`)),
            row(t("previewCreated"), formatDateTime(todo.createdAt, locale)),
            row(t("previewModified"), formatDateTime(todo.modifiedAt, locale)));

        const sections = [];
        if (todo.comments.trim() !== "") sections.push(h("section", {}, h("h3", {}, t("previewComments")), h("div", { class: "preview-comments", tabindex: "0", role: "region", "aria-label": t("previewComments") }, todo.comments)));

        if (todo.urls.length > 0) {
            const urls = h("ul", { class: "preview-urls" });
            const showAll = h("button", { type: "button", class: "preview-more", "aria-expanded": "false" }, t("previewShowAll", [String(todo.urls.length)]));
            const entries = todo.urls.map((entry, i) => h("li", { hidden: i >= URL_PREVIEW_LIMIT }, h("a", { href: entry.url, target: "_blank", rel: "noopener noreferrer", title: entry.url }, entry.label || entry.url)));
            urls.append(...entries);
            showAll.addEventListener("click", () => { const expanded = showAll.getAttribute("aria-expanded") !== "true"; entries.forEach((li, i) => { li.hidden = !expanded && i >= URL_PREVIEW_LIMIT; }); showAll.setAttribute("aria-expanded", String(expanded)); showAll.textContent = expanded ? t("previewShowLess") : t("previewShowAll", [String(todo.urls.length)]); });
            sections.push(h("section", {}, h("h3", {}, t("previewUrls")), urls, todo.urls.length > URL_PREVIEW_LIMIT ? showAll : null));
        }
        if (todo.linkedItemIds.length > 0) sections.push(h("section", {}, h("h3", {}, t("previewLinks")), itemList(todo.linkedItemIds, t("previewLinks"))));
        if (children.length > 0) sections.push(h("section", {}, h("h3", {}, t("tileSubitems", [String(children.length), String(done)])), itemList(children.map((c) => c.id), t("previewSubitems"))));

        const closeButton = h("button", { type: "button", class: "preview-x", "aria-label": t("previewClose"), onclick: () => close() }, "×");
        const edit = h("button", { type: "button", class: "primary", onclick: () => { close(); onEdit(id); } }, t("previewEdit"));
        const duplicate = h("button", { type: "button", onclick: () => { close(); onDuplicate(id, opener); } }, t("previewDuplicate"));
        const content = [
            h("div", { class: "preview-head" }, h("h2", { id: titleId }, todo.title), closeButton), crumbLine, facts, ...sections,
            h("p", { class: "preview-hint" }, t("previewHint")),
            h("div", { class: "dialog-actions" }, duplicate, edit, h("button", { type: "button", onclick: () => close() }, t("previewClose")))
        ];
        const handle = openNonModalDialog({ content, labelledBy: titleId, opener, className: "todo-preview", onClose: () => { if (current === handle) current = null; } });
        current = handle;

        // Placement: near the point or element, inside the window.
        const dialog = handle.element;
        const rect = at instanceof Element ? at.getBoundingClientRect() : null;
        const x = rect ? rect.left + 16 : at?.x ?? 24;
        const y = rect ? rect.bottom : at?.y ?? 24;
        const margin = 8;
        dialog.style.left = `${Math.max(margin, Math.min(x, document.documentElement.clientWidth - dialog.offsetWidth - margin))}px`;
        dialog.style.top = `${Math.max(margin, Math.min(y, document.documentElement.clientHeight - dialog.offsetHeight - margin))}px`;
        return handle;
    }

    return { open, close, isOpen: () => current !== null };
}
