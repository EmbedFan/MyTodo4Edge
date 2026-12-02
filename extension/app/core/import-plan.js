// Import planning (plan 19.2, feature 3.8): everything that decides WHAT an import does, without touching storage.
// Imported JSON is untrusted input: sanitizeImport checks the structure (rejecting what cannot be understood) and repairs what
// can be repaired (recording every repair); buildImportResult merges or replaces and returns the final data, the counts for the
// preview and the report entries (repairs, dropped links, detached items, merged groups).
//
// Report entries are plain objects { code, id?, field?, original?, ... }. `original` holds the user's own text that was changed
// (a repaired title or URL) so the result dialog can show it; diagnostics never include it.
import { LIMITS } from "./constants.js";
import { repairRelationships } from "./integrity-check.js";
import { CURRENT_SCHEMA_VERSION } from "./migration.js";
import { defaultSettings, VIEW_KEYS, validateSetting } from "../managers/settings-manager.js";
import { isNormalGroupId, isOverviewGroup, isValidKeyName, normalGroups, validateGroup } from "../models/group-model.js";
import { validateTodo } from "../models/todo-model.js";
import { isIsoDate } from "../utils/date-utils.js";
import { isUuid, newId } from "../utils/id-utils.js";
import { normalizeText } from "../utils/text-utils.js";
import { cleanGroupName, isValidColor, normalizeUrlInput, repairTitle, sortOrderAtEnd } from "../utils/validation.js";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const chars = (s) => Array.from(s).length;

// ---------------------------------------------------------------- parsing and sanitizing

// text -> { ok: true, data } | { ok: false, reason: "notJson" | "notObject" }. Never throws.
export function parseImportText(text) {
    let data;
    try { data = JSON.parse(text); } catch { return { ok: false, reason: "notJson" }; }
    return isObject(data) ? { ok: true, data } : { ok: false, reason: "notObject" };
}

// Checks and repairs one parsed file. Returns
//   { ok: true, data: { schemaVersion, appVersion, exportedAt, todos, groups, settings }, report: [...] }
//   { ok: false, reason: "structure" | "noSchemaVersion" | "newer", problems?: [{ where, id?, field?, code }], appVersion? }
// `defaultTitle` / `defaultGroupName`: the texts that replace an empty title or name (from messages.json).
export function sanitizeImport(raw, { defaultTitle = "New TODO", defaultGroupName = "Inbox" } = {}) {
    if (!isObject(raw)) return { ok: false, reason: "structure", problems: [{ where: "file", code: "notObject" }] };
    if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) return { ok: false, reason: "noSchemaVersion" };
    if (raw.schemaVersion > CURRENT_SCHEMA_VERSION) return { ok: false, reason: "newer", schemaVersion: raw.schemaVersion, appVersion: typeof raw.appVersion === "string" ? raw.appVersion : null };

    const problems = [];
    for (const key of ["todos", "groups", "settings"]) if (!isObject(raw[key])) problems.push({ where: key, code: "notObject" });
    if (problems.length > 0) return { ok: false, reason: "structure", problems };

    const report = [];
    const groups = {};
    for (const [key, source] of Object.entries(raw.groups)) {
        if (!isObject(source)) { problems.push({ where: "groups", id: key, code: "notObject" }); continue; }
        const group = { id: source.id, name: source.name, color: source.color ?? null, createdAt: source.createdAt, modifiedAt: source.modifiedAt, sortOrder: source.sortOrder, isOverview: source.isOverview === true };
        if (typeof group.name === "string") {
            const cleaned = cleanGroupName(group.name);
            if (cleaned === "") { report.push({ code: "repairGroupName", id: key, original: group.name }); group.name = defaultGroupName; }
            else if (chars(cleaned) > LIMITS.GROUP_NAME_MAX) { report.push({ code: "repairGroupName", id: key, original: group.name }); group.name = Array.from(cleaned).slice(0, LIMITS.GROUP_NAME_MAX).join(""); }
            else group.name = cleaned;
        }
        if (!isValidColor(group.color)) { report.push({ code: "repairColor", id: key, kind: "group", original: String(group.color) }); group.color = null; }
        if (group.isOverview && typeof group.name === "string" && !isValidKeyName(group.name)) { group.isOverview = false; report.push({ code: "overviewName", id: key }); }
        for (const p of validateGroup(group)) problems.push({ where: "groups", id: key, field: p.field, code: p.code });
        if (group.id !== key) problems.push({ where: "groups", id: key, field: "id", code: "mismatch" });
        groups[key] = group;
    }

    const todos = {};
    for (const [key, source] of Object.entries(raw.todos)) {
        if (!isObject(source)) { problems.push({ where: "todos", id: key, code: "notObject" }); continue; }
        const todo = {
            id: source.id, title: source.title, createdAt: source.createdAt, modifiedAt: source.modifiedAt,
            doneAt: source.doneAt ?? null, closedByParentId: source.closedByParentId ?? null, stateBeforeClose: source.stateBeforeClose ?? null,
            comments: source.comments ?? "", priority: source.priority, color: source.color ?? null, urls: source.urls ?? [],
            linkedItemIds: source.linkedItemIds ?? [], parentId: source.parentId ?? null, groupId: source.groupId, state: source.state, sortOrder: source.sortOrder
        };
        // Repairs: a bad color becomes null, a title that is empty or too long is fixed, bad URLs are fixed or removed.
        if (!isValidColor(todo.color)) { report.push({ code: "repairColor", id: key, kind: "todo", original: String(todo.color) }); todo.color = null; }
        if (typeof todo.title === "string") {
            const repaired = repairTitle(todo.title, defaultTitle);
            if (repaired !== todo.title) { report.push({ code: "repairTitle", id: key, original: todo.title }); todo.title = repaired; }
        }
        if (Array.isArray(todo.urls)) {
            const kept = [];
            for (const entry of todo.urls) {
                const original = isObject(entry) ? entry.url : entry;
                const checked = normalizeUrlInput(typeof original === "string" ? original : "");
                if (!checked.ok) { report.push({ code: "repairUrlRemoved", id: key, original: typeof original === "string" ? original : JSON.stringify(original) ?? "" }); continue; }
                if (checked.url !== original) report.push({ code: "repairUrlFixed", id: key, original, fixed: checked.url });
                kept.push({ id: isObject(entry) && isUuid(entry.id) ? entry.id : newId(), label: isObject(entry) && typeof entry.label === "string" ? entry.label : "", url: checked.url });
            }
            todo.urls = kept;
        }
        // Everything else is structure: what cannot be understood rejects the file (existing data stays as it is).
        for (const p of validateTodo(todo)) {
            if (["selfParent", "selfLink", "duplicate"].includes(p.code)) continue;            // repaired by the relationship repair below
            if (p.field === "doneAt" && p.code === "mismatch") continue;
            problems.push({ where: "todos", id: key, field: p.field, code: p.code });
        }
        if (todo.id !== key) problems.push({ where: "todos", id: key, field: "id", code: "mismatch" });
        todos[key] = todo;
    }
    if (problems.length > 0) return { ok: false, reason: "structure", problems: problems.slice(0, 50), total: problems.length };

    const settings = sanitizeSettings(raw.settings, report);
    return { ok: true, report, data: { schemaVersion: raw.schemaVersion, appVersion: typeof raw.appVersion === "string" ? raw.appVersion : null, exportedAt: isIsoDate(raw.exportedAt) ? raw.exportedAt : null, todos, groups, settings } };
}

// Only known settings with valid values are kept; an invalid one is dropped (the default applies) and listed.
function sanitizeSettings(raw, report) {
    const known = defaultSettings();
    const clean = {};
    for (const [key, value] of Object.entries(raw)) {
        if (!(key in known) || key === "hintsDismissed") continue;                       // unknown keys are ignored; the hint strip is not imported
        if (key === "defaultGroupId") { if (typeof value === "string") clean.defaultGroupId = value; continue; }
        if (key === "virtualViews") {
            if (!isObject(value)) { report.push({ code: "invalidSetting", id: key }); continue; }
            const views = {};
            for (const view of VIEW_KEYS) {
                const entry = value[view];
                if (!isObject(entry)) continue;
                const name = typeof entry.name === "string" ? cleanGroupName(entry.name) : "";
                views[view] = { name: name !== "" && chars(name) <= LIMITS.GROUP_NAME_MAX ? name : known.virtualViews[view].name, color: isValidColor(entry.color) ? (entry.color ?? null) : null };
            }
            clean.virtualViews = views;
            continue;
        }
        const checked = validateSetting(key, value);
        if (checked.ok) clean[key] = checked.value; else report.push({ code: "invalidSetting", id: key });
    }
    return clean;
}

// ---------------------------------------------------------------- merging and replacing

export const IMPORT_MODES = Object.freeze({ MERGE: "merge", REPLACE: "replace" });

// The counts of the preview ("12 new, 5 overwritten, 0 removed") without computing the whole result.
export function previewCounts(local, imported, { mode }) {
    const localIds = new Set(Object.keys(local.todos));
    const importedIds = Object.keys(imported.todos);
    const overwritten = importedIds.filter((id) => localIds.has(id)).length;
    return {
        added: importedIds.length - overwritten,
        overwritten,
        removed: mode === IMPORT_MODES.REPLACE ? [...localIds].filter((id) => !Object.hasOwn(imported.todos, id)).length : 0
    };
}

// local: { todos, groups, settings } as stored (frozen is fine: nothing is changed). imported: `data` of sanitizeImport.
// options: mode, importSettings, defaultGroupName. Returns { todos, groups, settings, counts, report, groupMap }.
export function buildImportResult(local, imported, { mode = IMPORT_MODES.MERGE, importSettings = false, defaultGroupName = "Inbox" } = {}) {
    const report = [];
    const replace = mode === IMPORT_MODES.REPLACE;
    const todos = replace ? {} : structuredClone(local.todos);
    const groups = replace ? {} : structuredClone(local.groups);

    // ---- groups: same id overwrites, same name (ignoring case and accents) merges, otherwise a new group
    const groupMap = new Map();                                   // imported group id -> group id in the result
    const byName = new Map(Object.values(groups).map((g) => [normalizeText(g.name), g.id]));
    const importedGroups = Object.values(imported.groups).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    let groupsAdded = 0;
    let groupsMerged = 0;
    for (const group of importedGroups) {
        const key = normalizeText(group.name);
        if (Object.hasOwn(groups, group.id)) {
            groups[group.id] = { ...group };                       // the same group id: the imported data overwrites
            byName.set(key, group.id);
            groupMap.set(group.id, group.id);
        } else if (byName.has(key)) {
            groupMap.set(group.id, byName.get(key));              // a matching name: its items go into that group
            report.push({ code: "groupMerged", id: group.id, into: byName.get(key) });
            groupsMerged++;
        } else {
            groups[group.id] = { ...group, sortOrder: replace ? group.sortOrder : sortOrderAtEnd(Object.values(groups)) };
            byName.set(key, group.id);
            groupMap.set(group.id, group.id);
            if (!Object.hasOwn(local.groups, group.id)) groupsAdded++;          // after Replace a group that existed locally is not new
        }
    }
    if (normalGroups(groups).length === 0) {                      // an export without a normal group: the data still needs a place
        const stamp = new Date().toISOString();
        let name = defaultGroupName;
        for (let n = 2; byName.has(normalizeText(name)); n++) name = `${defaultGroupName} (${n})`;
        const fallback = { id: newId(), name, color: null, createdAt: stamp, modifiedAt: stamp, sortOrder: sortOrderAtEnd(Object.values(groups)), isOverview: false };
        groups[fallback.id] = fallback;
        report.push({ code: "noGroup", id: fallback.id });
    }
    const orderedGroups = normalGroups(groups);                    // only these can hold items or be the default

    // ---- settings and the default group
    const merged = importSettings ? { ...local.settings, ...imported.settings } : { ...local.settings };
    if (importSettings && imported.settings.virtualViews) merged.virtualViews = { ...(local.settings.virtualViews ?? {}), ...imported.settings.virtualViews };
    // The default group: after Replace the file's one if that group exists; in Merge the file's (when its settings are imported) or the
    // local one; in every case the first group by sortOrder when the wanted one does not exist.
    const pick = (...ids) => ids.find((id) => isNormalGroupId(groups, id)) ?? orderedGroups[0].id;
    const fileDefault = groupMap.get(imported.settings.defaultGroupId);
    if (replace) merged.defaultGroupId = pick(fileDefault);
    else if (importSettings) merged.defaultGroupId = pick(fileDefault, local.settings.defaultGroupId);
    else merged.defaultGroupId = pick(local.settings.defaultGroupId);
    const defaultGroupId = merged.defaultGroupId;

    // ---- items: the imported data overwrites items with the same id; local items stay in Merge mode
    for (const [id, todo] of Object.entries(imported.todos)) {
        const copy = { ...todo, urls: todo.urls.map((u) => ({ ...u })), linkedItemIds: [...todo.linkedItemIds] };
        copy.groupId = groupMap.get(copy.groupId) ?? defaultGroupId;
        if (!groupMap.has(todo.groupId)) report.push({ code: "unknownGroup", id });
        todos[id] = copy;
    }

    // ---- relationships: links to items that are not there are dropped, broken hierarchies are detached (reported)
    const relation = repairRelationships(todos, { groupIds: new Set(orderedGroups.map((g) => g.id)), defaultGroupId, overviewIds: new Set(Object.values(groups).filter(isOverviewGroup).map((g) => g.id)) });
    report.push(...relation.repairs.filter((r) => r.code !== "unknownGroup"));

    // ---- positions: when two siblings share a position, imported items go after the local ones and the list is renumbered
    const renumbered = renumberClashes(todos, imported.todos);
    if (renumbered > 0) report.push({ code: "renumbered", count: renumbered });

    const counts = previewCounts(local, imported, { mode });
    // The ids behind "added" and "overwritten", so the report (7.1) can list the titles.
    const items = { added: [], overwritten: [] };
    for (const id of Object.keys(imported.todos)) (Object.hasOwn(local.todos, id) ? items.overwritten : items.added).push(id);
    return { todos, groups, settings: merged, counts: { ...counts, groupsAdded, groupsMerged }, items, report, groupMap, defaultGroupId };
}

function renumberClashes(todos, importedTodos) {
    const lists = new Map();
    for (const todo of Object.values(todos)) {
        const key = `${todo.groupId}|${todo.parentId ?? ""}`;
        if (!lists.has(key)) lists.set(key, []);
        lists.get(key).push(todo);
    }
    let changed = 0;
    for (const list of lists.values()) {
        const positions = list.map((t) => t.sortOrder);
        if (new Set(positions).size === positions.length) continue;
        // Local items first when positions are equal, then the imported ones; the list is numbered 1024, 2048, ... in that order.
        list.sort((a, b) => a.sortOrder - b.sortOrder || (Number(Object.hasOwn(importedTodos, a.id)) - Number(Object.hasOwn(importedTodos, b.id))) || a.id.localeCompare(b.id));
        list.forEach((todo, i) => { const next = (i + 1) * LIMITS.SORT_STEP; if (todo.sortOrder !== next) { todo.sortOrder = next; changed++; } });
    }
    return changed;
}
