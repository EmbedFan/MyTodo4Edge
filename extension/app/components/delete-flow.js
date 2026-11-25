// Deleting an item (features 2.6 and 2.7): a confirmation dialog, one transaction, a toast with Undo, and the focus rules
// (after a delete the focus goes to the next item, else the previous one, else the list).
// An item with children first asks what happens to them (feature 2.7, chooseChildMode); nothing is ever deleted silently.
import { confirmDialog } from "./dialog-base.js";
import { t } from "../utils/i18n.js";
import { reasonMessageKey } from "../core/relationship-rules.js";

// todos: TodoManager; list: the item list (ids(), focusAfterRemoval()); notifier: toast/announce; undo: UndoManager;
// chooseChildMode(todo, counts): Promise<{ children, newParentId? } | null> (null = cancelled); confirm: tests replace the dialog.
export function createDeleteFlow({ todos, storage, list, notifier, undo, events, chooseChildMode = null, confirm = confirmDialog }) {
    let running = false;
    return {
        // Returns { ok: true, removed } | { ok: false, reason } ("cancelled" when the user said no).
        async run(id, { opener } = {}) {
            if (running) return { ok: false, reason: "busy" };
            const todo = todos.get(id);
            if (!todo) return { ok: false, reason: "notFound" };
            running = true;
            try {
                let options = {};
                const kids = todos.childCount(id);
                if (kids > 0) {
                    const choice = chooseChildMode ? await chooseChildMode(todo, { children: kids, descendants: todos.descendantCount(id) }, { opener }) : null;
                    if (choice === null) return { ok: false, reason: "cancelled" };
                    options = choice;
                } else {
                    const confirmed = await confirm({ title: t("deleteTitle"), message: t("deleteMessage", [todo.title]), confirmLabel: t("deleteConfirm"), destructive: true, opener });
                    if (!confirmed) return { ok: false, reason: "cancelled" };
                }

                const removedIndex = list.ids().indexOf(id);
                const outcome = await todos.remove(id, options);
                if (!outcome.ok) {
                    notifier.announce(t(outcome.reason === "hasChildren" ? "deleteFailed" : reasonMessageKey(outcome.reason)), { assertive: true });
                    return outcome;
                }
                list.focusAfterRemoval(removedIndex);
                notifier.announce(t("announceDeleted", [todo.title]));
                notifier.undoToast({ message: t("deletedToast", [todo.title]), undo, storage, events, key: "deleted" });
                return outcome;
            } finally {
                running = false;
            }
        }
    };
}
