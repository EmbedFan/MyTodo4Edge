// The history of visited items for Back / Forward (feature 4.10): the last 50 items opened from the list, in memory only (it is gone when
// the tab closes). A new selection drops the forward entries; the same item twice in a row is one entry; deleted items are skipped
// when walking (exists(id) tells which ones are gone).
export const HISTORY_LIMIT = 50;

export function createVisitHistory({ limit = HISTORY_LIMIT, exists = () => true } = {}) {
    let list = [];
    let at = -1;

    const find = (from, step) => { for (let i = from; i >= 0 && i < list.length; i += step) if (exists(list[i])) return i; return -1; };

    return {
        // A new item was opened by the user: forward entries are dropped.
        visit(id) {
            if (list[at] === id) return;
            list = list.slice(0, at + 1);
            list.push(id);
            if (list.length > limit) list.shift();
            at = list.length - 1;
        },
        canBack: () => find(at - 1, -1) !== -1,
        canForward: () => find(at + 1, 1) !== -1,
        // Walking returns the id to open (or null) and moves the position; it never records.
        back() { const i = find(at - 1, -1); if (i === -1) return null; at = i; return list[i]; },
        forward() { const i = find(at + 1, 1); if (i === -1) return null; at = i; return list[i]; },
        current: () => list[at] ?? null,
        size: () => list.length
    };
}
