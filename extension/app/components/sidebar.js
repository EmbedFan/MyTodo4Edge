// The sidebar (feature 3.2, plus the color and view customization of 3.4): the four virtual views above the physical groups,
// counts, "+ Add Group", a collapse button, rename in place (F2), a context menu per entry and keyboard navigation.
//
// ARIA: a `navigation` (the host) containing a `tree` of `treeitem`s with roving tabindex. Arrow keys move the focus,
// Enter or Space opens the view, F2 renames, Shift+F10 or the context-menu key opens the menu. Texts are set as text.
// The sidebar only calls managers; group changes go through GroupManager, view names and colors through SettingsManager.
import { EVENTS } from "../core/constants.js";
import { textColorFor } from "../core/theme.js";
import { countViews, groupViewKey, parseViewKey, virtualViewKey, VIRTUAL_VIEWS } from "../core/views.js";
import { h, clear } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";
import { closeContextMenu, openContextMenu } from "./context-menu.js";
import { confirmDialog } from "./dialog-base.js";
import { openColorDialog, openDeleteGroupDialog, openGroupPropertiesDialog } from "./group-dialogs.js";

const COUNT_EVENTS = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.GROUP_CREATED, EVENTS.GROUP_UPDATED,
    EVENTS.GROUP_DELETED, EVENTS.SETTINGS_CHANGED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.VIEW_CHANGED];

// host: the <nav>; appBody: the layout grid (gets data-sidebar); groups: GroupManager; settings: SettingsManager;
// activeView: core/active-view; undo: UndoManager; notifier: { toast, undoToast, announce }; storage: StorageManager.
// chooseTarget / chooseColor / editGroup / confirmDelete: the dialogs (tests replace them).
export function createSidebar({
    host, appBody, storage, settings, groups, activeView, events, undo, notifier,
    chooseTarget = openDeleteGroupDialog, chooseColor = openColorDialog, editGroup = openGroupPropertiesDialog, confirmDelete = confirmDialog, doc = document, dropHooks = null
}) {
    let renaming = null;                                   // the view key being renamed
    let collapsed = settings.getUiState().sidebarCollapsed === true;

    // ---------------------------------------------------------------- skeleton
    clear(host);
    const toggle = h("button", { type: "button", class: "sidebar-toggle", "aria-controls": "sidebar-tree", onclick: () => setCollapsed(!collapsed) }, "☰");
    const heading = h("h2", { id: "sidebar-heading" }, t("sidebarTitle"));
    const tree = h("ul", { class: "sidebar-tree", id: "sidebar-tree", role: "tree", "aria-labelledby": "sidebar-heading" });
    const add = h("button", { type: "button", class: "sidebar-add", onclick: (event) => addGroup(event.currentTarget) }, t("sidebarAddGroup"));
    host.append(h("div", { class: "sidebar-head" }, toggle, heading), tree, add);

    function setCollapsed(next) {
        collapsed = next;
        appBody.dataset.sidebar = collapsed ? "collapsed" : "expanded";
        toggle.setAttribute("aria-expanded", String(!collapsed));
        toggle.setAttribute("aria-label", t(collapsed ? "sidebarExpand" : "sidebarCollapse"));
        toggle.title = t(collapsed ? "sidebarExpand" : "sidebarCollapse");
        settings.setUiState({ sidebarCollapsed: collapsed });
    }

    // ---------------------------------------------------------------- rendering

    const countText = ({ items, subitems }) => `${tPlural("itemCount", items)} (${tPlural("subitemCount", subitems)})`;

    function entry({ key, name, color, counts, section, overview = false }) {
        const selected = key === activeView.key();
        const label = h("span", { class: "sidebar-name" }, name);
        const item = h("button", {
            type: "button", class: "sidebar-item", role: "treeitem", "aria-level": "1", "aria-selected": String(selected), tabindex: selected ? "0" : "-1",
            dataset: { key, section }, title: countText(counts),
            onclick: () => activeView.set(key),
            oncontextmenu: (event) => { event.preventDefault(); openMenu(key, { x: event.clientX, y: event.clientY }, item); }
        }, h("span", { class: "sidebar-count", "aria-hidden": "true" }, String(counts.items)),
            overview ? h("span", { class: "sidebar-overview-icon", "aria-hidden": "true" }, "☰") : null, label);
        item.setAttribute("aria-label", overview ? `${name}, ${t("sidebarOverviewLabel")}, ${countText(counts)}` : `${name}, ${countText(counts)}`);
        if (color !== null) { item.style.backgroundColor = color; item.style.color = textColorFor(color); item.classList.add("has-color"); }
        if (key === renaming) return renameRow(key, name);
        const row = h("li", { role: "none" }, item);
        dropHooks?.entry?.(item, key, row);                              // drag and drop (features 6.2, 6.6)
        return row;
    }

    function render() {
        const focusedKey = doc.activeElement?.closest?.(".sidebar-item")?.dataset.key ?? (host.contains(doc.activeElement) ? doc.activeElement?.dataset?.key : null);
        const counts = countViews(storage.getAllTodos(), storage.getGroups());
        const rows = [];
        for (const name of VIRTUAL_VIEWS) {
            const view = settings.getVirtualView(name);
            rows.push(entry({ key: virtualViewKey(name), name: view.name, color: view.color, counts: counts[name], section: "views" }));
        }
        for (const group of groups.list()) {
            rows.push(entry({ key: groupViewKey(group.id), name: group.name, color: group.color, counts: counts.byGroup[group.id] ?? { items: 0, subitems: 0 }, section: "groups", overview: group.isOverview === true }));
        }
        clear(tree).append(...rows);
        // The tree has one Tab stop: the selected entry (or the first one when the selection is hidden).
        if (!tree.querySelector('[tabindex="0"]')) tree.querySelector(".sidebar-item")?.setAttribute("tabindex", "0");
        if (focusedKey && renaming === null) tree.querySelector(`.sidebar-item[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
        add.hidden = false;
    }

    // ---------------------------------------------------------------- rename in place

    // Renaming an overview group goes through the dialog, which warns that the key changes.
    function startRename(key) {
        const parsed = parseViewKey(key);
        if (parsed.type === "group" && groups.get(parsed.id)?.isOverview === true) return openProperties(parsed.id, tree.querySelector(`.sidebar-item[data-key="${CSS.escape(key)}"]`));
        renaming = key; render(); const input = tree.querySelector(".sidebar-rename"); input?.focus(); input?.select(); }

    function renameRow(key, name) {
        const input = h("input", { type: "text", class: "sidebar-rename", value: name, maxlength: "64", "aria-label": t("sidebarRenameLabel") });
        const error = h("p", { class: "field-error", role: "alert", hidden: true });
        let settled = false;
        const finish = (focusKey) => { settled = true; renaming = null; render(); tree.querySelector(`.sidebar-item[data-key="${CSS.escape(focusKey)}"]`)?.focus(); };
        const commit = async ({ fromBlur = false } = {}) => {
            if (settled) return;
            const parsed = parseViewKey(key);
            const value = input.value;
            if (value === name) { finish(key); return; }
            const result = parsed.type === "group" ? await groups.rename(parsed.id, value) : await settings.setVirtualView(parsed.name, { name: value });
            if (result.ok) { notifier.announce(t("sidebarRenamed", [value.trim() || name])); finish(key); return; }
            const message = t(result.errorKey ?? "settingsInvalidValue");
            if (fromBlur) { notifier.announce(message, { assertive: true }); finish(key); return; }       // leaving the field with a bad name: back to the old one
            error.textContent = message;
            error.hidden = false;
            input.setAttribute("aria-invalid", "true");
        };
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") { event.preventDefault(); commit(); }
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(key); }
        });
        input.addEventListener("blur", () => commit({ fromBlur: true }));
        return h("li", { role: "none", class: "sidebar-renaming" }, input, error);
    }

    // ---------------------------------------------------------------- actions

    async function addGroup(opener) {
        const result = await groups.create();
        if (!result.ok) { notifier.announce(t(result.errorKey ?? "settingsInvalidValue"), { assertive: true }); return; }
        activeView.set(groupViewKey(result.group.id));
        notifier.announce(t("sidebarGroupAdded", [result.group.name]));
        startRename(groupViewKey(result.group.id));          // the generated name can be replaced at once
        void opener;
    }

    function openProperties(id, opener) {
        const group = groups.get(id);
        if (!group) return null;
        return editGroup({ group, opener, onSubmit: async (values) => {
            const result = await groups.update(id, values);
            if (result.ok && result.changed) {
                notifier.announce(t("groupPropertiesSaved", [result.group.name]));
                // The dialog gives the focus back to the entry it was opened from, which was redrawn.
                setTimeout(() => tree.querySelector(`.sidebar-item[data-key="${CSS.escape(groupViewKey(id))}"]`)?.focus(), 0);
            }
            return result;
        } });
    }

    function changeColor(key, opener) {
        const parsed = parseViewKey(key);
        if (parsed.type === "group") {
            const group = groups.get(parsed.id);
            return chooseColor({ title: t("sidebarColorTitle", [group.name]), color: group.color, opener, onChange: async (color) => { await groups.recolor(group.id, color); notifier.announce(t("sidebarColorChanged", [groups.get(group.id)?.name ?? ""])); } });
        }
        const view = settings.getVirtualView(parsed.name);
        return chooseColor({ title: t("sidebarColorTitle", [view.name]), color: view.color, opener, onChange: async (color) => { await settings.setVirtualView(parsed.name, { color }); notifier.announce(t("sidebarColorChanged", [settings.getVirtualView(parsed.name).name])); } });
    }

    async function deleteGroup(id, opener) {
        const group = groups.get(id);
        if (!group || !groups.canDelete(id)) return;
        if (group.isOverview === true) return deleteOverview(group, opener);
        const others = groups.normal().filter((g) => g.id !== id);
        const preferredId = settings.get("defaultGroupId");
        const targetId = await chooseTarget({ group, groups: others, counts: groups.counts(id), preferredId, opener });
        if (targetId === null) return;                                     // cancelling cancels the whole deletion
        const outcome = await groups.remove(id, targetId);
        if (!outcome.ok) { notifier.announce(t("deleteGroupFailed"), { assertive: true }); return; }
        if (activeView.key() === groupViewKey(id) || !activeView.parsed()) activeView.set(groupViewKey(targetId));
        const targetName = groups.get(targetId)?.name ?? "";
        notifier.announce(t("sidebarGroupDeleted", [group.name, targetName]));
        notifier.undoToast({ message: t("sidebarGroupDeleted", [group.name, targetName]), undo, storage, events, key: "group-deleted" });
        tree.querySelector(`.sidebar-item[data-key="${CSS.escape(activeView.key())}"]`)?.focus();
    }

    // No items to move: a plain question.
    async function deleteOverview(group, opener) {
        const confirmed = await confirmDelete({ title: t("deleteGroupTitle", [group.name]), message: t("deleteOverviewMessage"), confirmLabel: t("deleteGroupConfirm"), destructive: true, opener });
        if (!confirmed) return;
        const outcome = await groups.remove(group.id);
        if (!outcome.ok) { notifier.announce(t("deleteGroupFailed"), { assertive: true }); return; }
        const message = t("sidebarOverviewDeleted", [group.name]);
        notifier.announce(message);
        notifier.undoToast({ message, undo, storage, events, key: "group-deleted" });
        tree.querySelector(`.sidebar-item[data-key="${CSS.escape(activeView.key())}"]`)?.focus();
    }

    async function move(id, direction) {
        const result = await groups.move(id, direction);
        if (result.ok) { notifier.announce(t(direction === "up" ? "sidebarMovedUp" : "sidebarMovedDown", [groups.get(id)?.name ?? ""])); tree.querySelector(`.sidebar-item[data-key="${CSS.escape(groupViewKey(id))}"]`)?.focus(); }
    }

    function menuItems(key, opener) {
        const parsed = parseViewKey(key);
        if (parsed.type === "virtual") {
            return [
                { label: t("sidebarMenuRenameView"), onSelect: () => startRename(key) },
                { label: t("sidebarMenuColor"), onSelect: () => changeColor(key, opener) },
                { label: t("sidebarMenuReset"), onSelect: async () => { await settings.resetVirtualView(parsed.name); notifier.announce(t("sidebarViewReset")); } }
            ];
        }
        const list = groups.list();
        const index = list.findIndex((g) => g.id === parsed.id);
        return [
            { label: t("sidebarMenuRenameGroup"), onSelect: () => startRename(key) },
            { label: t("sidebarMenuColor"), onSelect: () => changeColor(key, opener) },
            { label: t("sidebarMenuProperties"), onSelect: () => openProperties(parsed.id, opener) },
            { label: t("sidebarMenuAddGroup"), onSelect: () => addGroup(opener) },
            { separator: true },
            { label: t("sidebarMenuMoveUp"), disabled: index <= 0, onSelect: () => move(parsed.id, "up") },
            { label: t("sidebarMenuMoveDown"), disabled: index < 0 || index >= list.length - 1, onSelect: () => move(parsed.id, "down") },
            { separator: true },
            { label: t("sidebarMenuDeleteGroup"), disabled: !groups.canDelete(parsed.id), onSelect: () => deleteGroup(parsed.id, opener) }
        ];
    }

    function openMenu(key, at, opener) {
        openContextMenu({ items: menuItems(key, opener), at, opener, label: t("sidebarMenuLabel") });
    }

    // ---------------------------------------------------------------- keyboard

    tree.addEventListener("keydown", (event) => {
        const items = [...tree.querySelectorAll(".sidebar-item")];
        const current = event.target.closest?.(".sidebar-item");
        if (!current) return;
        const at = items.indexOf(current);
        const focusAt = (i) => { event.preventDefault(); for (const item of items) item.tabIndex = -1; const next = items[Math.max(0, Math.min(items.length - 1, i))]; next.tabIndex = 0; next.focus(); };
        switch (event.key) {
            case "ArrowDown": focusAt(at + 1); break;
            case "ArrowUp": focusAt(at - 1); break;
            case "Home": focusAt(0); break;
            case "End": focusAt(items.length - 1); break;
            case "Enter": case " ": event.preventDefault(); activeView.set(current.dataset.key); break;
            case "F2": event.preventDefault(); startRename(current.dataset.key); break;
            case "Delete": {                                              // only a group, and the delete dialog asks first
                const parsed = parseViewKey(current.dataset.key);
                if (parsed?.type === "group") { event.preventDefault(); deleteGroup(parsed.id, current); }
                break;
            }
            case "ContextMenu": event.preventDefault(); openMenu(current.dataset.key, current, current); break;
            case "F10": if (event.shiftKey) { event.preventDefault(); openMenu(current.dataset.key, current, current); } break;
            default: break;
        }
    });

    // ---------------------------------------------------------------- live updates

    const offs = COUNT_EVENTS.map((name) => events.on(name, () => { if (renaming === null) render(); }));
    setCollapsed(collapsed);
    render();
    return {
        render, startRename, setCollapsed, isCollapsed: () => collapsed,
        destroy() { for (const off of offs.splice(0)) off(); closeContextMenu(); }
    };
}
