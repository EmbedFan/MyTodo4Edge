// The breadcrumb "Group › Parent › Item" at the top of the preview and the editor (feature 4.10). Every part except the item itself is
// clickable (the group opens that group, an ancestor opens that item). A deep path shows the group, the immediate parent and the item,
// with "…" for the levels in between: the full path is its tooltip and a click on "…" lists the hidden levels as a menu. Titles are cut
// with an ellipsis by the style sheet (the full title is the tooltip). All text is set as text.
import { BREADCRUMB_SEPARATOR, breadcrumbOf, breadcrumbText, collapseCrumbs } from "../core/breadcrumb.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { openContextMenu } from "./context-menu.js";

// storage: cached state; onGroup(groupId), onItem(itemId): what a click does. Returns build(todo, { onNavigate }) -> element.
export function createBreadcrumb({ storage, onGroup, onItem }) {
    return function build(todo, { onNavigate = () => {} } = {}) {
        const crumbs = breadcrumbOf(todo, storage.getAllTodos(), storage.getGroups());
        const { head, hidden, tail } = collapseCrumbs(crumbs);
        const label = (crumb) => (crumb.kind === "group" ? crumb.name : crumb.title);
        const go = (crumb) => { onNavigate(); if (crumb.kind === "group") onGroup(crumb.id); else onItem(crumb.id); };
        const link = (crumb) => h("button", { type: "button", class: "crumb crumb-link", title: label(crumb), onclick: () => go(crumb) }, label(crumb));
        const parts = [];
        const add = (node) => { if (parts.length > 0) parts.push(BREADCRUMB_SEPARATOR); parts.push(node); };

        for (const crumb of head) add(crumb === crumbs.at(-1) ? current(crumb) : link(crumb));
        if (hidden.length > 0) {
            const more = h("button", { type: "button", class: "crumb crumb-more", "aria-haspopup": "menu", title: breadcrumbText(crumbs),
                onclick: (event) => openContextMenu({ at: event.currentTarget, opener: event.currentTarget, label: t("breadcrumbHidden"), items: hidden.map((crumb) => ({ label: label(crumb), onSelect: () => go(crumb) })) }) }, "…");
            add(more);
        }
        for (const crumb of tail) add(crumb === crumbs.at(-1) ? current(crumb) : link(crumb));

        function current(crumb) { return h("span", { class: "crumb crumb-current", "aria-current": "location", title: label(crumb) }, label(crumb)); }
        return h("nav", { class: "breadcrumb", "aria-label": t("previewBreadcrumb"), title: breadcrumbText(crumbs) }, parts);
    };
}
