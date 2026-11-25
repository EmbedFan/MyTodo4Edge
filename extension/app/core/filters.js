// Filters of the workspace (feature 4.4). Pure functions. Several values of one filter are alternatives (OR); different filters
// all have to match (AND). "Has links" and "Has subitems" are switches. A filter that is empty is off.
import { hasDirectChildren } from "./view-rows.js";

export const DEFAULT_COLOR = "default";            // the filter value for "Default (no color)"

export const emptyFilters = () => ({ states: [], priorities: [], groupIds: [], colors: [], hasLinks: false, hasSubitems: false });

export function hasActiveFilters(filters) {
    return filters.states.length + filters.priorities.length + filters.groupIds.length + filters.colors.length > 0 || filters.hasLinks || filters.hasSubitems;
}

// The filters are applied first; the search runs on this result. todos: every item (needed to see direct children).
export function applyFilters(items, filters, todos) {
    if (!hasActiveFilters(filters)) return items;
    const colors = new Set(filters.colors.map((c) => c.toLowerCase()));
    return items.filter((todo) => {
        if (filters.states.length > 0 && !filters.states.includes(todo.state)) return false;
        if (filters.priorities.length > 0 && !filters.priorities.includes(todo.priority)) return false;
        if (filters.groupIds.length > 0 && !filters.groupIds.includes(todo.groupId)) return false;
        if (colors.size > 0 && !colors.has(todo.color === null ? DEFAULT_COLOR : todo.color.toLowerCase())) return false;
        if (filters.hasLinks && todo.linkedItemIds.length === 0) return false;
        if (filters.hasSubitems && !hasDirectChildren(todos, todo.id)) return false;
        return true;
    });
}
