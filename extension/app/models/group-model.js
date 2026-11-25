// Group model (plan 4.1). Plain objects. Virtual views (All Items, Opened, New, Done) are not groups.
import { isIsoDate, nowIso } from "../utils/date-utils.js";
import { isUuid, newId } from "../utils/id-utils.js";
import { isValidColor, validateGroupName } from "../utils/validation.js";

export function createGroup({ name, color = null, sortOrder = 0 }, { id = newId(), now = nowIso() } = {}) {
    return { id, name, color, createdAt: now, modifiedAt: now, sortOrder };
}

// Structural check of one stored or imported group: a list of { field, code }, empty when well formed.
// Uniqueness of names needs the other groups, so it is checked with validateGroupName.
export function validateGroup(group) {
    const problems = [];
    const bad = (field, code = "invalid") => problems.push({ field, code });
    if (group === null || typeof group !== "object" || Array.isArray(group)) return [{ field: "group", code: "notObject" }];

    if (!isUuid(group.id)) bad("id");
    if (typeof group.name !== "string" || !validateGroupName(group.name).ok) bad("name");
    if (!isValidColor(group.color)) bad("color");
    if (!isIsoDate(group.createdAt)) bad("createdAt");
    if (!isIsoDate(group.modifiedAt)) bad("modifiedAt");
    if (!Number.isSafeInteger(group.sortOrder)) bad("sortOrder");
    return problems;
}
