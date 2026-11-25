// The numbers of the status bar (feature 4.8). Pure.
//   items: the items of the active view (before filters and search); shownIds: the ids that pass the filters and the search, or null when
//   no find is active. Subitems are counted at every level (rule 7.3). The per-state numbers describe what is shown.
export function statusCounts(items, shownIds = null) {
    const shown = shownIds === null ? items : items.filter((todo) => shownIds.has(todo.id));
    const byState = { opened: 0, new: 0, done: 0 };
    for (const todo of shown) byState[todo.state] += 1;
    return {
        total: items.length,
        shown: shown.length,
        filtered: shownIds !== null,
        subitems: items.filter((todo) => todo.parentId !== null).length,
        byState
    };
}
