// TodoManager: create and change TODO items (plan 3.1-3.5, 9.1, 17).
//
// Every operation is ONE StorageManager.transaction, so it is validated, written in one batch and undoable.
// Components never write storage; they call this manager and listen to todo:created / todo:updated.
// Rules: modifiedAt is set by the StorageManager only when something really changed (an autosave without a change
// writes nothing); doneAt is set on entering Done and cleared on leaving it.
import { moveSibling } from "../core/sibling-order.js";
import { EVENTS, LIMITS, PRIORITY_LIST, STATE_LIST } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { childrenOf, closedByParentOf, depthOf, deleteItem, descendantsOf, moveSubtreeToGroup, setState, CHILD_MODES } from "../core/relationship-rules.js";
import { duplicateItem } from "../core/duplicate.js";
import { isNormalGroupId, normalGroups } from "../models/group-model.js";
import { createTodo } from "../models/todo-model.js";
import { nowIso } from "../utils/date-utils.js";
import { newId } from "../utils/id-utils.js";
import { t } from "../utils/i18n.js";
import { deepEqual } from "../utils/object-utils.js";
import { isValidColor, validateTitle } from "../utils/validation.js";

// Fields a caller may change through update(). Relationship fields and groupId have their own operations.
const EDITABLE = Object.freeze(["title", "comments", "priority", "color", "urls", "state"]);

export class TodoManager {
    #storage;
    #settings;
    #events;
    #now;

    // storage: StorageManager; settings: SettingsManager; options.now(): ISO clock (tests).
    constructor(storage, settings, { events = eventBus, now = nowIso } = {}) {
        this.#storage = storage;
        this.#settings = settings;
        this.#events = events;
        this.#now = now;
    }

    // ---------------------------------------------------------------- reading

    get(id) { return this.#storage.getTodo(id); }

    // All items, sorted by group order and manual order. Phase 4 replaces this with the view pipeline.
    list() {
        const groups = this.#storage.getGroups();
        const groupOrder = (todo) => groups[todo.groupId]?.sortOrder ?? 0;
        return Object.values(this.#storage.getAllTodos())
            .sort((a, b) => groupOrder(a) - groupOrder(b) || a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    }

    // Direct children and the size of the whole subtree below an item (for the delete dialogs).
    childCount(id) { return childrenOf(this.#storage.getAllTodos(), id).length; }
    descendantIds(id) { return descendantsOf(this.#storage.getAllTodos(), id); }
    descendantCount(id) { return descendantsOf(this.#storage.getAllTodos(), id).length; }

    // Items that may become the new parent of the children of a deleted item: same group, outside the deleted subtree.
    reparentCandidates(id) {
        const all = this.#storage.getAllTodos();
        const item = all[id];
        if (!item) return [];
        const subtree = new Set([id, ...descendantsOf(all, id)]);
        return this.list().filter((other) => other.groupId === item.groupId && !subtree.has(other.id));
    }

    // Would remove() with these options be accepted? Nothing is changed or written. { ok: true } or { ok: false, reason }.
    checkRemove(id, { children = null, newParentId = null } = {}) {
        const working = structuredClone(this.#storage.getAllTodos());
        const result = deleteItem(working, id, { children: children ?? CHILD_MODES.DETACH, newParentId });
        return result.ok ? { ok: true } : { ok: false, reason: result.reason };
    }

    // The group a new item goes to: the given physical group, otherwise the default group, otherwise the first group.
    resolveGroupId(preferredGroupId = null) {
        const groups = this.#storage.getGroups();
        if (isNormalGroupId(groups, preferredGroupId)) return preferredGroupId;
        const defaultId = this.#settings.get("defaultGroupId");
        if (isNormalGroupId(groups, defaultId)) return defaultId;
        return normalGroups(groups)[0]?.id ?? null;
    }

    // ---------------------------------------------------------------- creating

    // Creates an item at the end of its group. Returns { ok: true, todo } or { ok: false, errorKey }.
    // fields: title, comments, priority, color, urls, state (all optional); groupId is the preferred group.
    // parentId: the new item becomes a subitem of that item: same group, last among its children, at most 10 levels (else { ok: false, reason }).
    async create({ groupId = null, parentId = null, ...fields } = {}) {
        let targetGroup = this.resolveGroupId(groupId);
        if (parentId !== null) {
            const all = this.#storage.getAllTodos();
            const parent = Object.hasOwn(all, parentId) ? all[parentId] : null;
            if (!parent) return { ok: false, reason: "notFound" };
            if (depthOf(all, parentId) + 1 > LIMITS.MAX_DEPTH) return { ok: false, reason: "tooDeep" };
            targetGroup = parent.groupId;
        }
        if (targetGroup === null) return { ok: false, errorKey: "todoNoGroup" };
        const checked = this.#checkFields(fields);
        if (!checked.ok) return checked;

        const settings = this.#settings.getAll();
        const now = this.#now();
        let todo = null;
        await this.#storage.transaction((tx) => {
            // Re-check inside the lock: another tab may have made the group an overview group.
            if (!isNormalGroupId(tx.workingGroups(), targetGroup)) return;
            const siblings = Object.values(tx.workingTodos()).filter((item) => item.groupId === targetGroup && item.parentId === parentId);
            const sortOrder = siblings.reduce((max, item) => Math.max(max, item.sortOrder), 0) + LIMITS.SORT_STEP;
            todo = createTodo({
                groupId: targetGroup,
                title: fields.title,
                state: fields.state ?? settings.newTodoState,
                priority: fields.priority ?? settings.defaultPriority,
                color: fields.color ?? settings.defaultColor ?? null,
                comments: fields.comments ?? "",
                urls: fields.urls ?? [],
                parentId,
                sortOrder
            }, { now });
            tx.putTodo(todo, { touch: false });
        }, { label: t("undoLabelCreate", [fields.title ?? t("todoDefaultTitle")]) });

        if (todo === null) return { ok: false, errorKey: "todoNoGroup" };
        this.#events.emit(EVENTS.TODO_CREATED, { id: todo.id, groupId: todo.groupId });
        return { ok: true, todo: this.#storage.getTodo(todo.id) };
    }

    // ---------------------------------------------------------------- changing

    // Changes editable fields of one item in one transaction. patch: any of EDITABLE.
    // A state change goes through the relationship rule (feature 2.8): Done closes the subitems with a marker, leaving Done
    // reopens exactly those; all of it is this one transaction and one undo step.
    // Returns { ok: true, todo, changed, ids } (changed: false when nothing differed, nothing was written; ids: every item that
    //         changed, the item itself first, then cascaded subitems)
    //      or { ok: false, errorKey | reason: "notFound" | "closedByParent" (+ parentId) }.
    async update(id, patch, { label = null } = {}) {
        const checked = this.#checkFields(patch);
        if (!checked.ok) return checked;
        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            if (!Object.hasOwn(working, id)) { outcome = { ok: false, reason: "notFound" }; return; }
            const original = structuredClone(working);
            const touched = new Set([id]);

            if (patch.state !== undefined && patch.state !== working[id].state) {
                const result = setState(working, id, patch.state, this.#now());
                if (!result.ok) { outcome = result; return; }
                for (const changedId of result.changed) touched.add(changedId);
            }
            for (const key of EDITABLE) if (key !== "state" && Object.hasOwn(patch, key) && patch[key] !== undefined) working[id][key] = patch[key];

            const ids = [id, ...[...touched].filter((other) => other !== id)].filter((other) => !deepEqual(original[other], working[other]));
            for (const changedId of ids) tx.putTodo(working[changedId]);
            outcome = { ok: true, changed: ids.length > 0, ids };
        }, { label: label ?? t("undoLabelEdit", [patch.title ?? this.#storage.getTodo(id)?.title ?? ""]) });
        if (!outcome.ok) return outcome;

        const todo = this.#storage.getTodo(id);
        if (outcome.changed) this.#events.emit(EVENTS.TODO_UPDATED, { id, fields: Object.keys(patch), ids: outcome.ids });
        return { ok: true, todo, changed: outcome.changed, ids: outcome.ids };
    }

    // The parent that closed this item by the Done cascade (the item is Done only because of it), or null.
    // While the parent stays Done the item cannot be reopened by hand.
    closedBy(id) {
        const parentId = closedByParentOf(this.#storage.getAllTodos(), id);
        return parentId === null ? null : this.#storage.getTodo(parentId);
    }

    // ---------------------------------------------------------------- moving to another group (feature 3.3)

    // Moves an item with its whole subtree to another group, appended at the end of that group's list in their previous order
    // (the moved item gets the next positions after the target's last top-level item, its subtree keeps its internal order).
    // A subitem alone cannot be moved: it is refused with reason "subitemMove" (detach it first). One transaction, one undo step.
    // Returns { ok: true, moved: [ids], groupId } (moved is empty when the item is already there) or { ok: false, reason }.
    async moveToGroup(id, groupId) {
        const current = this.#storage.getTodo(id);
        if (!current) return { ok: false, reason: "notFound" };
        const group = this.#storage.getGroup(groupId);
        if (!group) return { ok: false, reason: "groupNotFound" };
        let outcome = null;
        await this.#storage.transaction((tx) => {
            if (!isNormalGroupId(tx.workingGroups(), groupId)) { outcome = { ok: false, reason: "overviewTarget" }; return; }
            const working = tx.workingTodos();
            const result = moveSubtreeToGroup(working, id, groupId);
            if (!result.ok) { outcome = result; return; }
            if (result.changed.size === 0) { outcome = { ok: true, moved: [], groupId }; return; }
            const lastOrder = Object.values(working).filter((todo) => todo.groupId === groupId && todo.parentId === null && todo.id !== id).reduce((max, todo) => Math.max(max, todo.sortOrder), 0);
            working[id].sortOrder = lastOrder + LIMITS.SORT_STEP;                    // the moved item goes to the end; its subtree keeps its order
            for (const movedId of result.changed) tx.putTodo(working[movedId]);
            outcome = { ok: true, moved: [...result.changed], groupId };
        }, { label: t("undoLabelMove", [current.title, group.name]) });
        if (!outcome.ok) return outcome;
        if (outcome.moved.length > 0) this.#events.emit(EVENTS.TODO_MOVED, { ids: outcome.moved, groupId });
        return outcome;
    }

    // ---------------------------------------------------------------- restoring a deleted item (feature 2.10)

    // Creates an item again from its last saved version plus the editor's draft, after another tab deleted it. It gets the old id when
    // that is free (otherwise a new one), goes to its old group (or the default group) at the end of the top level, and has no links,
    // parent or subitems: those cannot be restored. One transaction, one undo step.
    // Returns { ok: true, todo, sameId } or { ok: false, errorKey | reason }.
    async restore(snapshot, fields) {
        const checked = this.#checkFields(fields);
        if (!checked.ok) return checked;
        let todo = null;
        let sameId = true;
        await this.#storage.transaction((tx) => {
            sameId = tx.getTodo(snapshot.id) === null;
            const groupId = isNormalGroupId(tx.workingGroups(), snapshot.groupId) ? snapshot.groupId : this.resolveGroupId();
            if (groupId === null) return;
            const siblings = Object.values(tx.workingTodos()).filter((item) => item.groupId === groupId && item.parentId === null);
            const sortOrder = siblings.reduce((max, item) => Math.max(max, item.sortOrder), 0) + LIMITS.SORT_STEP;
            todo = createTodo({ groupId, title: fields.title, state: fields.state, priority: fields.priority, color: fields.color, comments: fields.comments, urls: fields.urls, sortOrder },
                { id: sameId ? snapshot.id : newId(), now: this.#now() });
            todo.createdAt = snapshot.createdAt;
            tx.putTodo(todo, { touch: false });
        }, { label: t("undoLabelRestore", [fields.title]) });
        if (todo === null) return { ok: false, reason: "noGroup", errorKey: "todoNoGroup" };
        this.#events.emit(EVENTS.TODO_CREATED, { id: todo.id, groupId: todo.groupId });
        return { ok: true, todo: this.#storage.getTodo(todo.id), sameId };
    }

    // ---------------------------------------------------------------- duplicating

    // Copies an item in one transaction (one undo step). options: copyProperties, copyUrls, copyLinks, recursive (core/duplicate.js);
    // without options it is the plain Duplicate: the item alone with its properties and URLs.
    // Returns { ok: true, todo (the copy), created: [ids], movedToRoot } or { ok: false, reason }.
    async duplicate(id, options = {}) {
        const original = this.#storage.getTodo(id);
        if (!original) return { ok: false, reason: "notFound" };
        // The title text around the original comes from messages.json ("Copy of $1"), so it can be translated.
        const [titlePrefix, titleSuffix] = t("duplicateTitle", [" "]).split(" ");

        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const result = duplicateItem(working, id, options, { now: this.#now(), titlePrefix, titleSuffix });
            if (!result.ok) { outcome = result; return; }
            for (const createdId of result.created) tx.putTodo(working[createdId], { touch: false });      // createdAt equals modifiedAt
            for (const changedId of result.changed) tx.putTodo(working[changedId]);                       // renumbered siblings, back-links
            outcome = { ok: true, rootId: result.rootId, created: result.created, movedToRoot: result.movedToRoot };
        }, { label: t("undoLabelDuplicate", [original.title]) });
        if (!outcome.ok) return outcome;
        this.#events.emit(EVENTS.TODO_CREATED, { id: outcome.rootId, groupId: original.groupId, ids: outcome.created });
        return { ok: true, todo: this.#storage.getTodo(outcome.rootId), created: outcome.created, movedToRoot: outcome.movedToRoot };
    }

    // ---------------------------------------------------------------- deleting

    // Deletes an item in one transaction (one undo step) and scrubs its id from every other item's links, on both sides.
    // An item with children needs an explicit choice: options.children = "detach" | "reparent" (+ newParentId) | "deleteDescendants"
    // (feature 2.7). Without it the item is not deleted and { ok: false, reason: "hasChildren", childCount } comes back.
    // Returns { ok: true, removed: [ids], changed: [ids] } or { ok: false, reason }.
    async remove(id, { children = null, newParentId = null } = {}) {
        const current = this.#storage.getTodo(id);
        if (!current) return { ok: false, reason: "notFound" };
        const kids = this.childCount(id);
        if (kids > 0 && children === null) return { ok: false, reason: "hasChildren", childCount: kids };
        if (children !== null && !Object.values(CHILD_MODES).includes(children)) throw new TypeError(`Unknown child mode: ${String(children)}`);

        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const result = deleteItem(working, id, { children: children ?? CHILD_MODES.DETACH, newParentId });
            if (!result.ok) { outcome = result; return; }
            for (const removedId of result.removed) tx.deleteTodo(removedId);
            for (const changedId of result.changed) if (working[changedId]) tx.putTodo(working[changedId]);     // children moved, links scrubbed
            outcome = { ok: true, removed: result.removed, changed: [...result.changed].filter((changedId) => working[changedId]) };
        }, { label: t("undoLabelDelete", [current.title]) });
        if (!outcome.ok) return outcome;
        this.#events.emit(EVENTS.TODO_DELETED, { ids: outcome.removed });
        return outcome;
    }

    // Moves an item one place up (-1) or down (+1) among its siblings (same group and parent). One transaction, one undo step.
    // Returns { ok: true, moved: boolean } or { ok: false, reason: "notFound" }.
    async moveSibling(id, direction) {
        const current = this.#storage.getTodo(id);
        if (!current) return { ok: false, reason: "notFound" };
        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const result = moveSibling(working, id, direction);
            if (!result.ok) { outcome = result; return; }
            for (const changedId of result.changed) tx.putTodo(working[changedId]);
            outcome = { ok: true, moved: result.changed.size > 0, ids: [...result.changed] };
        }, { label: t("undoLabelReorder", [current.title]) });
        if (outcome.ok && outcome.moved) this.#events.emit(EVENTS.TODO_UPDATED, { id, fields: ["sortOrder"], ids: outcome.ids });
        return outcome;
    }

    setState(id, state) { return this.update(id, { state }, { label: t("undoLabelState", [this.#storage.getTodo(id)?.title ?? ""]) }); }
    setPriority(id, priority) { return this.update(id, { priority }); }

    // ---------------------------------------------------------------- internals

    #checkFields(fields) {
        if (Object.hasOwn(fields, "title") && fields.title !== undefined) {
            const title = validateTitle(fields.title);
            if (!title.ok) return { ok: false, errorKey: title.errorKey, field: "title" };
        }
        if (Object.hasOwn(fields, "priority") && fields.priority !== undefined && !PRIORITY_LIST.includes(fields.priority)) return { ok: false, errorKey: "settingsInvalidValue", field: "priority" };
        if (Object.hasOwn(fields, "state") && fields.state !== undefined && !STATE_LIST.includes(fields.state)) return { ok: false, errorKey: "settingsInvalidValue", field: "state" };
        if (Object.hasOwn(fields, "color") && fields.color !== undefined && !isValidColor(fields.color)) return { ok: false, errorKey: "settingsInvalidValue", field: "color" };
        if (Object.hasOwn(fields, "comments") && fields.comments !== undefined && typeof fields.comments !== "string") return { ok: false, errorKey: "settingsInvalidValue", field: "comments" };
        return { ok: true };
    }
}
