// GroupManager: create, rename, recolor, reorder and delete groups (plan 4.1-4.3, feature 3.1).
//
// Every operation is ONE StorageManager.transaction (validated, written in one batch, one undo step).
// No physical group is protected: "Inbox" is only the initial default group. The virtual views (All Items, Opened, New, Done)
// are not groups and are customized through SettingsManager.
import { placeBefore } from "../core/sort-order.js";
import { EVENTS, LIMITS } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { createGroup, isNormalGroupId, isOverviewGroup, isValidKeyName, normalGroups } from "../models/group-model.js";
import { nowIso } from "../utils/date-utils.js";
import { t } from "../utils/i18n.js";
import { generateGroupName, isValidColor, sortOrderAtEnd, validateGroupName } from "../utils/validation.js";

export class GroupManager {
    #storage;
    #events;
    #now;

    // storage: StorageManager; options.now(): ISO clock (tests).
    constructor(storage, { events = eventBus, now = nowIso } = {}) {
        this.#storage = storage;
        this.#events = events;
        this.#now = now;
    }

    // ---------------------------------------------------------------- reading

    get(id) { return this.#storage.getGroup(id); }

    // All groups in sidebar order.
    list() { return Object.values(this.#storage.getGroups()).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt)); }

    // Items and subitems of a group (the sidebar tooltip "12 items (3 subitems)").
    counts(groupId) {
        let items = 0;
        let subitems = 0;
        for (const todo of Object.values(this.#storage.getAllTodos())) {
            if (todo.groupId !== groupId) continue;
            items++;
            if (todo.parentId !== null) subitems++;
        }
        return { items, subitems };
    }

    // The groups that can hold items, and the overview groups, each in sidebar order.
    normal() { return this.list().filter((group) => !isOverviewGroup(group)); }
    overviews() { return this.list().filter(isOverviewGroup); }

    // A normal group can be deleted only while another one exists to receive its items. An overview group holds no
    // items, so it can always be deleted (ask with its id).
    canDelete(id = null) {
        if (id !== null && isOverviewGroup(this.get(id))) return true;
        return normalGroups(this.#storage.getGroups()).length > 1;
    }

    // ---------------------------------------------------------------- creating and changing

    // Creates a group at the end of the list. name is optional: without it the first unused "New group n" is used.
    // Returns { ok: true, group } or { ok: false, errorKey }.
    async create({ name = null, color = null } = {}) {
        if (!isValidColor(color)) return { ok: false, errorKey: "settingsInvalidValue" };
        const groups = this.list();
        const checked = validateGroupName(name ?? generateGroupName(groups), groups);
        if (!checked.ok) return { ok: false, errorKey: checked.errorKey };
        const group = createGroup({ name: checked.value, color, sortOrder: sortOrderAtEnd(groups) }, { now: this.#now() });
        await this.#storage.transaction((tx) => {
            // Re-check inside the lock: another tab may have created the same name a moment ago.
            if (!validateGroupName(checked.value, Object.values(tx.workingGroups())).ok) throw new GroupNameTakenError();
            tx.putGroup(group, { touch: false });
        }, { label: t("undoLabelGroupCreate", [group.name]) }).catch((error) => {
            if (error instanceof GroupNameTakenError) return null;
            throw error;
        });
        const stored = this.get(group.id);
        if (!stored) return { ok: false, errorKey: "groupNameTaken" };
        this.#events.emit(EVENTS.GROUP_CREATED, { id: group.id });
        return { ok: true, group: stored };
    }

    // Returns { ok: true, group, changed } or { ok: false, errorKey | reason: "notFound" }.
    async rename(id, name) {
        const group = this.get(id);
        if (!group) return { ok: false, reason: "notFound" };
        const checked = validateGroupName(name, this.list(), id);
        if (!checked.ok) return { ok: false, errorKey: checked.errorKey };
        if (isOverviewGroup(group) && !isValidKeyName(checked.value)) return { ok: false, errorKey: "groupOverviewName" };
        return this.#change(id, (g) => { g.name = checked.value; }, t("undoLabelGroupRename", [group.name]), (tx) => {
            if (!validateGroupName(checked.value, Object.values(tx.workingGroups()), id).ok) return { ok: false, errorKey: "groupNameTaken" };
            if (isOverviewGroup(tx.getGroup(id)) && !isValidKeyName(checked.value)) return { ok: false, errorKey: "groupOverviewName" };
            return null;
        });
    }

    // Name and "Is Overview" together (the group properties dialog): one transaction, one undo step. A group can become an
    // overview group only while it holds no items and another normal group exists; if it was the default group the first
    // remaining normal group takes over. Returns { ok: true, group, changed } or { ok: false, errorKey | reason: "notFound" }.
    async update(id, { name, isOverview } = {}) {
        const group = this.get(id);
        if (!group) return { ok: false, reason: "notFound" };
        const checked = validateGroupName(name ?? group.name, this.list(), id);
        if (!checked.ok) return { ok: false, errorKey: checked.errorKey };
        const overview = isOverview ?? isOverviewGroup(group);
        if (checked.value === group.name && overview === isOverviewGroup(group)) return { ok: true, group, changed: false };

        let outcome = { ok: true };
        await this.#storage.transaction((tx) => {
            const refuse = (errorKey) => { outcome = { ok: false, errorKey }; };
            const current = tx.getGroup(id);
            if (!current) { outcome = { ok: false, reason: "notFound" }; return; }
            const groups = tx.workingGroups();
            if (!validateGroupName(checked.value, Object.values(groups), id).ok) return refuse("groupNameTaken");
            if (overview && !isValidKeyName(checked.value)) return refuse("groupOverviewName");
            if (overview && !isOverviewGroup(current)) {
                if (Object.values(tx.workingTodos()).some((todo) => todo.groupId === id)) return refuse("groupOverviewNotEmpty");
                const others = normalGroups(groups).filter((g) => g.id !== id);
                if (others.length === 0) return refuse("groupOverviewLast");
                if (tx.getSetting("defaultGroupId") === id) tx.setSetting("defaultGroupId", others[0].id);
            }
            tx.putGroup({ ...current, name: checked.value, isOverview: overview });
        }, { label: t("undoLabelGroupProperties", [group.name]) });
        if (!outcome.ok) return outcome;
        this.#events.emit(EVENTS.GROUP_UPDATED, { id, fields: ["name", "isOverview"] });
        return { ok: true, group: this.get(id), changed: true };
    }

    // color: null (follow the theme) or "#RRGGBB".
    async recolor(id, color) {
        const group = this.get(id);
        if (!group) return { ok: false, reason: "notFound" };
        if (!isValidColor(color)) return { ok: false, errorKey: "settingsInvalidValue" };
        return this.#change(id, (g) => { g.color = color; }, t("undoLabelGroupColor", [group.name]));
    }

    // Moves a group one place up or down in the sidebar order (the two neighbours swap positions).
    // Returns { ok: true } or { ok: false, reason: "atStart" | "atEnd" | "notFound" }.
    async move(id, direction) {
        if (direction !== "up" && direction !== "down") throw new TypeError(`Unknown direction: ${String(direction)}`);
        const groups = this.list();
        const index = groups.findIndex((g) => g.id === id);
        if (index < 0) return { ok: false, reason: "notFound" };
        const other = groups[index + (direction === "up" ? -1 : 1)];
        if (!other) return { ok: false, reason: direction === "up" ? "atStart" : "atEnd" };
        await this.#storage.transaction((tx) => {
            const a = tx.getGroup(id);
            const b = tx.getGroup(other.id);
            if (!a || !b) return;
            const order = a.sortOrder;
            tx.putGroup({ ...a, sortOrder: b.sortOrder });
            tx.putGroup({ ...b, sortOrder: order });
        }, { label: t("undoLabelGroupMove", [groups[index].name]) });
        this.#events.emit(EVENTS.GROUP_UPDATED, { id, fields: ["sortOrder"] });
        return { ok: true };
    }

    // Puts a group in front of another one (beforeId; null: at the end): gap-based sortOrder, so only this group is written; when no integer
    // gap is left the groups are renumbered with step 1024 in the same write. One transaction, one undo step (drag and drop, feature 6.6).
    // Returns { ok: true, moved } (moved: false when it already is there) or { ok: false, reason: "notFound" }.
    async reorder(id, beforeId = null) {
        const group = this.get(id);
        if (!group) return { ok: false, reason: "notFound" };
        if (beforeId !== null && !this.get(beforeId)) return { ok: false, reason: "notFound" };
        const others = this.list().filter((g) => g.id !== id);
        const current = this.list().findIndex((g) => g.id === id);
        const at = beforeId === null ? others.length : others.findIndex((g) => g.id === beforeId);
        if (at === current) return { ok: true, moved: false };
        const { order, renumber } = placeBefore(others, beforeId);
        await this.#storage.transaction((tx) => {
            tx.putGroup({ ...tx.getGroup(id), sortOrder: order });
            if (renumber) for (const [otherId, position] of renumber) tx.putGroup({ ...tx.getGroup(otherId), sortOrder: position }, { touch: false });
        }, { label: t("undoLabelGroupMove", [group.name]) });
        this.#events.emit(EVENTS.GROUP_UPDATED, { id, fields: ["sortOrder"] });
        return { ok: true, moved: true };
    }

    // ---------------------------------------------------------------- deleting

    // Deletes a group; its items (with their subitems) go to targetGroupId and are appended at the end of that group in their
    // previous order. Allowed only while more than one group exists. If the deleted group was the default group the first
    // remaining group becomes the default. One transaction, one undo step (the group comes back and the items move back).
    // An overview group holds no items: only the group goes, and targetGroupId is not used.
    // Returns { ok: true, moved, targetGroupId } or { ok: false, reason: "lastGroup" | "notFound" | "badTarget" }.
    async remove(id, targetGroupId = null) {
        const found = this.get(id);
        if (!found) return { ok: false, reason: "notFound" };
        if (isOverviewGroup(found)) {
            await this.#storage.transaction((tx) => { tx.deleteGroup(id); }, { label: t("undoLabelGroupDelete", [found.name]) });
            this.#events.emit(EVENTS.GROUP_DELETED, { id, targetGroupId: null, moved: 0 });
            return { ok: true, moved: 0, targetGroupId: null };
        }
        if (!this.canDelete()) return { ok: false, reason: "lastGroup" };
        if (targetGroupId === id || !isNormalGroupId(this.#storage.getGroups(), targetGroupId)) return { ok: false, reason: "badTarget" };

        const name = this.get(id).name;
        let moved = 0;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const inGroup = Object.values(working).filter((todo) => todo.groupId === id);
            const roots = inGroup.filter((todo) => todo.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder);
            let order = Object.values(working).filter((todo) => todo.groupId === targetGroupId && todo.parentId === null).reduce((max, todo) => Math.max(max, todo.sortOrder), 0);
            // Roots are appended after the target's last root item in their previous order; subitems keep their own order under their parent.
            for (const root of roots) { order += LIMITS.SORT_STEP; tx.putTodo({ ...root, groupId: targetGroupId, sortOrder: order }); }
            for (const todo of inGroup) if (todo.parentId !== null) tx.putTodo({ ...todo, groupId: targetGroupId });
            moved = inGroup.length;
            tx.deleteGroup(id);
            if (tx.getSetting("defaultGroupId") === id) {
                const remaining = normalGroups(tx.workingGroups());
                tx.setSetting("defaultGroupId", remaining[0]?.id ?? null);
            }
        }, { label: t("undoLabelGroupDelete", [name]) });
        this.#events.emit(EVENTS.GROUP_DELETED, { id, targetGroupId, moved });
        if (moved > 0) this.#events.emit(EVENTS.TODO_MOVED, { ids: [], groupId: targetGroupId });
        return { ok: true, moved, targetGroupId };
    }

    // ---------------------------------------------------------------- internals

    async #change(id, mutate, label, extraCheck = null) {
        let outcome = { ok: true };
        await this.#storage.transaction((tx) => {
            const group = tx.getGroup(id);
            if (!group) { outcome = { ok: false, reason: "notFound" }; return; }
            const refusal = extraCheck?.(tx);
            if (refusal) { outcome = refusal; return; }
            const next = { ...group };
            mutate(next);
            tx.putGroup(next);
        }, { label });
        if (!outcome.ok) return outcome;
        const group = this.get(id);
        this.#events.emit(EVENTS.GROUP_UPDATED, { id });
        return { ok: true, group };
    }
}

class GroupNameTakenError extends Error {}
