// The action menu of an item (feature 4.6): every item action without opening the editor.
//
// Opened with Shift+right-click, the "⋯" button of a row or tile, and the Menu key / Shift+F10 on a focused item. Entries: Edit, Duplicate,
// Duplicate…, Change state…, Move to group…, Move up, Move down, Delete. Move up/down act among siblings only: they are not offered in
// the virtual views, and they are shown disabled (with the reason as tooltip and a one-click "Use manual order" entry) while a sort column
// is active or a search/filter is showing a part of the list. Built on the generic context menu (role menu / menuitem, keyboard, focus return).
import { STATE_LIST } from "../core/constants.js";
import { normalGroups } from "../models/group-model.js";
import { canMoveSibling } from "../core/sibling-order.js";
import { t } from "../utils/i18n.js";
import { openContextMenu } from "./context-menu.js";
import { reasonMessageKey } from "../core/relationship-rules.js";

const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);

// todos: TodoManager; storage: cached state; list: workspace views; viewLayout/find: for the reorder rule;
// flows: { duplicate, move, remove }: the flows of 2.9, 3.3 and 2.6; announce(text, options).
export function createItemMenu({ todos, storage, list, viewLayout, find, flows, announce }) {
    const groupsInOrder = () => normalGroups(storage.getGroups());          // overview groups hold no items

    function stateMenu(id, at, opener) {
        const todo = todos.get(id);
        if (!todo) return;
        openContextMenu({ at, opener, label: t("actionStateMenu"),
            items: STATE_LIST.map((state) => ({ label: stateLabel(state), checked: todo.state === state, onSelect: async () => {
                if (todo.state === state) return;
                const outcome = await todos.setState(id, state);
                if (outcome.ok) announce(t("actionStateChanged", [stateLabel(state)]));
                else announce(t(reasonMessageKey(outcome.reason ?? "closedByParent")), { assertive: true });
                opener?.focus?.();
            } })) });
    }

    function groupMenu(id, at, opener) {
        const todo = todos.get(id);
        if (!todo) return;
        openContextMenu({ at, opener, label: t("actionGroupMenu"),
            items: groupsInOrder().map((group) => ({ label: group.name, checked: group.id === todo.groupId, onSelect: async () => { if (group.id !== todo.groupId) await flows.move.run(id, group.id); } })) });
    }

    // Can the order be changed by hand here? Returns { available, reason } for the entries Move up / Move down.
    function reorderState() {
        const layout = viewLayout.get();
        if (layout.virtual) return { shown: false };
        if (layout.sort !== "manual") return { shown: true, enabled: false, reason: t("actionNeedManual") };
        if (find.active()) return { shown: true, enabled: false, reason: t("actionNeedManualSearch") };
        return { shown: true, enabled: true };
    }

    function items(id, at, opener) {
        const todo = todos.get(id);
        const result = [
            { label: t("actionEdit"), onSelect: () => list.select(id, { focusTitle: true }) },
            { label: t("actionDuplicate"), onSelect: () => flows.duplicate.run(id, { opener }) },
            { label: t("actionDuplicateOptions"), onSelect: () => flows.duplicate.run(id, { withOptions: true, opener }) },
            { label: t("actionChangeState"), onSelect: () => stateMenu(id, at, opener) },
            { label: t("actionMoveToGroup"), onSelect: () => groupMenu(id, at, opener),
                disabled: todo?.parentId != null, title: todo?.parentId != null ? t("actionSubitemMove") : undefined }
        ];
        const reorder = reorderState();
        if (reorder.shown) {
            const move = (direction) => async () => {
                const outcome = await todos.moveSibling(id, direction);
                if (outcome.ok && outcome.moved) { announce(t(direction < 0 ? "actionMovedUp" : "actionMovedDown")); list.focusItem(id); }
            };
            const storageTodos = storage.getAllTodos();
            const entry = (key, direction) => ({
                label: t(key), onSelect: move(direction),
                disabled: !reorder.enabled || !canMoveSibling(storageTodos, id, direction), title: reorder.enabled ? undefined : reorder.reason
            });
            result.push({ separator: true }, entry("actionMoveUp", -1), entry("actionMoveDown", 1));
            if (!reorder.enabled) result.push({ label: t("actionUseManual"), onSelect: () => { find.clearAll(); viewLayout.patch({ sort: "manual" }); } });
        }
        result.push({ separator: true }, { label: t("actionDelete"), onSelect: () => flows.remove.run(id, { opener }) });
        return result;
    }

    // at: { x, y } or an element; opener: the element that gets the focus back.
    function open(id, at, opener) {
        if (!todos.get(id)) return null;
        return openContextMenu({ items: items(id, at, opener), at, opener, label: t("itemMenuLabel") });
    }

    return { open, items, stateMenu, groupMenu };
}
