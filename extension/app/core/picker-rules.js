// What the item picker lists (feature 5.4). Pure: the candidates, the ids the search found, a check that says whether one candidate may be
// chosen (and why not), and the limit. Items that may not be chosen stay in the list, disabled, with the reason as text.
export const PICKER_LIMIT = 50;

// The short reason shown in the list for a refusal of the relationship rules or of the picker itself.
export function pickerReason(reason) {
    switch (reason) {
        case "self": return "pickerReasonSelf";
        case "selfLink": return "pickerReasonSelf";
        case "duplicateLink": return "pickerReasonLinked";
        case "differentGroup": return "pickerReasonGroup";
        case "cycle": return "pickerReasonCycle";
        case "tooDeep": return "pickerReasonDeep";
        case "alreadyChild": return "pickerReasonChild";
        case "alreadyParent": return "pickerReasonParent";
        case "deleted": return "pickerReasonDeleted";
        default: return "pickerReasonOther";
    }
}

// candidates: todo objects; matchIds: Set of ids that match the search (null: all); check(todo): { ok: true } | { ok: false, reason };
// Returns { entries: [{ todo, allowed, reason }], total, truncated }: the allowed items first, then the others; each by last change.
export function pickerEntries({ candidates, matchIds = null, check, limit = PICKER_LIMIT }) {
    const entries = [];
    for (const todo of candidates) {
        if (matchIds !== null && !matchIds.has(todo.id)) continue;
        const result = check(todo);
        entries.push({ todo, allowed: result.ok === true, reason: result.ok === true ? null : result.reason });
    }
    entries.sort((a, b) => Number(b.allowed) - Number(a.allowed) || b.todo.modifiedAt.localeCompare(a.todo.modifiedAt) || a.todo.title.localeCompare(b.todo.title));
    return { entries: entries.slice(0, limit), total: entries.length, truncated: entries.length > limit };
}
