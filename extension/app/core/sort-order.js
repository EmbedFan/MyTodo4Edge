// Gap-based sort positions (feature 6.5, plan 3.5): an item dropped between two neighbours gets the integer midpoint of their positions,
// so only the dropped item is written. When no integer gap is left the whole sibling list is renumbered with step 1024 in one write
// (the renumbered items keep their modifiedAt). Pure functions.
import { LIMITS } from "./constants.js";

// siblings: [{ id, sortOrder }] in order, WITHOUT the item that is being placed; beforeId: the sibling it goes in front of (null: at the end).
// Returns { order, renumber }: the position of the placed item and, when a renumbering was needed, a Map id -> new position of the OTHER
// siblings that changed (null when nothing else has to be written).
export function placeBefore(siblings, beforeId = null) {
    let index = beforeId === null ? siblings.length : siblings.findIndex((item) => item.id === beforeId);
    if (index < 0) index = siblings.length;
    const prev = siblings[index - 1] ?? null;
    const next = siblings[index] ?? null;
    const low = prev ? prev.sortOrder : 0;
    let order;
    if (next === null) order = low + LIMITS.SORT_STEP;
    else order = Math.floor((low + next.sortOrder) / 2);
    const fits = next === null ? Number.isSafeInteger(order) : order > low && order < next.sortOrder;
    if (fits && order > 0) return { order, renumber: null };

    // No integer gap: every sibling gets the next multiple of the step, the placed item takes its slot.
    const renumber = new Map();
    siblings.forEach((item, i) => {
        const position = (i < index ? i + 1 : i + 2) * LIMITS.SORT_STEP;
        if (item.sortOrder !== position) renumber.set(item.id, position);
    });
    return { order: (index + 1) * LIMITS.SORT_STEP, renumber: renumber.size > 0 ? renumber : null };
}
