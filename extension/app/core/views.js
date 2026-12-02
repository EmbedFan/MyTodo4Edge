// Views (plan 4.2, 6): a view is either a physical group ("group:<id>") or one of the four virtual filtered views
// ("view:all", "view:opened", "view:new", "view:done"). Virtual views are not stored groups; their filters are fixed
// (only their name and color can be customized). Pure functions, no storage, no DOM.
import { STATES } from "./constants.js";
import { extractKeyText } from "./key-blocks.js";
import { isOverviewGroup } from "../models/group-model.js";

export const VIRTUAL_VIEWS = Object.freeze(["all", "opened", "new", "done"]);
const FILTERS = { all: () => true, opened: (todo) => todo.state === STATES.OPENED, new: (todo) => todo.state === STATES.NEW, done: (todo) => todo.state === STATES.DONE };

export const groupViewKey = (groupId) => `group:${groupId}`;
export const virtualViewKey = (name) => `view:${name}`;

// { type: "group", id } | { type: "virtual", name } | null for anything that is not a view key.
export function parseViewKey(key) {
    if (typeof key !== "string") return null;
    if (key.startsWith("group:") && key.length > 6) return { type: "group", id: key.slice(6) };
    if (key.startsWith("view:") && VIRTUAL_VIEWS.includes(key.slice(5))) return { type: "virtual", name: key.slice(5) };
    return null;
}

// Does this view still exist? (a group may have been deleted, here or in another tab)
export function viewExists(key, groups) {
    const parsed = parseViewKey(key);
    if (parsed === null) return false;
    return parsed.type === "virtual" || Object.hasOwn(groups, parsed.id);
}

// The items of an overview group: those with a KEY block for its name, oldest first.
const byCreation = (a, b) => a.createdAt.localeCompare(b.createdAt) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
const matchesOf = (todos, group) => Object.values(todos).filter((todo) => extractKeyText(todo.comments, group.name) !== null).sort(byCreation);

export const isOverviewKey = (key, groups) => {
    const parsed = parseViewKey(key);
    return parsed?.type === "group" && Object.hasOwn(groups, parsed.id) && isOverviewGroup(groups[parsed.id]);
};

// What an overview shows: [{ todo, text, children: [...] }]. A matching child of a matching item sits in its parent's block;
// a matching child whose parent does not match is a block of its own. Every level is in order of creation.
export function overviewBlocks(todos, group) {
    const matches = matchesOf(todos, group);
    const nodes = new Map(matches.map((todo) => [todo.id, { todo, text: extractKeyText(todo.comments, group.name), children: [] }]));
    const roots = [];
    for (const todo of matches) {
        const parent = todo.parentId === null || todo.parentId === todo.id ? undefined : nodes.get(todo.parentId);
        (parent ? parent.children : roots).push(nodes.get(todo.id));
    }
    return roots;
}

// The items of a view, subitems included, in the order of the plain list: a group by manual order, a virtual view by
// last change (newest first) - the same defaults as the layout of a view (SettingsManager.getViewLayout).
export function itemsInView(todos, key, groups = {}) {
    const parsed = parseViewKey(key);
    if (parsed === null) return [];
    const all = Object.values(todos);
    if (isOverviewKey(key, groups)) return matchesOf(todos, groups[parsed.id]);
    if (parsed.type === "group") return all.filter((todo) => todo.groupId === parsed.id).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    const groupOrder = (todo) => groups[todo.groupId]?.sortOrder ?? 0;
    return all.filter(FILTERS[parsed.name]).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || groupOrder(a) - groupOrder(b) || a.sortOrder - b.sortOrder);
}

// Items and subitems of every view and group in one pass: { all, opened, new, done, byGroup: { id: { items, subitems } } }.
// Used for the sidebar counts and the tooltip "12 items (3 subitems)".
// groups (optional): the overview groups among them count the items that match their key.
export function countViews(todos, groups = {}) {
    const result = { all: { items: 0, subitems: 0 }, opened: { items: 0, subitems: 0 }, new: { items: 0, subitems: 0 }, done: { items: 0, subitems: 0 }, byGroup: {} };
    for (const todo of Object.values(todos)) {
        const sub = todo.parentId === null ? 0 : 1;
        const bump = (entry) => { entry.items++; entry.subitems += sub; };
        bump(result.all);
        bump(result[todo.state]);
        bump(result.byGroup[todo.groupId] ??= { items: 0, subitems: 0 });
    }
    for (const group of Object.values(groups).filter(isOverviewGroup)) {
        const matches = matchesOf(todos, group);
        result.byGroup[group.id] = { items: matches.length, subitems: matches.filter((todo) => todo.parentId !== null).length };
    }
    return result;
}
