// Every change of the hierarchy and of the links goes through this manager (features 5.1 and 5.2): the editor, the item picker, drag and
// drop and the delete dialogs. It is built on the pure rules of core/relationship-rules.js, so a refusal always has a reason from the same
// list and a message in messages.json.
//
// Each operation is ONE transaction and therefore ONE undo step; the transaction updates modifiedAt of every item that changed
// (both sides of a link). A refused operation changes and writes nothing and returns { ok: false, reason, message }.
import { EVENTS, LIMITS } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { addLink, buildChildIndex, checkParent, descendantsOf, reasonMessageKey, removeLink, setParent } from "../core/relationship-rules.js";
import { placeBefore } from "../core/sort-order.js";
import { t } from "../utils/i18n.js";

const refusal = (reason) => ({ ok: false, reason, message: t(reasonMessageKey(reason)) });

export class RelationshipManager {
    #storage;
    #todos;
    #events;

    // storage: StorageManager; todos: TodoManager (creating a subitem is its create); events: the event bus.
    constructor(storage, todos, { events = eventBus } = {}) {
        this.#storage = storage;
        this.#todos = todos;
        this.#events = events;
    }

    // ---------------------------------------------------------------- questions (nothing is changed or written)

    // Could `childId` get `parentId` as its parent (null: no parent)? { ok: true } or { ok: false, reason, message }.
    canSetParent(childId, parentId) {
        const todos = this.#storage.getAllTodos();
        const check = checkParent(todos, childId, parentId, buildChildIndex(todos));
        return check.ok ? { ok: true } : refusal(check.reason);
    }

    // Could the two items be linked? Links may connect items of different groups.
    canLink(aId, bId) {
        const todos = this.#storage.getAllTodos();
        if (aId === bId) return refusal("selfLink");
        const a = todos[aId];
        const b = todos[bId];
        if (!a || !b) return refusal("notFound");
        return a.linkedItemIds.includes(bId) && b.linkedItemIds.includes(aId) ? refusal("duplicateLink") : { ok: true };
    }

    // ---------------------------------------------------------------- parent and child

    // Gives an existing item a parent (attach as a subitem, or reparent), or none (parentId null: detach).
    // Returns { ok: true, changed: boolean, ids } or { ok: false, reason, message }.
    async setParent(childId, parentId, { label = null } = {}) {
        const child = this.#storage.getTodo(childId);
        if (!child) return refusal("notFound");
        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const result = setParent(working, childId, parentId);
            if (!result.ok) { outcome = refusal(result.reason); return; }
            if (result.changed.size === 0) { outcome = { ok: true, changed: false, ids: [] }; return; }
            // The moved item goes to the end of its new siblings; its own subtree keeps its order.
            const siblings = Object.values(working).filter((item) => item.groupId === working[childId].groupId && item.parentId === parentId && item.id !== childId);
            working[childId].sortOrder = siblings.reduce((max, item) => Math.max(max, item.sortOrder), 0) + LIMITS.SORT_STEP;
            for (const id of result.changed) tx.putTodo(working[id]);
            outcome = { ok: true, changed: true, ids: [...result.changed] };
        }, { label: label ?? t(parentId === null ? "undoLabelDetach" : "undoLabelSetParent", [child.title]) });
        if (outcome.ok && outcome.changed) this.#events.emit(EVENTS.TODO_UPDATED, { id: childId, fields: ["parentId"], ids: outcome.ids });
        return outcome;
    }

    attach(childId, parentId) {
        return this.setParent(childId, parentId, { label: t("undoLabelAttach", [this.#storage.getTodo(childId)?.title ?? ""]) });
    }

    reparent(childId, parentId) {
        return this.setParent(childId, parentId, { label: t("undoLabelReparent", [this.#storage.getTodo(childId)?.title ?? ""]) });
    }

    detach(id) { return this.setParent(id, null); }

    // A new item directly under a parent: same group, last among its siblings, at most 10 levels. One transaction.
    // fields: as for TodoManager.create. Returns { ok: true, todo } or { ok: false, reason, message }.
    async createSubitem(parentId, fields = {}) {
        const parent = this.#storage.getTodo(parentId);
        if (!parent) return refusal("notFound");
        const outcome = await this.#todos.create({ ...fields, groupId: parent.groupId, parentId });
        return outcome.ok ? outcome : outcome.reason ? refusal(outcome.reason) : outcome;
    }

    // Puts an item at a place of the manual order: among the children of parentId (null: the top level of its group), in front of beforeId
    // (null: at the end). A different parent makes it a reorder AND a reparent at once (the rules of a parent change apply). One transaction,
    // one undo step. The position is the midpoint between the neighbours; when no integer gap is left the siblings are renumbered with step
    // 1024 in the same write (the renumbered items keep their modifiedAt, the dropped item gets a new one).
    // Returns { ok: true, changed, ids } or { ok: false, reason, message }.
    async reorder(id, { parentId = null, beforeId = null } = {}) {
        const item = this.#storage.getTodo(id);
        if (!item) return refusal("notFound");
        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const changed = new Set();
            if (working[id].parentId !== parentId) {
                const result = setParent(working, id, parentId);
                if (!result.ok) { outcome = refusal(result.reason); return; }
                for (const changedId of result.changed) changed.add(changedId);
            }
            const siblings = Object.values(working).filter((other) => other.groupId === working[id].groupId && other.parentId === parentId && other.id !== id)
                .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
            const { order, renumber } = placeBefore(siblings, beforeId);
            working[id].sortOrder = order;
            changed.add(id);
            for (const changedId of changed) tx.putTodo(working[changedId]);
            if (renumber) for (const [siblingId, position] of renumber) tx.putTodo({ ...working[siblingId], sortOrder: position }, { touch: false });
            outcome = { ok: true, changed: true, ids: [...changed, ...(renumber ? renumber.keys() : [])] };
        }, { label: t("undoLabelReorder", [item.title]) });
        if (outcome.ok) this.#events.emit(EVENTS.TODO_UPDATED, { id, fields: ["sortOrder", "parentId"], ids: outcome.ids });
        return outcome;
    }

    // The subtree an item would take along when it is moved under another parent (for the depth message and the drop menus).
    subtreeOf(id) { return [id, ...descendantsOf(this.#storage.getAllTodos(), id)]; }

    // ---------------------------------------------------------------- links

    // Adds the link on both sides in one transaction (both items get a new modifiedAt).
    async addLink(aId, bId) {
        const first = this.canLink(aId, bId);
        if (!first.ok) return first;
        const a = this.#storage.getTodo(aId);
        const b = this.#storage.getTodo(bId);
        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const result = addLink(working, aId, bId);
            if (!result.ok) { outcome = refusal(result.reason); return; }
            for (const id of result.changed) tx.putTodo(working[id]);
            outcome = { ok: true, ids: [...result.changed] };
        }, { label: t("undoLabelLink", [a.title, b.title]) });
        if (outcome.ok) {
            this.#events.emit(EVENTS.TODO_LINKED, { a: aId, b: bId });
            this.#events.emit(EVENTS.TODO_UPDATED, { id: aId, fields: ["linkedItemIds"], ids: outcome.ids });
        }
        return outcome;
    }

    // Removes the link from both sides in one transaction.
    async removeLink(aId, bId) {
        const a = this.#storage.getTodo(aId);
        const b = this.#storage.getTodo(bId);
        if (!a || !b) return refusal("notFound");
        let outcome = null;
        await this.#storage.transaction((tx) => {
            const working = tx.workingTodos();
            const result = removeLink(working, aId, bId);
            if (!result.ok) { outcome = refusal(result.reason); return; }
            for (const id of result.changed) tx.putTodo(working[id]);
            outcome = { ok: true, ids: [...result.changed] };
        }, { label: t("undoLabelUnlink", [a.title, b.title]) });
        if (outcome.ok) {
            this.#events.emit(EVENTS.TODO_UNLINKED, { a: aId, b: bId });
            this.#events.emit(EVENTS.TODO_UPDATED, { id: aId, fields: ["linkedItemIds"], ids: outcome.ids });
        }
        return outcome;
    }
}
