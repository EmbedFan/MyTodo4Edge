// Duplicate and Duplicate... (feature 2.9): saves the open editor first (AC-69), copies in one transaction, selects the copy
// with its title selected, and offers Undo in a toast.
import { DEFAULT_DUPLICATE_OPTIONS } from "../core/duplicate.js";
import { t } from "../utils/i18n.js";
import { openDuplicateDialog } from "./duplicate-dialog.js";

export const PROGRESS_THRESHOLD = 200;                 // more items than this show a "Duplicating N items..." message first

// todos: TodoManager; list: item list; editor: { flushForOperation }; chooseOptions: tests replace the dialog.
export function createDuplicateFlow({ todos, storage, list, editor, notifier, undo, events, chooseOptions = openDuplicateDialog }) {
    let running = false;
    return {
        // Returns { ok: true, todo, created } | { ok: false, reason: "cancelled" | "notSaved" | "notFound" | "busy" }.
        async run(id, { withOptions = false, opener } = {}) {
            if (running) return { ok: false, reason: "busy" };
            running = true;
            let progress = null;
            try {
                if (!(await editor.flushForOperation())) return { ok: false, reason: "notSaved" };
                const todo = todos.get(id);
                if (!todo) return { ok: false, reason: "notFound" };

                let options = DEFAULT_DUPLICATE_OPTIONS;
                if (withOptions) {
                    options = await chooseOptions({ todo, hasChildren: todos.childCount(id) > 0, opener });
                    if (options === null) return { ok: false, reason: "cancelled" };
                }
                const count = options.recursive ? todos.descendantCount(id) + 1 : 1;
                if (count > PROGRESS_THRESHOLD) progress = notifier.toast({ key: "duplicating", message: t("duplicateBusy", [String(count)]), durationMs: 0, dismissible: false });

                const outcome = await todos.duplicate(id, options);
                if (!outcome.ok) return outcome;

                list.select(outcome.todo.id, { focusTitle: true });
                const message = count > 1 ? t("duplicatedManyToast", [String(count)]) : t("duplicatedToast");
                notifier.announce(message);
                notifier.undoToast({ message: outcome.movedToRoot ? `${message} ${t("duplicateMovedToRoot")}` : message, undo, storage, events, key: "duplicated" });
                return outcome;
            } finally {
                progress?.close();
                running = false;
            }
        }
    };
}
