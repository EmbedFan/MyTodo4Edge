// Every relationship rule in one pure module (plan 3.2, 11.1-11.3, 14.4).
//
// Used by the managers, by the transaction validation and by the integrity check, so the rules
// exist exactly once. No storage, no DOM, no clock: functions work on `todos`, the plain
// object { <id>: todo } that is stored under the `todos` key.
//
// Functions that change data change `todos` IN PLACE (the caller passes the transaction's working
// copy) and return { ok: true, changed } where `changed` is a Set of ids whose records were
// modified; the transaction sets `modifiedAt` for them. A refused change leaves `todos` untouched and
// returns { ok: false, reason } with one of REASONS; reasonMessageKey(reason) names the message.
import { LIMITS, STATES } from "./constants.js";

export const REASONS = Object.freeze({
    NOT_FOUND: "notFound",
    SELF: "self",
    CYCLE: "cycle",
    DIFFERENT_GROUP: "differentGroup",
    TOO_DEEP: "tooDeep",
    SUBITEM_MOVE: "subitemMove",
    INVALID_PARENT: "invalidParent",
    SELF_LINK: "selfLink",
    DUPLICATE_LINK: "duplicateLink",
    NOT_LINKED: "notLinked",
    CLOSED_BY_PARENT: "closedByParent"
});

export function reasonMessageKey(reason) {
    return `relReason${reason[0].toUpperCase()}${reason.slice(1)}`;
}

const ok = (changed = new Set()) => ({ ok: true, changed });
const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });

// Own properties only: ids from imported data must never reach Object.prototype.
const get = (todos, id) => (typeof id === "string" && Object.hasOwn(todos, id) ? todos[id] : undefined);

// ------------------------------------------------------------------ hierarchy queries

// Map parentId -> [child ids], for parents that exist.
export function buildChildIndex(todos) {
    const index = new Map();
    for (const todo of Object.values(todos)) {
        if (todo.parentId !== null && get(todos, todo.parentId)) {
            if (!index.has(todo.parentId)) index.set(todo.parentId, []);
            index.get(todo.parentId).push(todo.id);
        }
    }
    return index;
}

export function childrenOf(todos, id, index = buildChildIndex(todos)) {
    return [...(index.get(id) ?? [])];
}

// All descendants, breadth first, without the item itself. Safe on damaged data (cycles).
export function descendantsOf(todos, id, index = buildChildIndex(todos)) {
    const seen = new Set([id]);
    const result = [];
    const queue = [id];
    for (let i = 0; i < queue.length; i++) {
        for (const child of index.get(queue[i]) ?? []) {
            if (!seen.has(child)) { seen.add(child); queue.push(child); result.push(child); }
        }
    }
    return result;
}

// Number of levels in the subtree: a leaf is 1, an item with children but no grandchildren is 2.
export function subtreeHeight(todos, id, index = buildChildIndex(todos)) {
    const seen = new Set([id]);
    let level = [id];
    let height = 0;
    while (level.length > 0) {
        height++;
        const next = [];
        for (const current of level) {
            for (const child of index.get(current) ?? []) {
                if (!seen.has(child)) { seen.add(child); next.push(child); }
            }
        }
        level = next;
    }
    return height;
}

// Parent, grandparent, ... nearest first, for the breadcrumb. Stops at a missing parent or a cycle.
export function ancestorsOf(todos, id) {
    const result = [];
    const seen = new Set([id]);
    let current = get(todos, id);
    while (current && current.parentId !== null) {
        const parent = get(todos, current.parentId);
        if (!parent || seen.has(parent.id)) break;
        result.push(parent.id);
        seen.add(parent.id);
        current = parent;
    }
    return result;
}

// Level of an item: a root item is level 1.
export function depthOf(todos, id) {
    return ancestorsOf(todos, id).length + 1;
}

// ------------------------------------------------------------------ parent and child

// Can `childId` get `parentId` as its parent (null = make it a root item)?
export function checkParent(todos, childId, parentId, index) {
    const child = get(todos, childId);
    if (!child) return refuse(REASONS.NOT_FOUND);
    if (parentId === null) return ok();
    if (parentId === childId) return refuse(REASONS.SELF);
    const parent = get(todos, parentId);
    if (!parent) return refuse(REASONS.NOT_FOUND);
    if (ancestorsOf(todos, parentId).includes(childId)) return refuse(REASONS.CYCLE);
    if (parent.groupId !== child.groupId) return refuse(REASONS.DIFFERENT_GROUP);
    if (depthOf(todos, parentId) + subtreeHeight(todos, childId, index) > LIMITS.MAX_DEPTH) return refuse(REASONS.TOO_DEEP);
    return ok();
}

// Does the stored Done-cascade marker of this item still make sense? It does when the item has both
// fields, the marked parent is an ancestor, and that ancestor is Done.
export function isCascadeMarkerValid(todos, todo) {
    if (todo.closedByParentId === null || todo.stateBeforeClose === null) return false;
    const closer = get(todos, todo.closedByParentId);
    return !!closer && closer.state === STATES.DONE && ancestorsOf(todos, todo.id).includes(closer.id);
}

// Clears markers that no longer match the hierarchy. Returns the Set of ids that changed.
export function clearStaleMarkers(todos, ids = Object.keys(todos)) {
    const changed = new Set();
    for (const id of ids) {
        const todo = get(todos, id);
        if (!todo) continue;
        const hasMarker = todo.closedByParentId !== null || todo.stateBeforeClose !== null;
        if (hasMarker && !isCascadeMarkerValid(todos, todo)) {
            todo.closedByParentId = null;
            todo.stateBeforeClose = null;
            changed.add(id);
        }
    }
    return changed;
}

// Gives `childId` a new parent (or none). The moved item keeps its state; its cascade markers
// (and those of its subtree) are cleared when they no longer apply. The caller sets sortOrder.
export function setParent(todos, childId, parentId) {
    const check = checkParent(todos, childId, parentId);
    if (!check.ok) return check;
    const child = get(todos, childId);
    if (child.parentId === parentId) return ok();
    child.parentId = parentId;
    const changed = new Set([childId]);
    for (const id of clearStaleMarkers(todos, [childId, ...descendantsOf(todos, childId)])) changed.add(id);
    return ok(changed);
}

export function detach(todos, id) {
    return setParent(todos, id, null);
}

// ------------------------------------------------------------------ groups

// A subitem cannot change group alone (it must be detached first); moving a root item moves its whole subtree.
export function checkMoveToGroup(todos, id) {
    const item = get(todos, id);
    if (!item) return refuse(REASONS.NOT_FOUND);
    if (item.parentId !== null && get(todos, item.parentId)) return refuse(REASONS.SUBITEM_MOVE);
    return ok();
}

export function moveSubtreeToGroup(todos, id, groupId) {
    const check = checkMoveToGroup(todos, id);
    if (!check.ok) return check;
    const changed = new Set();
    for (const moved of [id, ...descendantsOf(todos, id)]) {
        if (todos[moved].groupId !== groupId) {
            todos[moved].groupId = groupId;
            changed.add(moved);
        }
    }
    return ok(changed);
}

// ------------------------------------------------------------------ links

// Adds the link on both sides. An already complete link is refused as a duplicate; a one-sided
// link (damaged data) is completed.
export function addLink(todos, aId, bId) {
    if (aId === bId) return refuse(REASONS.SELF_LINK);
    const a = get(todos, aId);
    const b = get(todos, bId);
    if (!a || !b) return refuse(REASONS.NOT_FOUND);
    const hasA = a.linkedItemIds.includes(bId);
    const hasB = b.linkedItemIds.includes(aId);
    if (hasA && hasB) return refuse(REASONS.DUPLICATE_LINK);
    if (!hasA) a.linkedItemIds.push(bId);
    if (!hasB) b.linkedItemIds.push(aId);
    return ok(new Set([aId, bId]));
}

// Removes the link from both sides.
export function removeLink(todos, aId, bId) {
    const a = get(todos, aId);
    const b = get(todos, bId);
    if (!a || !b) return refuse(REASONS.NOT_FOUND);
    const hadA = a.linkedItemIds.includes(bId);
    const hadB = b.linkedItemIds.includes(aId);
    if (!hadA && !hadB) return refuse(REASONS.NOT_LINKED);
    a.linkedItemIds = a.linkedItemIds.filter((id) => id !== bId);
    b.linkedItemIds = b.linkedItemIds.filter((id) => id !== aId);
    return ok(new Set([aId, bId]));
}

// Removes every reference to the given ids from the links of all other items.
export function scrubReferences(todos, removedIds) {
    const removed = new Set(removedIds);
    const changed = new Set();
    for (const todo of Object.values(todos)) {
        if (removed.has(todo.id)) continue;
        const kept = todo.linkedItemIds.filter((id) => !removed.has(id));
        if (kept.length !== todo.linkedItemIds.length) {
            todo.linkedItemIds = kept;
            changed.add(todo.id);
        }
    }
    return changed;
}

// ------------------------------------------------------------------ delete

export const CHILD_MODES = Object.freeze({ DETACH: "detach", REPARENT: "reparent", DELETE_DESCENDANTS: "deleteDescendants" });

// Deletes an item. What happens to its children is the user's choice (never silent):
//   detach            children become root items in the same group
//   reparent          children go under `newParentId` (an item of the same group outside the deleted
//                     subtree, or null for root); the depth limit applies, and nothing changes if any child is refused
//   deleteDescendants the whole subtree is deleted
// All links to the deleted items are scrubbed. Returns { ok, removed: [ids], changed } on success.
export function deleteItem(todos, id, { children = CHILD_MODES.DETACH, newParentId = null } = {}) {
    if (!Object.values(CHILD_MODES).includes(children)) throw new TypeError(`Unknown child mode: ${String(children)}`);
    const item = get(todos, id);
    if (!item) return refuse(REASONS.NOT_FOUND);

    const index = buildChildIndex(todos);
    const kids = childrenOf(todos, id, index);
    const subtree = [id, ...descendantsOf(todos, id, index)];
    const changed = new Set();

    if (children === CHILD_MODES.REPARENT && newParentId !== null && kids.length > 0) {
        if (subtree.includes(newParentId)) return refuse(REASONS.INVALID_PARENT);
        if (!get(todos, newParentId)) return refuse(REASONS.NOT_FOUND);
        // Validate every child before touching anything.
        for (const kid of kids) {
            const check = checkParent(todos, kid, newParentId, index);
            if (!check.ok) return { ...check, childId: kid };
        }
    }

    const removed = children === CHILD_MODES.DELETE_DESCENDANTS ? subtree : [id];
    const survivingKids = children === CHILD_MODES.DELETE_DESCENDANTS ? [] : kids;

    for (const kid of survivingKids) {
        todos[kid].parentId = children === CHILD_MODES.REPARENT ? newParentId : null;
        changed.add(kid);
    }
    for (const gone of removed) delete todos[gone];
    for (const scrubbed of scrubReferences(todos, removed)) changed.add(scrubbed);
    for (const kid of survivingKids) {
        for (const cleared of clearStaleMarkers(todos, [kid, ...descendantsOf(todos, kid)])) changed.add(cleared);
    }
    return { ok: true, removed, changed };
}

// ------------------------------------------------------------------ state and Done cascade

// If this item was closed by a Done parent, returns that parent's id, otherwise null.
export function closedByParentOf(todos, id) {
    const item = get(todos, id);
    if (!item || item.state !== STATES.DONE || !isCascadeMarkerValid(todos, item)) return null;
    return item.closedByParentId;
}

// A cascaded child cannot be reopened while its parent stays Done.
export function checkStateChange(todos, id, newState) {
    const item = get(todos, id);
    if (!item) return refuse(REASONS.NOT_FOUND);
    if (newState !== STATES.DONE) {
        const parentId = closedByParentOf(todos, id);
        if (parentId !== null) return refuse(REASONS.CLOSED_BY_PARENT, { parentId });
    }
    return ok();
}

// Sets the state of an item. `now` is the ISO timestamp used for doneAt.
//  - into Done: doneAt is set, and every descendant that is not Done yet is closed with the markers
//    closedByParentId (this item) and stateBeforeClose; descendants already Done are left alone
//  - out of Done: doneAt is cleared and the descendants closed by this item return to stateBeforeClose
//  - a manual change clears the item's own cascade markers
export function setState(todos, id, newState, now) {
    if (!Object.values(STATES).includes(newState)) throw new TypeError(`Unknown state: ${String(newState)}`);
    const check = checkStateChange(todos, id, newState);
    if (!check.ok) return check;
    const item = todos[id];
    if (item.state === newState) return ok();

    const changed = new Set([id]);
    if (newState === STATES.DONE) {
        item.state = STATES.DONE;
        item.doneAt = now;
        for (const dId of descendantsOf(todos, id)) {
            const d = todos[dId];
            if (d.state === STATES.DONE) continue;
            d.stateBeforeClose = d.state;
            d.closedByParentId = id;
            d.state = STATES.DONE;
            d.doneAt = now;
            changed.add(dId);
        }
    } else {
        const wasDone = item.state === STATES.DONE;
        item.state = newState;
        item.doneAt = null;
        item.closedByParentId = null;
        item.stateBeforeClose = null;
        if (wasDone) {
            for (const dId of descendantsOf(todos, id)) {
                const d = todos[dId];
                if (d.closedByParentId !== id) continue;
                d.state = d.stateBeforeClose ?? STATES.NEW;
                d.doneAt = null;
                d.closedByParentId = null;
                d.stateBeforeClose = null;
                changed.add(dId);
            }
        }
    }
    return ok(changed);
}

// ------------------------------------------------------------------ consistency check

// Finds every relationship problem in `todos`. Each entry is { code, id, ... }. The integrity check
// repairs what is listed here, and the tests use an empty result as the invariant of all operations.
// `only` (an iterable of ids) limits the check to those items; their neighbours are looked up in `todos`.
export function findProblems(todos, only = null) {
    const problems = [];
    const checked = only === null ? Object.values(todos) : [...new Set(only)].map((id) => get(todos, id)).filter(Boolean);
    for (const todo of checked) {
        const id = todo.id;

        if (todo.parentId !== null) {
            const parent = get(todos, todo.parentId);
            if (todo.parentId === id) problems.push({ code: "selfParent", id });
            else if (!parent) problems.push({ code: "danglingParent", id, parentId: todo.parentId });
            else {
                if (parent.groupId !== todo.groupId) problems.push({ code: "differentGroupParent", id, parentId: parent.id });
                // Walk up: reaching the item itself again means it is part of a cycle.
                const seen = new Set([id]);
                let cur = parent;
                let cyclic = false;
                while (cur) {
                    if (cur.id === id) { cyclic = true; break; }
                    if (seen.has(cur.id)) break;
                    seen.add(cur.id);
                    cur = get(todos, cur.parentId);
                }
                if (cyclic) problems.push({ code: "parentCycle", id });
                else if (depthOf(todos, id) > LIMITS.MAX_DEPTH) problems.push({ code: "tooDeep", id });
            }
        }

        const seenLinks = new Set();
        for (const linked of todo.linkedItemIds) {
            const other = get(todos, linked);
            if (linked === id) problems.push({ code: "selfLink", id });
            else if (seenLinks.has(linked)) problems.push({ code: "duplicateLink", id, linkedId: linked });
            else if (!other) problems.push({ code: "danglingLink", id, linkedId: linked });
            else if (!other.linkedItemIds.includes(id)) problems.push({ code: "oneSidedLink", id, linkedId: linked });
            seenLinks.add(linked);
        }

        const hasMarker = todo.closedByParentId !== null || todo.stateBeforeClose !== null;
        if (hasMarker && !isCascadeMarkerValid(todos, todo)) problems.push({ code: "staleMarker", id });
    }
    return problems;
}
