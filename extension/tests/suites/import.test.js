// Import (feature 3.8): the planning (sanitize, merge, replace, repairs) and the manager with backup and rollback.
// AC-27, AC-28, AC-35, AC-36, AC-37. Node and Edge (no DOM needed).
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { buildImportResult, IMPORT_MODES, parseImportText, sanitizeImport } from "../../app/core/import-plan.js";
import { findProblems } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager, defaultSettings } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { ImportExportManager } from "../../app/managers/import-export-manager.js";
import { RecoveryManager } from "../../app/managers/recovery-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";
import { WriteFailedError } from "../lib/memory-adapter.js";

suite("Import");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T = "2026-11-20T10:00:00.000Z";
const T2 = "2026-11-21T10:00:00.000Z";

const group = (n, name, sortOrder = n * 1024, extra = {}) => createGroup({ name, sortOrder, ...extra }, { id: uuid(n), now: T });
// createTodo does not take links; they are set afterwards, like the relationship rules do.
const item = (n, groupId, { linkedItemIds = [], ...fields } = {}, opts = {}) => Object.assign(createTodo({ groupId, title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: opts.now ?? T }), { linkedItemIds });
const asRecord = (...list) => Object.fromEntries(list.map((x) => [x.id, x]));
const file = ({ todos = {}, groups = {}, settings = {}, schemaVersion = 1, ...rest } = {}) => ({ schemaVersion, appVersion: "1.0.0", exportedAt: T2, todos, groups, settings, ...rest });

const GA = group(100, "Inbox");
const sane = (raw) => sanitizeImport(raw);
const dataOf = (raw) => { const r = sane(raw); assert.equal(r.ok, true, JSON.stringify(r)); return r; };

// ---------------------------------------------------------------- parsing and sanitizing

test("AC-35: files that are not JSON, not an object, without a schema version or from a newer version are rejected with a reason", () => {
    assert.deepEqual(parseImportText("{oops"), { ok: false, reason: "notJson" });
    assert.deepEqual(parseImportText("[1,2]"), { ok: false, reason: "notObject" });
    assert.deepEqual(parseImportText('"text"'), { ok: false, reason: "notObject" });
    const withoutVersion = file();
    delete withoutVersion.schemaVersion;
    assert.equal(sane(withoutVersion).reason, "noSchemaVersion");
    assert.equal(sane(file({ schemaVersion: 0 })).reason, "noSchemaVersion");
    assert.equal(sane(file({ schemaVersion: "1" })).reason, "noSchemaVersion");
    const newer = sane(file({ schemaVersion: 99, appVersion: "7.0.0" }));
    assert.deepEqual([newer.reason, newer.appVersion, newer.schemaVersion], ["newer", "7.0.0", 99]);
});

test("AC-35: an invalid structure is rejected and lists the problems: wrong types, ids that do not match, unknown states, broken dates", () => {
    assert.equal(sane(file({ todos: [] })).reason, "structure");
    assert.equal(sane(file({ groups: "x" })).reason, "structure");
    assert.equal(sane(file({ settings: null })).reason, "structure");
    const bad = sane(file({ groups: asRecord(GA), todos: {
        [uuid(1)]: { ...item(1, GA.id), state: "waiting" },
        [uuid(2)]: { ...item(2, GA.id), id: uuid(99) },
        [uuid(3)]: { ...item(3, GA.id), createdAt: "yesterday" },
        [uuid(4)]: "not an object",
        [uuid(5)]: { ...item(5, GA.id), priority: 9 }
    } }));
    assert.equal(bad.reason, "structure");
    const fields = bad.problems.map((p) => `${p.id.slice(-1)}:${p.field ?? p.code}`).sort();
    assert.deepEqual(fields, ["1:state", "2:id", "3:createdAt", "4:notObject", "5:priority"]);
    assert.equal(sane(file({ groups: { [uuid(100)]: { ...GA, color: "red" } }, todos: {} })).ok, true, "a bad color is a repair, not a rejection");
});

test("AC-35: a bad color, an over-long title, an empty title and badly formed URLs are repaired and every repair is recorded with the original", () => {
    const longTitle = "x".repeat(1100);
    const todo = item(1, GA.id, {
        color: "tomato", title: longTitle,
        urls: [{ id: uuid(50), label: "ok", url: "https://example.com/a" }, { id: uuid(51), label: "fix", url: "  example.org/path " }, { id: uuid(52), label: "bad", url: "javascript:alert(1)" }, { id: "nope", label: 5, url: "http://[bad" }]
    });
    const empty = item(2, GA.id, { title: "   " });
    const result = dataOf(file({ groups: asRecord(GA), todos: asRecord(todo, empty) }));
    const t1 = result.data.todos[uuid(1)];
    assert.equal(t1.color, null);
    assert.equal(Array.from(t1.title).length, 1024);
    assert.ok(t1.title.endsWith("…"));
    assert.deepEqual(t1.urls.map((u) => u.url), ["https://example.com/a", "https://example.org/path"], "fixed or removed");
    assert.equal(t1.urls[0].id, uuid(50), "a valid entry keeps its id");
    assert.equal(result.data.todos[uuid(2)].title, "New TODO", "an empty title gets the default title");
    const codes = result.report.map((r) => `${r.code}:${r.id.slice(-1)}`).sort();
    assert.deepEqual(codes, ["repairColor:1", "repairTitle:1", "repairTitle:2", "repairUrlFixed:1", "repairUrlRemoved:1", "repairUrlRemoved:1"]);
    assert.equal(result.report.find((r) => r.code === "repairColor").original, "tomato");
    assert.equal(result.report.find((r) => r.code === "repairUrlFixed").original, "  example.org/path ");
    assert.equal(result.report.find((r) => r.code === "repairTitle" && r.id === uuid(1)).original, longTitle);
});

test("missing optional fields get their defaults; unknown settings are ignored; invalid settings are dropped and listed", () => {
    const minimal = { ...item(1, GA.id) };
    for (const key of ["doneAt", "closedByParentId", "stateBeforeClose", "comments", "color", "urls", "linkedItemIds", "parentId"]) delete minimal[key];
    const result = dataOf(file({ groups: asRecord(GA), todos: asRecord(minimal), settings: { theme: "dark", undoLevels: 5000, mystery: 1, hintsDismissed: true, defaultPriority: 3, virtualViews: { done: { name: "Finished", color: "#aabbcc" }, all: { name: "x".repeat(70), color: "red" } } } }));
    const todo = result.data.todos[uuid(1)];
    assert.deepEqual([todo.comments, todo.color, todo.urls, todo.linkedItemIds, todo.parentId, todo.doneAt], ["", null, [], [], null, null]);
    assert.deepEqual(Object.keys(result.data.settings).sort(), ["defaultPriority", "theme", "virtualViews"]);
    assert.deepEqual(result.report.filter((r) => r.code === "invalidSetting").map((r) => r.id), ["undoLevels"]);
    assert.deepEqual(result.data.settings.virtualViews.done, { name: "Finished", color: "#aabbcc" });
    assert.deepEqual(result.data.settings.virtualViews.all, { name: "All Items", color: null }, "a bad view name and color fall back to the defaults");
});

// ---------------------------------------------------------------- merge and replace

const localOf = ({ todos = {}, groups = {}, settings = {} } = {}) => ({ todos, groups, settings: { defaultGroupId: Object.keys(groups)[0] ?? null, ...settings } });

test("merge keeps local items that are not in the file, brings back deleted ones, and the imported data overwrites the same id; counts for the preview", () => {
    const g = group(1, "Inbox");
    const local = localOf({ groups: asRecord(g), todos: asRecord(item(1, g.id, { title: "Local only" }), item(2, g.id, { title: "Local version" })) });
    const imported = dataOf(file({ groups: asRecord(g), todos: asRecord(item(2, g.id, { title: "File version" }), item(3, g.id, { title: "Brought back" })) })).data;
    const result = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    assert.deepEqual(Object.values(result.todos).map((t) => t.title).sort(), ["Brought back", "File version", "Local only"]);
    assert.deepEqual(result.counts, { added: 1, overwritten: 1, removed: 0, groupsAdded: 0, groupsMerged: 0 });
    assert.deepEqual(findProblems(result.todos), []);
});

test("replace removes local items that are not in the file; the preview counts them", () => {
    const g = group(1, "Inbox");
    const local = localOf({ groups: asRecord(g), todos: asRecord(item(1, g.id), item(2, g.id), item(3, g.id)) });
    const imported = dataOf(file({ groups: asRecord(g), todos: asRecord(item(3, g.id, { title: "Kept" }), item(4, g.id)) })).data;
    const result = buildImportResult(local, imported, { mode: IMPORT_MODES.REPLACE });
    assert.deepEqual(Object.keys(result.todos).sort(), [uuid(3), uuid(4)]);
    assert.deepEqual(result.counts, { added: 1, overwritten: 1, removed: 2, groupsAdded: 0, groupsMerged: 0 });
});

test("AC-37: groups with the same name (ignoring case and accents) merge into the local group; the items follow; new groups are appended", () => {
    const local = localOf({ groups: asRecord(group(1, "Café"), group(2, "Work")), todos: {} });
    const imported = dataOf(file({
        groups: asRecord(group(11, "CAFE", 1024), group(12, "Home", 2048), group(13, "cafe", 3072)),
        todos: asRecord(item(1, uuid(11)), item(2, uuid(12)), item(3, uuid(13)))
    })).data;
    const result = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    assert.deepEqual(Object.values(result.groups).map((g) => g.name).sort(), ["Café", "Home", "Work"], "no duplicate group");
    assert.equal(result.todos[uuid(1)].groupId, uuid(1), "into the local group");
    assert.equal(result.todos[uuid(3)].groupId, uuid(1), "two imported groups that reduce to one name merge too");
    assert.equal(result.todos[uuid(2)].groupId, uuid(12), "a new group keeps its id");
    assert.deepEqual(result.report.filter((r) => r.code === "groupMerged").map((r) => r.id).sort(), [uuid(11), uuid(13)]);
    assert.ok(result.groups[uuid(12)].sortOrder > result.groups[uuid(2)].sortOrder, "appended after the local groups");
    assert.deepEqual([result.counts.groupsAdded, result.counts.groupsMerged], [1, 2]);
});

test("a group with the same id is overwritten; in Replace mode the groups of the file replace the local ones", () => {
    const local = localOf({ groups: asRecord(group(1, "Old name"), group(2, "Local only")) });
    const imported = dataOf(file({ groups: asRecord(group(1, "New name", 1024, { color: "#aabbcc" })) })).data;
    const merged = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    assert.deepEqual([merged.groups[uuid(1)].name, merged.groups[uuid(1)].color], ["New name", "#aabbcc"]);
    assert.ok(merged.groups[uuid(2)]);
    const replaced = buildImportResult(local, imported, { mode: IMPORT_MODES.REPLACE });
    assert.deepEqual(Object.keys(replaced.groups), [uuid(1)]);
});

test("AC-37: a link to an item that is not in the file (or here) is dropped and listed; links are made two-sided", () => {
    const g = group(1, "Inbox");
    const local = localOf({ groups: asRecord(g) });
    const imported = dataOf(file({ groups: asRecord(g), todos: asRecord(
        item(1, g.id, { linkedItemIds: [uuid(2), uuid(77)] }), item(2, g.id), item(3, g.id, { linkedItemIds: [uuid(3)] })) })).data;
    const result = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    assert.deepEqual(result.todos[uuid(1)].linkedItemIds, [uuid(2)]);
    assert.deepEqual(result.todos[uuid(2)].linkedItemIds, [uuid(1)], "the other side");
    assert.deepEqual(result.todos[uuid(3)].linkedItemIds, []);
    const dropped = result.report.filter((r) => r.code === "danglingLink");
    assert.deepEqual(dropped.map((r) => [r.id, r.linkedId]), [[uuid(1), uuid(77)]]);
    assert.ok(result.report.some((r) => r.code === "selfLink"));
});

test("a link from an imported item to a local item is kept and the local item gets the back-link", () => {
    const g = group(1, "Inbox");
    const local = localOf({ groups: asRecord(g), todos: asRecord(item(1, g.id, { title: "Local" })) });
    const imported = dataOf(file({ groups: asRecord(g), todos: asRecord(item(2, g.id, { linkedItemIds: [uuid(1)] })) })).data;
    const result = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    assert.deepEqual(result.todos[uuid(1)].linkedItemIds, [uuid(2)]);
    assert.deepEqual(findProblems(result.todos), []);
});

test("hierarchy breaks are detached and reported: a parent in another group, a parent that is missing, a cycle", () => {
    const a = group(1, "A");
    const b = group(2, "B");
    const local = localOf({ groups: asRecord(a, b) });
    const imported = dataOf(file({ groups: asRecord(a, b), todos: asRecord(
        item(1, a.id), item(2, b.id, { parentId: uuid(1) }),                     // the parent is in another group
        item(3, a.id, { parentId: uuid(99) }),                                    // the parent is not there
        item(4, a.id, { parentId: uuid(5) }), item(5, a.id, { parentId: uuid(4) })) })).data;    // a cycle
    const result = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    assert.equal(result.todos[uuid(2)].parentId, null);
    assert.equal(result.todos[uuid(3)].parentId, null);
    assert.ok([result.todos[uuid(4)].parentId, result.todos[uuid(5)].parentId].includes(null), "the cycle is broken");
    assert.deepEqual(findProblems(result.todos), []);
    assert.deepEqual(new Set(result.report.map((r) => r.code)), new Set(["differentGroupParent", "danglingParent", "parentCycle"]));
});

test("an item of an unknown group goes to the default group; sort position clashes put imported items after the local ones and renumber the list", () => {
    const g = group(1, "Inbox");
    const local = localOf({ groups: asRecord(g), todos: asRecord(item(1, g.id, { sortOrder: 1024 }), item(2, g.id, { sortOrder: 2048 })) });
    const imported = dataOf(file({ groups: asRecord(g), todos: asRecord(
        item(10, g.id, { sortOrder: 1024 }), item(11, uuid(500), { sortOrder: 5120 })) })).data;
    const result = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    const order = Object.values(result.todos).filter((t) => t.groupId === g.id).sort((x, y) => x.sortOrder - y.sortOrder).map((t) => t.id);
    assert.deepEqual(order, [uuid(1), uuid(10), uuid(2), uuid(11)], "the imported item with the clashing position follows the local one");
    assert.equal(new Set(order.map((id) => result.todos[id].sortOrder)).size, 4);
    assert.equal(result.todos[uuid(11)].groupId, g.id, "unknown group: the default group");
    assert.ok(result.report.some((r) => r.code === "unknownGroup" && r.id === uuid(11)));
    assert.ok(result.report.some((r) => r.code === "renumbered"));
});

test("settings are imported only when asked (default off), views included; the default group is mapped; after Replace it comes from the file", () => {
    const local = localOf({ groups: asRecord(group(1, "Café"), group(2, "Work")), settings: { theme: "light", defaultPriority: 1, defaultGroupId: uuid(2) } });
    const imported = dataOf(file({ groups: asRecord(group(11, "cafe")), settings: { theme: "dark", defaultPriority: 4, defaultGroupId: uuid(11), virtualViews: { done: { name: "Finished", color: null } } } })).data;

    const off = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE, importSettings: false });
    assert.deepEqual([off.settings.theme, off.settings.defaultPriority, off.settings.defaultGroupId], ["light", 1, uuid(2)], "local settings stay");

    const on = buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE, importSettings: true });
    assert.deepEqual([on.settings.theme, on.settings.defaultPriority], ["dark", 4]);
    assert.equal(on.settings.defaultGroupId, uuid(1), "the file's default group, mapped to the merged local group");
    assert.equal(on.settings.virtualViews.done.name, "Finished");

    const replaced = buildImportResult(local, imported, { mode: IMPORT_MODES.REPLACE, importSettings: false });
    assert.equal(replaced.settings.defaultGroupId, uuid(11), "after Replace the file's default group");
    assert.equal(replaced.settings.theme, "light", "other settings are not imported");
    const noDefault = buildImportResult(local, dataOf(file({ groups: asRecord(group(21, "Only"), group(22, "Second", 1)), settings: { defaultGroupId: uuid(999) } })).data, { mode: IMPORT_MODES.REPLACE });
    assert.equal(noDefault.settings.defaultGroupId, uuid(22), "the first group by sortOrder when the file's default group does not exist");
});

test("the input is never changed: a frozen local state and the sanitized file survive the planning", () => {
    const g = group(1, "Inbox");
    const local = structuredClone(localOf({ groups: asRecord(g), todos: asRecord(item(1, g.id)) }));
    const frozen = JSON.stringify(local);
    const imported = dataOf(file({ groups: asRecord(g), todos: asRecord(item(1, g.id, { title: "File" }), item(2, g.id, { linkedItemIds: [uuid(1)] })) })).data;
    const importedBefore = JSON.stringify(imported);
    buildImportResult(local, imported, { mode: IMPORT_MODES.MERGE });
    buildImportResult(local, imported, { mode: IMPORT_MODES.REPLACE, importSettings: true });
    assert.equal(JSON.stringify(local), frozen);
    assert.equal(JSON.stringify(imported), importedBefore);
});

// ---------------------------------------------------------------- the manager: backup, apply, rollback

async function openTab({ adapter = new MemoryStorageAdapter(), seed = true } = {}) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let inbox = Object.values(storage.getGroups())[0] ?? null;
    if (seed && !inbox) {
        inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    }
    const manager = new ImportExportManager(storage, { appVersion: () => "1.2.3", events });
    return { storage, settings, manager, events, adapter, inbox, todos: new TodoManager(storage, settings, { events }), groups: new GroupManager(storage, { events }), undo: new UndoManager(storage, { events }), recovery: new RecoveryManager(storage) };
}
const snapshot = (storage) => structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups(), settings: storage.getSettings() });

test("AC-28 / AC-27: an exported file imported into an empty store gives identical TODOs, groups and settings, field by field, without repairs", async () => {
    const source = await openTab();
    await source.groups.create({ name: "Work", color: "#3b82c4" });
    const parent = (await source.todos.create({ title: "Parent", comments: "line 1\nline 2", priority: 3, color: "#ffd700", urls: [{ id: uuid(70), label: "Docs", url: "https://example.com/a" }] })).todo;
    const kid = (await source.todos.create({ title: "Kid", state: "done" })).todo;
    const friend = (await source.todos.create({ title: "Friend", groupId: Object.values(source.storage.getGroups()).find((g) => g.name === "Work").id })).todo;
    await source.storage.transaction((tx) => {
        const w = tx.workingTodos();
        w[kid.id].parentId = parent.id; w[kid.id].doneAt = w[kid.id].doneAt ?? T;
        w[parent.id].linkedItemIds = [friend.id]; w[friend.id].linkedItemIds = [parent.id];
        for (const id of [kid.id, parent.id, friend.id]) tx.putTodo(w[id]);
    }, { label: "relations" });
    await source.settings.setMany({ theme: "dark", defaultPriority: 2, newTodoState: "new" });
    await source.settings.setVirtualView("done", { name: "Finished", color: "#aabbcc" });
    const exported = source.manager.buildExport();

    const target = await openTab({ seed: false });
    assert.equal(Object.keys(target.storage.getGroups()).length, 0, "an empty store");
    const prepared = target.manager.prepareImport(exported.text);
    assert.equal(prepared.ok, true);
    assert.deepEqual(prepared.prepared.report, [], "nothing to repair");
    const result = await target.manager.applyImport(prepared.prepared, { mode: IMPORT_MODES.MERGE, importSettings: true });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.report, [], "no repairs of any kind");
    const sourceData = source.manager.buildData();
    assert.deepEqual(snapshot(target.storage).todos, sourceData.todos, "TODOs identical field by field, modifiedAt included");
    assert.deepEqual(snapshot(target.storage).groups, sourceData.groups);
    assert.deepEqual(snapshot(target.storage).settings, sourceData.settings);
    assert.deepEqual(findProblems(target.storage.getAllTodos()), []);
});

test("AC-35: a file with an invalid structure is rejected and the existing data is unchanged (nothing is written)", async () => {
    const tab = await openTab();
    await tab.todos.create({ title: "Mine" });
    const before = snapshot(tab.storage);
    const writes = tab.storage.stats.writes;
    for (const text of ["{nope", "[]", JSON.stringify(file({ todos: [] })), JSON.stringify(file({ schemaVersion: 5 })), JSON.stringify(file({ groups: asRecord(GA), todos: { [uuid(1)]: { ...item(1, GA.id), state: "x" } } }))]) {
        const prepared = tab.manager.prepareImport(text);
        assert.equal(prepared.ok, false);
    }
    assert.equal(tab.storage.stats.writes, writes);
    assert.deepEqual(snapshot(tab.storage), before);
    assert.equal(tab.storage.getBackup(), null, "not even a backup was made");
});

test("AC-36: the backup is made before applying, kept after a successful import, and describes the data before it", async () => {
    const tab = await openTab();
    await tab.todos.create({ title: "Before 1" });
    await tab.todos.create({ title: "Before 2" });
    const before = snapshot(tab.storage);
    const other = group(300, "Imported");
    const prepared = tab.manager.prepareImport(JSON.stringify(file({ groups: asRecord(other), todos: asRecord(item(1, other.id, { title: "From file" })) }))).prepared;
    const done = [];
    tab.events.on(EVENTS.IMPORT_COMPLETED, (detail) => done.push(detail.counts));

    const result = await tab.manager.applyImport(prepared, { mode: IMPORT_MODES.REPLACE });
    assert.equal(result.ok, true);
    assert.deepEqual(result.counts, { added: 1, overwritten: 0, removed: 2, groupsAdded: 1, groupsMerged: 0 });
    assert.deepEqual(Object.values(tab.storage.getAllTodos()).map((t) => t.title), ["From file"]);
    const backup = tab.storage.getBackup();
    assert.equal(backup.reason, "import");
    assert.deepEqual(backup.data.todos, before.todos, "the backup holds the data before the import");
    assert.deepEqual(backup.data.groups, before.groups);
    assert.deepEqual(backup.data.settings, before.settings);
    assert.deepEqual(tab.manager.backupInfo().counts, { todos: 2, groups: 1 });
    assert.deepEqual(done, [result.counts], "import:completed was announced");
    assert.equal(tab.storage.getMeta().checkedRevision, tab.storage.getRevision(), "the integrity check ran");
});

test("AC-36: if applying the import fails, the backup is restored in ONE write and the result says so; the data is as before", async () => {
    const adapter = new MemoryStorageAdapter();
    const tab = await openTab({ adapter });
    await tab.todos.create({ title: "Precious" });
    const before = snapshot(tab.storage);
    const prepared = tab.manager.prepareImport(JSON.stringify(file({ groups: asRecord(GA), todos: asRecord(item(1, GA.id, { title: "From file" })) }))).prepared;

    const realSet = adapter.set.bind(adapter);
    let calls = 0;
    const sets = [];
    adapter.set = async (values) => { calls++; sets.push(Object.keys(values)); if (calls === 2) throw new WriteFailedError(); return realSet(values); };   // 1 = the backup, 2 = the apply, 3 = the restore
    const result = await tab.manager.applyImport(prepared, { mode: IMPORT_MODES.REPLACE });
    adapter.set = realSet;

    assert.deepEqual([result.ok, result.reason, result.restored], [false, "applyFailed", true]);
    assert.equal(calls, 3, "backup, failed apply, ONE restore write");
    assert.ok(["todos", "groups", "settings", "schemaVersion"].every((key) => sets[2].includes(key)), "the restore is a single write that holds all the data");
    assert.deepEqual(snapshot(tab.storage), before, "the data is exactly as before the import");
    assert.ok(tab.manager.backupInfo(), "the backup stays in its slot");
});

test("AC-36: if even the backup cannot be written nothing is changed and the import does not start", async () => {
    const adapter = new MemoryStorageAdapter();
    const tab = await openTab({ adapter });
    await tab.todos.create({ title: "Safe" });
    const before = snapshot(tab.storage);
    const prepared = tab.manager.prepareImport(JSON.stringify(file({ groups: asRecord(GA), todos: asRecord(item(1, GA.id)) }))).prepared;
    adapter.failNextWrites(1);
    const result = await tab.manager.applyImport(prepared, { mode: IMPORT_MODES.REPLACE });
    assert.deepEqual([result.ok, result.reason], [false, "backupFailed"]);
    assert.deepEqual(snapshot(tab.storage), before);
});

test("AC-57 (the function behind it): restoring returns the data to its state before the import in one atomic write and keeps the current data as the new backup", async () => {
    const adapter = new MemoryStorageAdapter();
    const tab = await openTab({ adapter });
    await tab.todos.create({ title: "Original" });
    const before = snapshot(tab.storage);
    const prepared = tab.manager.prepareImport(JSON.stringify(file({ groups: asRecord(GA), todos: asRecord(item(1, GA.id, { title: "Imported" })) }))).prepared;
    await tab.manager.applyImport(prepared, { mode: IMPORT_MODES.REPLACE });
    const afterImport = snapshot(tab.storage);
    assert.ok(JSON.stringify(afterImport.todos) !== JSON.stringify(before.todos), "the import changed the data");

    const realSet = adapter.set.bind(adapter);
    let writes = 0;
    adapter.set = async (values) => { writes++; return realSet(values); };
    const restored = await tab.manager.restoreBackup();
    adapter.set = realSet;
    assert.equal(restored.ok, true);
    assert.equal(writes >= 1, true);
    assert.deepEqual(snapshot(tab.storage).todos, before.todos);
    assert.deepEqual(snapshot(tab.storage).groups, before.groups);
    assert.deepEqual(tab.storage.getBackup().data.todos, afterImport.todos, "the data that was replaced is the new backup: the restore can be reversed once");
    assert.equal(tab.storage.getBackup().reason, "restore");

    await tab.manager.restoreBackup();
    assert.deepEqual(snapshot(tab.storage).todos, afterImport.todos, "reversed");
});

test("restore without a backup says so and changes nothing", async () => {
    const tab = await openTab();
    const before = snapshot(tab.storage);
    assert.deepEqual(await tab.manager.restoreBackup(), { ok: false, reason: "noBackup" });
    assert.equal(tab.manager.backupInfo(), null);
    assert.deepEqual(snapshot(tab.storage), before);
});

test("an import clears the undo history; a Replace also clears the recovery entries, a Merge keeps them; the imported modifiedAt is kept", async () => {
    const tab = await openTab();
    const { todo } = await tab.todos.create({ title: "Undoable" });
    await tab.recovery.put({ itemId: todo.id, groupId: todo.groupId, title: "x", baseModifiedAt: todo.modifiedAt, reason: "conflict", fields: { title: "x", comments: "", state: "opened", priority: 0, color: null, urls: [] } });
    assert.ok(tab.undo.size() > 0);
    const filePart = file({ groups: asRecord(GA), todos: asRecord(item(1, GA.id, {}, { now: "2020-01-01T00:00:00.000Z" })) });
    const merge = await tab.manager.applyImport(tab.manager.prepareImport(JSON.stringify(filePart)).prepared, { mode: IMPORT_MODES.MERGE });
    assert.equal(merge.ok, true);
    assert.equal(tab.undo.size(), 0, "the history is cleared");
    assert.equal(tab.recovery.count(), 1, "a Merge keeps recovery entries");
    assert.equal(tab.storage.getTodo(uuid(1)).modifiedAt, "2020-01-01T00:00:00.000Z", "imported timestamps are kept");
    await tab.manager.applyImport(tab.manager.prepareImport(JSON.stringify(filePart)).prepared, { mode: IMPORT_MODES.REPLACE });
    assert.equal(tab.recovery.count(), 0, "a Replace clears them");
});

test("repairs of the file and of the integrity check end up in the report; the stored data is consistent afterwards", async () => {
    const tab = await openTab();
    const g = group(1, "Inbox");
    const text = JSON.stringify(file({ groups: asRecord(g), todos: asRecord(
        item(1, g.id, { color: "nope", linkedItemIds: [uuid(404)], title: "x".repeat(1030) }), item(2, g.id, { parentId: uuid(405) })) }));
    const result = await tab.manager.applyImport(tab.manager.prepareImport(text).prepared, { mode: IMPORT_MODES.MERGE });
    assert.equal(result.ok, true);
    assert.deepEqual(new Set(result.report.map((r) => r.code)), new Set(["repairColor", "repairTitle", "danglingLink", "danglingParent", "groupMerged"]));
    assert.equal(tab.storage.getTodo(uuid(1)).color, null);
    assert.equal(Array.from(tab.storage.getTodo(uuid(1)).title).length, 1024);
    assert.deepEqual(findProblems(tab.storage.getAllTodos()), []);
});

test("there is no size limit: 3,000 items import and stay consistent", async () => {
    const tab = await openTab();
    const g = group(1, "Inbox");
    const todos = {};
    for (let i = 1; i <= 3000; i++) todos[uuid(1000 + i)] = createTodo({ groupId: g.id, title: `Bulk ${i}`, sortOrder: i * 1024, parentId: i % 10 === 0 ? uuid(1000 + i - 1) : null }, { id: uuid(1000 + i), now: T });
    const prepared = tab.manager.prepareImport(JSON.stringify(file({ groups: asRecord(g), todos })));
    assert.equal(prepared.ok, true);
    const started = performance.now();
    const result = await tab.manager.applyImport(prepared.prepared, { mode: IMPORT_MODES.MERGE });
    assert.equal(result.ok, true, JSON.stringify(result.reason));
    assert.equal(Object.keys(tab.storage.getAllTodos()).length, 3000);
    assert.deepEqual(findProblems(tab.storage.getAllTodos()), []);
    assert.ok(performance.now() - started < 20000, "finishes in reasonable time");
});

test("defaults are not touched when settings are not imported; the importer never invents settings", async () => {
    const tab = await openTab();
    const before = structuredClone(tab.storage.getSettings());
    const text = JSON.stringify(file({ groups: asRecord(GA), todos: {}, settings: { ...defaultSettings(), theme: "dark", undoLevels: 9 } }));
    await tab.manager.applyImport(tab.manager.prepareImport(text).prepared, { mode: IMPORT_MODES.MERGE, importSettings: false });
    assert.deepEqual(tab.storage.getSettings(), before);
});
