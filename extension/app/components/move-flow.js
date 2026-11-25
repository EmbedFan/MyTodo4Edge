// Moving an item to another group (feature 3.3): saves the open editor first (AC-69), moves the item with its whole subtree in one
// transaction, and offers [Show in group] and [Undo] in a toast. A subitem alone is refused with the reason (detach it first).
import { reasonMessageKey } from "../core/relationship-rules.js";
import { groupViewKey } from "../core/views.js";
import { t, tPlural } from "../utils/i18n.js";

// todos: TodoManager; groups: GroupManager; list: the item list; editor: { flushForOperation }; activeView: core/active-view.
export function createMoveFlow({ todos, groups, storage, list, editor, notifier, undo, events, activeView }) {
    return {
        // Returns { ok: true, moved, groupId } | { ok: false, reason }.
        async run(id, groupId) {
            if (!(await editor.flushForOperation())) return { ok: false, reason: "notSaved" };
            const outcome = await todos.moveToGroup(id, groupId);
            if (!outcome.ok) {
                notifier.announce(outcome.reason === "groupNotFound" || outcome.reason === "notFound" ? t("moveFailed") : t(reasonMessageKey(outcome.reason)), { assertive: true });
                return outcome;
            }
            if (outcome.moved.length === 0) return outcome;                         // already in that group
            const name = groups.get(groupId)?.name ?? "";
            const message = tPlural("movedToast", outcome.moved.length, [String(outcome.moved.length), name]);
            notifier.announce(message);
            notifier.undoToast({
                message, undo, storage, events, key: "moved",
                extraActions: [{ label: t("showInGroup"), onClick: () => { activeView.set(groupViewKey(groupId)); list.select(id); list.focusItem(id); } }]
            });
            return outcome;
        }
    };
}
