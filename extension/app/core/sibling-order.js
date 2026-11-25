// Moving an item up or down among its siblings (feature 4.6): the siblings are the items with the same group and the same parent.
// Pure; works in place on a working copy. The positions of all siblings are renumbered in steps, so equal or crowded values never
// make the order ambiguous. modifiedAt is not touched: the order of a list is not an edit of the item.
import { LIMITS } from "./constants.js";

const byOrder = (a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export function siblingsOf(todos, id) {
    const todo = Object.hasOwn(todos, id) ? todos[id] : null;
    if (!todo) return [];
    return Object.values(todos).filter((other) => other.groupId === todo.groupId && other.parentId === todo.parentId).sort(byOrder);
}

// Can it move one place up (-1) or down (+1)? Used to disable the menu entries at the ends.
export function canMoveSibling(todos, id, direction) {
    const siblings = siblingsOf(todos, id);
    const at = siblings.findIndex((todo) => todo.id === id);
    return at >= 0 && at + direction >= 0 && at + direction < siblings.length;
}

// direction: -1 (up) or +1 (down). Returns { ok: true, changed: Set<id> } (empty when already at the end) or { ok: false, reason: "notFound" }.
export function moveSibling(todos, id, direction) {
    const siblings = siblingsOf(todos, id);
    const at = siblings.findIndex((todo) => todo.id === id);
    if (at < 0) return { ok: false, reason: "notFound" };
    const to = at + direction;
    if (to < 0 || to >= siblings.length) return { ok: true, changed: new Set() };
    [siblings[at], siblings[to]] = [siblings[to], siblings[at]];
    const changed = new Set();
    siblings.forEach((todo, index) => {
        const order = (index + 1) * LIMITS.SORT_STEP;
        if (todo.sortOrder !== order) { todos[todo.id].sortOrder = order; changed.add(todo.id); }
    });
    return { ok: true, changed };
}
