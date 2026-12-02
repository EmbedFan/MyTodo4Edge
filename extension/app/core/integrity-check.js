// Integrity check (plan 14.4). It uses the relationship rules of core/relationship-rules.js (findProblems,
// clearStaleMarkers, depthOf), so a problem is defined in exactly one place.
//
//  - validateStoredData: structural problems that cannot be repaired without guessing (an invalid TODO or
//    group, a wrong type). The startup sends such data to the safe-mode screen; nothing is changed.
//  - repairRelationships: relationship problems, repaired without losing user text:
//      Done date out of step with the state -> fixed, unknown group -> default group, own/dangling parent -> root, parent in another group -> detach,
//      cycle -> one member detached, too deep -> detached, bad links removed or completed, stale Done markers cleared.
//  - runIntegrityCheck: runs the repairs in ONE transaction and records meta.checkedRevision.
import { LIMITS } from "./constants.js";
import { clearStaleMarkers, depthOf, findProblems } from "./relationship-rules.js";
import { isNormalGroupId, isOverviewGroup, isValidKeyName, normalGroups, validateGroup } from "../models/group-model.js";
import { validateTodo } from "../models/todo-model.js";
import { isIsoDate } from "../utils/date-utils.js";
import { newId } from "../utils/id-utils.js";
import { cleanGroupName, isValidColor, sortOrderAtEnd, validateGroupName } from "../utils/validation.js";
import { normalizeText } from "../utils/text-utils.js";
import { t } from "../utils/i18n.js";
import { validateSetting, VIEW_KEYS, defaultSettings } from "../managers/settings-manager.js";

const MAX_LISTED = 50;
// Problems of validateTodo that the repairs below fix, so they must not send the start to safe mode.
const REPAIRABLE = [["parentId", "selfParent"], ["linkedItemIds", "selfLink"], ["linkedItemIds", "duplicate"], ["doneAt", "mismatch"]];

// ---------------------------------------------------------------- structure

// Returns a list of { where, id?, field?, code } (at most 50 listed, `total` counts all) for data that is not
// well formed. `stored` is { schemaVersion, todos, groups, settings, meta, undoHistory }.
export function validateStoredData(stored) {
    const problems = [];
    let total = 0;
    const add = (problem) => { total++; if (problems.length < MAX_LISTED) problems.push(problem); };
    const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

    for (const key of ["todos", "groups", "settings"]) if (!isPlainObject(stored[key])) add({ where: key, code: "notObject" });
    if (!isPlainObject(stored.meta)) add({ where: "meta", code: "notObject" });
    else {
        for (const field of ["revision", "checkedRevision"]) if (!Number.isInteger(stored.meta[field]) || stored.meta[field] < 0) add({ where: "meta", field, code: "invalid" });
        if (!Array.isArray(stored.meta.recovery)) add({ where: "meta", field: "recovery", code: "invalid" });
        if (stored.meta.lastExportedAt !== null && !isIsoDate(stored.meta.lastExportedAt)) add({ where: "meta", field: "lastExportedAt", code: "invalid" });
    }
    if (!Array.isArray(stored.undoHistory)) add({ where: "undoHistory", code: "notArray" });

    if (isPlainObject(stored.todos)) {
        for (const [id, todo] of Object.entries(stored.todos)) {
            for (const p of validateTodo(todo)) {
                if (REPAIRABLE.some(([field, code]) => field === p.field && code === p.code)) continue;      // repaired by the check
                add({ where: "todos", id, field: p.field, code: p.code });
            }
            if (isPlainObject(todo) && todo.id !== id) add({ where: "todos", id, field: "id", code: "mismatch" });
        }
    }
    if (isPlainObject(stored.groups)) {
        for (const [id, group] of Object.entries(stored.groups)) {
            for (const p of validateGroup(group)) add({ where: "groups", id, field: p.field, code: p.code });
            if (isPlainObject(group) && group.id !== id) add({ where: "groups", id, field: "id", code: "mismatch" });
        }
    }
    return { problems, total };
}

// Settings that hold a wrong value are repaired (the default applies) instead of blocking the start.
export function findInvalidSettings(settings) {
    const invalid = [];
    for (const [key, value] of Object.entries(settings ?? {})) {
        if (key === "virtualViews") {
            const ok = value !== null && typeof value === "object" && VIEW_KEYS.every((v) => {
                const view = value[v];
                return view === undefined || (view !== null && typeof view === "object" && (view.name === undefined || typeof view.name === "string") && (view.color === undefined || isValidColor(view.color)));
            });
            if (!ok) invalid.push(key);
        } else if (key in defaultSettings()) {
            if (!validateSetting(key, value).ok) invalid.push(key);
        }
    }
    return invalid;
}

// ---------------------------------------------------------------- relationships

// Repairs `todos` (a { id: todo } object) in place. groupIds: the ids of the existing groups; defaultGroupId: where
// items of unknown groups go. Returns { repairs: [{ code, id, ... }], changed: Set of ids }.
// overviewIds: overview groups, which never hold items.
export function repairRelationships(todos, { groupIds, defaultGroupId, overviewIds = new Set() }) {
    const repairs = [];
    const changed = new Set();
    const note = (code, id, extra = {}) => { repairs.push({ code, id, ...extra }); changed.add(id); };
    const sortedIds = () => Object.keys(todos).sort();

    // 0. doneAt is set exactly while the item is Done.
    for (const id of sortedIds()) {
        const todo = todos[id];
        if (todo.state === "done" && todo.doneAt === null) { todo.doneAt = todo.modifiedAt; note("doneAtMismatch", id); }
        else if (todo.state !== "done" && todo.doneAt !== null) { todo.doneAt = null; note("doneAtMismatch", id); }
    }

    // 1. Unknown group: the default group takes the item.
    for (const id of sortedIds()) {
        if (overviewIds.has(todos[id].groupId)) { note("overviewGroupItem", id, { from: todos[id].groupId }); todos[id].groupId = defaultGroupId; }
        else if (!groupIds.has(todos[id].groupId)) { note("unknownGroup", id, { from: todos[id].groupId }); todos[id].groupId = defaultGroupId; }
    }

    // 2. Own or missing parent, and a parent in another group: the item becomes a root item (and keeps its group).
    for (const id of sortedIds()) {
        const todo = todos[id];
        if (todo.parentId === null) continue;
        if (todo.parentId === id) { todo.parentId = null; note("selfParent", id); }
        else if (!Object.hasOwn(todos, todo.parentId)) { const parentId = todo.parentId; todo.parentId = null; note("danglingParent", id, { parentId }); }
        else if (todos[todo.parentId].groupId !== todo.groupId) { const parentId = todo.parentId; todo.parentId = null; note("differentGroupParent", id, { parentId }); }
    }

    // 3. Cycles: detach one member (the smallest id) until none is left.
    for (let guard = Object.keys(todos).length; guard >= 0; guard--) {
        const cyclic = findProblems(todos).filter((p) => p.code === "parentCycle").map((p) => p.id).sort();
        if (cyclic.length === 0) break;
        todos[cyclic[0]].parentId = null;
        note("parentCycle", cyclic[0]);
    }

    // 4. Too deep: detach the shallowest item that is below level 10, until none is left.
    for (let guard = Object.keys(todos).length; guard >= 0; guard--) {
        let worst = null;
        for (const id of sortedIds()) {
            const depth = depthOf(todos, id);
            if (depth > LIMITS.MAX_DEPTH && (worst === null || depth < worst.depth)) worst = { id, depth };
        }
        if (worst === null) break;
        todos[worst.id].parentId = null;
        note("tooDeep", worst.id, { depth: worst.depth });
    }

    // 5. Links: drop self links, duplicates and links to missing items, then make every link two-sided.
    for (const id of sortedIds()) {
        const todo = todos[id];
        const seen = new Set();
        const kept = [];
        for (const linked of todo.linkedItemIds) {
            if (linked === id) { note("selfLink", id); continue; }
            if (seen.has(linked)) { note("duplicateLink", id, { linkedId: linked }); continue; }
            seen.add(linked);
            if (!Object.hasOwn(todos, linked)) { note("danglingLink", id, { linkedId: linked }); continue; }
            kept.push(linked);
        }
        if (kept.length !== todo.linkedItemIds.length) todo.linkedItemIds = kept;
    }
    for (const id of sortedIds()) {
        for (const linked of todos[id].linkedItemIds) {
            if (!todos[linked].linkedItemIds.includes(id)) { todos[linked].linkedItemIds.push(id); note("oneSidedLink", linked, { linkedId: id }); }
        }
    }

    // 6. Done-cascade markers that no longer match the hierarchy.
    for (const id of clearStaleMarkers(todos)) note("staleMarker", id);

    return { repairs, changed };
}

// Duplicate group names get " (2)", " (3)", ... (comparison ignores case and accents). Works in place on a
// { id: group } object; returns the repairs.
export function repairGroupNames(groups) {
    const repairs = [];
    const taken = new Set();
    const ordered = Object.values(groups).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    for (const group of ordered) {
        let name = cleanGroupName(group.name);
        if (!validateGroupName(name).ok) name = t("groupDefaultName");
        let candidate = name;
        for (let n = 2; taken.has(normalizeText(candidate)); n++) {
            const suffix = ` (${n})`;
            candidate = `${Array.from(name).slice(0, LIMITS.GROUP_NAME_MAX - suffix.length).join("")}${suffix}`;
        }
        taken.add(normalizeText(candidate));
        if (candidate !== group.name) { group.name = candidate; repairs.push({ code: "groupNameDuplicate", id: group.id }); }
    }
    return repairs;
}

// ---------------------------------------------------------------- the check

export function needsIntegrityCheck(meta) {
    return meta.revision !== meta.checkedRevision;
}

// Runs the repairs in one transaction (no undo entry, modifiedAt untouched) and records meta.checkedRevision.
// Returns { repairs, ms }. force: also when the revision was already checked (after import, restore, migration).
export async function runIntegrityCheck(storage, { force = false, defaultGroupName = t("groupDefaultName"), now = () => performance.now() } = {}) {
    if (!force && !needsIntegrityCheck(storage.getMeta())) return { skipped: true, repairs: [], ms: 0 };
    const started = now();
    let repairs = [];
    await storage.transaction((tx) => {
        const groups = tx.workingGroups();
        const todos = tx.workingTodos();
        repairs = [];

        // No group at all (damaged data): create the default one so every item has a place.
        // Overview groups do not count: they hold no items.
        let createdGroup = null;
        if (normalGroups(groups).length === 0) {
            const stamp = new Date().toISOString();
            let name = defaultGroupName;
            for (let n = 2; !validateGroupName(name, Object.values(groups)).ok; n++) name = `${defaultGroupName} (${n})`;
            createdGroup = { id: newId(), name, color: null, createdAt: stamp, modifiedAt: stamp, sortOrder: sortOrderAtEnd(Object.values(groups)), isOverview: false };
            groups[createdGroup.id] = createdGroup;
            repairs.push({ code: "noGroup", id: createdGroup.id });
        }

        const nameRepairs = repairGroupNames(groups);
        repairs.push(...nameRepairs);
        const rewrite = new Set(nameRepairs.map((repair) => repair.id));
        // A name that cannot be a key: the group becomes a normal one.
        for (const group of Object.values(groups)) {
            if (!isOverviewGroup(group) || isValidKeyName(group.name)) continue;
            group.isOverview = false;
            repairs.push({ code: "overviewName", id: group.id });
            rewrite.add(group.id);
        }
        const order = normalGroups(groups);

        // The default group must exist; the first group by sortOrder takes over when it does not.
        const current = tx.getSetting("defaultGroupId");
        const defaultOk = isNormalGroupId(groups, current);
        const defaultGroupId = defaultOk ? current : order[0].id;
        if (!defaultOk) {
            tx.setSetting("defaultGroupId", defaultGroupId);
            if (typeof current === "string") repairs.push({ code: "defaultGroup", id: defaultGroupId });   // it pointed to a group that is gone
        }

        for (const key of findInvalidSettings(storage.getSettings())) {
            tx.setSetting(key, defaultSettings()[key]);
            repairs.push({ code: "invalidSetting", id: key });
        }

        const result = repairRelationships(todos, { groupIds: new Set(order.map((g) => g.id)), defaultGroupId, overviewIds: new Set(Object.values(groups).filter(isOverviewGroup).map((g) => g.id)) });
        repairs.push(...result.repairs);
        for (const id of result.changed) tx.putTodo(todos[id], { touch: false });
        if (createdGroup) tx.putGroup(createdGroup, { touch: false });
        for (const id of rewrite) if (id !== createdGroup?.id) tx.putGroup(groups[id], { touch: false });

        tx.setMeta("checkedRevision", storage.getRevision() + 1);
        tx.setMeta("lastCheckMs", Math.round(now() - started));
    }, { label: "integrity check", undo: false });
    return { skipped: false, repairs, ms: now() - started };
}

// Message keys for the repair details (plain words; no titles or other user text).
export const REPAIR_MESSAGE_KEYS = Object.freeze({
    unknownGroup: "repairUnknownGroup", selfParent: "repairSelfParent", danglingParent: "repairDanglingParent",
    differentGroupParent: "repairDifferentGroupParent", parentCycle: "repairParentCycle", tooDeep: "repairTooDeep",
    selfLink: "repairSelfLink", duplicateLink: "repairDuplicateLink", danglingLink: "repairDanglingLink", oneSidedLink: "repairOneSidedLink",
    staleMarker: "repairStaleMarker", noGroup: "repairNoGroup", groupNameDuplicate: "repairGroupNameDuplicate",
    overviewGroupItem: "repairOverviewItem", overviewName: "repairOverviewName",
    defaultGroup: "repairDefaultGroup", invalidSetting: "repairInvalidSetting", doneAtMismatch: "repairDoneAtMismatch"
});
