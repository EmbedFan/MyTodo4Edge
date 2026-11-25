// View revalidation after a change from another tab (feature 5.6): the screen must not keep pointing at things that are gone.
//   - the active group was deleted elsewhere: the view switches to the default group (core/active-view) and this says so:
//     "'<group>' was deleted in another tab"
//   - a group that is part of the filter was deleted: it is removed from the filter, with a short note
// A deleted open item (selection cleared, "Select an item to edit it"), an item moved to another group (the panel shows its new group),
// the rows of deleted items in the panel and an Undo toast whose step is no longer the newest are handled by the editor, the related-items
// panel and the toast itself; "Updated in another tab" is announced by the application for every reload.
import { EVENTS } from "../core/constants.js";
import { t } from "../utils/i18n.js";

export function createRevalidation({ activeView, storage, find, events, notifier }) {
    // The names of the groups as they were before the last change: a deleted group is not in the storage any more.
    let names = new Map(Object.values(storage.getGroups()).map((group) => [group.id, group.name]));
    const remember = () => { names = new Map(Object.values(storage.getGroups()).map((group) => [group.id, group.name])); };

    events.on(EVENTS.VIEW_CHANGED, (detail) => {
        if (detail.reason !== "syncDeleted" || typeof detail.from !== "string" || !detail.from.startsWith("group:")) return;
        const name = names.get(detail.from.slice(6)) ?? "";
        const message = t("revalidateGroupDeleted", [name]);
        notifier.toast({ key: "group-deleted-elsewhere", message });
        notifier.announce(message);
    });

    const cleanFilter = () => {
        const groups = storage.getGroups();
        const filtered = find.get().filters.groupIds;
        const kept = filtered.filter((id) => Object.hasOwn(groups, id));
        if (kept.length === filtered.length) return;
        find.setFilters({ groupIds: kept });
        notifier.toast({ key: "filter-group-removed", message: t("revalidateFilterGroup") });
        notifier.announce(t("revalidateFilterGroup"));
    };
    for (const name of [EVENTS.STORAGE_SYNCED, EVENTS.GROUP_DELETED, EVENTS.UNDO_PERFORMED]) events.on(name, cleanFilter);

    // The names are refreshed after every handler above has seen the old ones.
    for (const name of [EVENTS.GROUP_CREATED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.IMPORT_COMPLETED]) events.on(name, remember);
    return { remember };
}
