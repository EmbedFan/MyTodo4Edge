// Duplicating an item (feature 2.9, plan 13). A pure rule on the transaction's working copy of `todos`, like the
// relationship rules: it changes `todos` in place and reports what it created and which existing items it changed.
//
//   plain Duplicate          the item alone: new id, state New, no doneAt, no cascade markers, no links, no subitems,
//                            same group, directly after the original under the same parent
//   Duplicate... options     copyProperties (comments, priority, color), copyUrls, copyLinks, recursive (the whole subtree)
//
// Every copied item gets a new id; the copies of a subtree keep their structure and their order. Links between two items
// inside the copied subtree point to the new copies; links to items outside keep pointing to the originals, and those
// items get the back-link. Nothing is copied that is not asked for: a duplicate never copies Done markers.
import { STATES, LIMITS } from "./constants.js";
import { addLink, buildChildIndex, depthOf, descendantsOf, subtreeHeight } from "./relationship-rules.js";
import { createTodo, createUrlEntry } from "../models/todo-model.js";
import { newId } from "../utils/id-utils.js";
import { buildTitle, renumber, sortOrderBetween } from "../utils/validation.js";

// What plain Duplicate does.
export const DEFAULT_DUPLICATE_OPTIONS = Object.freeze({ copyProperties: true, copyUrls: true, copyLinks: false, recursive: false });

const bySortOrder = (a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

// todos: { id: todo } (changed in place). options: see above. context: { now, titlePrefix, titleSuffix, makeId }.
// Returns { ok: true, rootId, created: [ids, root first], changed: [ids of EXISTING items that were modified], movedToRoot }
//      or { ok: false, reason: "notFound" }.
export function duplicateItem(todos, id, options = {}, { now, titlePrefix = "", titleSuffix = "", makeId = newId } = {}) {
    const opts = { ...DEFAULT_DUPLICATE_OPTIONS, ...options };
    const original = Object.hasOwn(todos, id) ? todos[id] : null;
    if (!original) return { ok: false, reason: "notFound" };

    const index = buildChildIndex(todos);
    const sourceIds = opts.recursive ? [id, ...descendantsOf(todos, id, index)] : [id];
    const idMap = new Map(sourceIds.map((oldId) => [oldId, makeId()]));
    const changed = new Set();

    // Where the copy of the item goes: under the same parent when the depth limit allows (it always does for a faithful
    // copy of valid data, the check protects against damaged data), otherwise at the end of the group's top level.
    let parentId = original.parentId;
    let movedToRoot = false;
    const height = opts.recursive ? subtreeHeight(todos, id, index) : 1;
    if (parentId !== null && depthOf(todos, parentId) + height > LIMITS.MAX_DEPTH) { parentId = null; movedToRoot = true; }

    const siblings = Object.values(todos).filter((other) => other.groupId === original.groupId && other.parentId === parentId).sort(bySortOrder);
    let rootSortOrder;
    if (movedToRoot) {
        rootSortOrder = (siblings.at(-1)?.sortOrder ?? 0) + LIMITS.SORT_STEP;
    } else {
        const position = siblings.findIndex((sibling) => sibling.id === id);
        const next = siblings[position + 1] ?? null;
        rootSortOrder = sortOrderBetween(original.sortOrder, next?.sortOrder ?? null);
        if (rootSortOrder === null) {
            // No gap left between the original and the next sibling: renumber the whole list with the copy right after the original.
            const order = [...siblings.slice(0, position + 1).map((s) => s.id), idMap.get(id), ...siblings.slice(position + 1).map((s) => s.id)];
            const positions = renumber(order);
            for (const sibling of siblings) {
                if (sibling.sortOrder !== positions.get(sibling.id)) { sibling.sortOrder = positions.get(sibling.id); changed.add(sibling.id); }
            }
            rootSortOrder = positions.get(idMap.get(id));
        }
    }

    for (const oldId of sourceIds) {
        const source = todos[oldId];
        const isRoot = oldId === id;
        const copyId = idMap.get(oldId);
        todos[copyId] = createTodo({
            groupId: source.groupId,
            title: isRoot ? buildTitle(source.title, { prefix: titlePrefix, suffix: titleSuffix }) : source.title,
            state: STATES.NEW,
            priority: opts.copyProperties ? source.priority : 0,
            color: opts.copyProperties ? source.color : null,
            comments: opts.copyProperties ? source.comments : "",
            urls: opts.copyUrls ? source.urls.map((entry) => createUrlEntry({ url: entry.url, label: entry.label }, makeId())) : [],
            parentId: isRoot ? parentId : idMap.get(source.parentId),
            sortOrder: isRoot ? rootSortOrder : source.sortOrder
        }, { id: copyId, now });
    }

    if (opts.copyLinks) {
        for (const oldId of sourceIds) {
            for (const linkedId of todos[oldId].linkedItemIds) {
                const target = idMap.get(linkedId) ?? linkedId;                  // inside the copy: the new item; outside: the original
                if (!Object.hasOwn(todos, target)) continue;
                const result = addLink(todos, idMap.get(oldId), target);
                if (!result.ok) continue;                                         // the other direction of an internal link was already made
                for (const touched of result.changed) if (!idMap.has(touched) && !isCopy(idMap, touched)) changed.add(touched);
            }
        }
    }

    return { ok: true, rootId: idMap.get(id), created: [...idMap.values()], changed: [...changed], movedToRoot };
}

const isCopy = (idMap, id) => [...idMap.values()].includes(id);
