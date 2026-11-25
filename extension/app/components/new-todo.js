// The "+ New TODO" button (feature 2.1, AC-66): creates the item, selects it, selects the title text in the editor
// and offers [Show in list] in a toast.
import { t } from "../utils/i18n.js";

// activeGroupId(): the physical group of the active view, or null in the virtual views (then the default group is used).
// clearFilters(): clears a filter or search that would hide the new item; returns true when it cleared something.
// Both arrive with the groups and views of Phases 3 and 4; until then they return null and false.
export function bindNewTodo({ button, todos, list, storage, notifier, activeGroupId = () => null, clearFilters = () => false }) {
    button.disabled = false;
    button.addEventListener("click", async () => {
        const outcome = await todos.create({ groupId: activeGroupId() });
        if (!outcome.ok) { notifier.announce(t(outcome.errorKey ?? "createFailed"), { assertive: true }); return; }
        const { todo } = outcome;
        const groupName = storage.getGroup(todo.groupId)?.name ?? "";
        const cleared = clearFilters();
        list.select(todo.id, { focusTitle: true });
        notifier.announce(t("announceCreated", [todo.title, groupName]));
        notifier.toast({
            key: "created", message: t(cleared ? "createdToastFilterCleared" : "createdToast", [groupName]),
            actionLabel: t("showInList"), onAction: () => list.focusItem(todo.id)
        });
    });
}
