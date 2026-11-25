// The breadcrumb "Group › Parent › Item" (features 4.5 and 4.10). Pure: the group, then every ancestor from the top, then the item.
// A damaged parent chain (missing parent, cycle) ends the walk instead of looping.
export const BREADCRUMB_SEPARATOR = " › ";

// Returns [{ kind: "group", id, name }, { kind: "item", id, title }, ...] ending with the item itself.
export function breadcrumbOf(todo, todos, groups) {
    const items = [{ kind: "item", id: todo.id, title: todo.title }];
    const seen = new Set([todo.id]);
    for (let parent = todos[todo.parentId]; parent && !seen.has(parent.id); parent = todos[parent.parentId]) {
        seen.add(parent.id);
        items.unshift({ kind: "item", id: parent.id, title: parent.title });
    }
    const group = groups[todo.groupId];
    return [{ kind: "group", id: todo.groupId, name: group?.name ?? "" }, ...items];
}

export const breadcrumbText = (crumbs) => crumbs.map((c) => (c.kind === "group" ? c.name : c.title)).join(BREADCRUMB_SEPARATOR);

// A deep path keeps the group, the immediate parent and the item; the levels in between are hidden behind "…".
// Returns { head, hidden, tail }: head and tail are always shown, hidden may be empty.
export function collapseCrumbs(crumbs) {
    if (crumbs.length <= 3) return { head: crumbs, hidden: [], tail: [] };
    return { head: crumbs.slice(0, 1), hidden: crumbs.slice(1, -2), tail: crumbs.slice(-2) };
}
