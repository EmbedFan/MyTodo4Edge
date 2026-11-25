// The rows of a view (plan 7.1, 7.3; features 4.1 and 4.3): sorting and nesting. Pure functions, no DOM, no storage.
//
//   sort   "manual" or { column, direction }. Manual order is the stored sortOrder among siblings (a group's default); the
//          virtual views sort by modified date, newest first. A column sort applies among siblings, so a child never leaves its parent.
//   rows   [{ todo, depth, hasChildren, childCount, expanded, greyed, matchInside }] in display order.
import { STATES } from "./constants.js";

export const SORT_COLUMNS = Object.freeze(["title", "priority", "created", "modified", "state"]);
export const TABLE_COLUMNS = Object.freeze(["color", "title", "priority", "state", "modified", "links"]);
const STATE_ORDER = { [STATES.NEW]: 0, [STATES.OPENED]: 1, [STATES.DONE]: 2 };

export const defaultSort = (isVirtual) => (isVirtual ? { column: "modified", direction: "desc" } : "manual");

// Is this a sort value that can be applied? Anything else means the default.
export function isValidSort(sort) {
    return sort === "manual" || (sort !== null && typeof sort === "object" && SORT_COLUMNS.includes(sort.column) && (sort.direction === "asc" || sort.direction === "desc"));
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

// A comparison function for one sort. Ties fall back to the manual position, then the creation time, so the order is stable.
export function comparator(sort, { groupOrder = () => 0 } = {}) {
    const byManual = (a, b) => groupOrder(a) - groupOrder(b) || a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    if (!isValidSort(sort) || sort === "manual") return byManual;
    const sign = sort.direction === "desc" ? -1 : 1;
    const key = {
        title: (a, b) => collator.compare(a.title, b.title),
        priority: (a, b) => a.priority - b.priority,
        created: (a, b) => a.createdAt.localeCompare(b.createdAt),
        modified: (a, b) => a.modifiedAt.localeCompare(b.modifiedAt),
        state: (a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]
    }[sort.column];
    return (a, b) => sign * key(a, b) || byManual(a, b);
}

export function sortItems(items, sort, options) {
    return [...items].sort(comparator(sort, options));
}

// ---------------------------------------------------------------- rows

// Flat rows: every item once, no nesting (the plain table of feature 4.1 and the tile view).
export function flatRows(items, sort, options) {
    return sortItems(items, sort, options).map((todo) => ({ todo, depth: 0, hasChildren: false, childCount: 0, expanded: false, greyed: false, matchInside: 0 }));
}

// Nested rows: an item whose parent is also in `items` is shown under it; the others are top-level rows. The sort applies among
// siblings. expanded: Set of ids whose children are shown; forceExpanded: Set of ids that are open only now (a search is active:
// never saved); greyedIds: items that are only there because a descendant matches (shown greyed under their parent).
// matches: Set of ids that match the filter/search (used for the "N match inside" badge of a collapsed parent); null = everything matches.
export function treeRows(items, sort, { expanded = new Set(), forceExpanded = new Set(), greyedIds = new Set(), matches = null, groupOrder } = {}) {
    const present = new Map(items.map((todo) => [todo.id, todo]));
    const children = new Map();
    const roots = [];
    for (const todo of items) {
        const parent = todo.parentId !== null && present.has(todo.parentId) ? todo.parentId : null;
        if (parent === null) roots.push(todo);
        else (children.get(parent) ?? children.set(parent, []).get(parent)).push(todo);
    }
    const order = comparator(sort, { groupOrder });
    roots.sort(order);
    for (const list of children.values()) list.sort(order);

    const insideCount = (id) => {                      // matching descendants of a (collapsed) item
        let count = 0;
        const walk = (key) => { for (const kid of children.get(key) ?? []) { if (matches === null || matches.has(kid.id)) count++; walk(kid.id); } };
        walk(id);
        return count;
    };

    const rows = [];
    const visit = (todo, depth, seen) => {
        if (seen.has(todo.id)) return;                 // a damaged cycle never loops
        const kids = children.get(todo.id) ?? [];
        const open = kids.length > 0 && (expanded.has(todo.id) || forceExpanded.has(todo.id));
        rows.push({ todo, depth, hasChildren: kids.length > 0, childCount: kids.length, expanded: open, greyed: greyedIds.has(todo.id), matchInside: kids.length > 0 && !open ? insideCount(todo.id) : 0 });
        if (open) { const next = new Set(seen).add(todo.id); for (const kid of kids) visit(kid, depth + 1, next); }
    };
    for (const root of roots) visit(root, 0, new Set());
    return rows;
}

// ---------------------------------------------------------------- counting rules (plan 7.3, AC-84)

// Direct children of an item that are in `todos`, and how many of them are Done: "3 subitems, 1 done" (tiles and the preview).
export function directChildStats(todos, id) {
    let count = 0;
    let done = 0;
    for (const todo of Object.values(todos)) if (todo.parentId === id) { count++; if (todo.state === STATES.DONE) done++; }
    return { count, done };
}

// Status bar: every item that is a subitem at any level counts as a subitem ("42 items (8 subitems)").
export function subitemCount(items) {
    return items.reduce((sum, todo) => sum + (todo.parentId === null ? 0 : 1), 0);
}

// The "Has subitems" filter: at least one direct child (anywhere in `todos`).
export function hasDirectChildren(todos, id) {
    for (const todo of Object.values(todos)) if (todo.parentId === id) return true;
    return false;
}
