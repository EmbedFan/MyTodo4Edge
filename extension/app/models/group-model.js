// Group model (plan 4.1). Plain objects. Virtual views (All Items, Opened, New, Done) are not groups.
import { isIsoDate, nowIso } from "../utils/date-utils.js";
import { isUuid, newId } from "../utils/id-utils.js";
import { isValidColor, validateGroupName } from "../utils/validation.js";

export function createGroup({ name, color = null, sortOrder = 0, isOverview = false }, { id = newId(), now = nowIso() } = {}) {
    return { id, name, color, createdAt: now, modifiedAt: now, sortOrder, isOverview };
}

// An overview group is a read-only view over the KEY blocks of the comments (core/key-blocks.js). It never holds items.
export const isOverviewGroup = (group) => group?.isOverview === true;

// The groups that can hold items, in sidebar order. groups: the { id: group } object.
export const normalGroups = (groups) => Object.values(groups).filter((group) => !isOverviewGroup(group))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));

export const isNormalGroupId = (groups, id) => typeof id === "string" && Object.hasOwn(groups, id) && !isOverviewGroup(groups[id]);

// The name of an overview group is the key of its blocks (==KEY:name==), so it cannot contain "=".
export const isValidKeyName = (name) => !/[=\r\n]/.test(name);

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
    if (group.isOverview !== undefined && typeof group.isOverview !== "boolean") bad("isOverview");
    return problems;
}
