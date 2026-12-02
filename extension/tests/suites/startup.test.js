// Startup flow: first start (AC-65), migration and safe-mode cases (AC-64 storage part), integrity check (AC-91).
import { assert, isBrowser, messages, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { AppController } from "../../app/core/app-controller.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { migrateStored, MigrationError, planMigration, CURRENT_SCHEMA_VERSION } from "../../app/core/migration.js";
import { REPAIR_MESSAGE_KEYS, repairRelationships, runIntegrityCheck, validateStoredData } from "../../app/core/integrity-check.js";
import { findProblems } from "../../app/core/relationship-rules.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";
import { newId } from "../../app/utils/id-utils.js";

suite("Startup");

const NOW = "2026-11-24T09:00:00.000Z";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function boot(adapter, options = {}) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    const settings = new SettingsManager(storage, { events });
    const controller = new AppController({ storage, settings, ...options });
    return { storage, settings, controller, events };
}

function countWrites(adapter) {
    const log = [];
    const original = adapter.set.bind(adapter);
    adapter.set = async (items) => { log.push(Object.keys(items).sort()); return original(items); };
    return log;
}

// Raw, valid stored data (as the application would have written it), built without the StorageManager.
function rawData({ todos = [], groups = null, settings = {}, revision = 5, checkedRevision = 5, schemaVersion = CURRENT_SCHEMA_VERSION } = {}) {
    const group = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: NOW });
    const groupList = groups ?? [group];
    return {
        group: groupList[0],
        stored: {
            schemaVersion,
            todos: Object.fromEntries(todos.map((t) => [t.id, t])),
            groups: Object.fromEntries(groupList.map((g) => [g.id, g])),
            settings: { defaultGroupId: groupList[0].id, ...settings },
            meta: { lastExportedAt: null, recovery: [], revision, writerId: "old", checkedRevision },
            undoHistory: [{ id: newId(), label: "old", at: NOW, todos: {}, groups: {} }]
        }
    };
}
const todoIn = (groupId, title, extra = {}) => ({ ...createTodo({ groupId, title, sortOrder: 1024 }, { now: NOW }), ...extra });

test("AC-65: first start creates the default group and settings, shows the empty state, no sample data", async () => {
    const adapter = new MemoryStorageAdapter();
    const log = countWrites(adapter);
    const { storage, settings, controller } = boot(adapter);
    const result = await controller.startup();
    assert.equal(result.mode, "ready");
    assert.equal(result.firstStart, true);
    assert.deepEqual(result.repairs, []);
    assert.equal(log.length, 1, "one write");
    assert.deepEqual(log[0], ["groups", "meta", "schemaVersion", "settings"]);

    const groups = Object.values(storage.getGroups());
    assert.equal(groups.length, 1);
    assert.equal(groups[0].name, "Inbox");
    assert.deepEqual(storage.getAllTodos(), {}, "no sample data");
    assert.equal(storage.getSchemaVersion(), CURRENT_SCHEMA_VERSION);
    assert.equal(settings.get("defaultGroupId"), groups[0].id);
    assert.equal(settings.get("hintsDismissed"), false, "the hint strip will show once");
    assert.equal(settings.get("newTodoState"), "opened");
    assert.equal(settings.get("autosaveDebounceMs"), 300000);
    assert.deepEqual(storage.getSettings().virtualViews.all, { name: "All Items", color: null }, "default names are saved as data");
    assert.equal(storage.getMeta().checkedRevision, storage.getRevision(), "nothing to check right after the first start");
    assert.equal(storage.getUndoHistory().length, 0);

    // the next start is not a first start and writes nothing
    const again = boot(adapter);
    log.length = 0;
    const second = await again.controller.startup();
    assert.deepEqual({ mode: second.mode, firstStart: second.firstStart, migrated: second.migrated, repairs: second.repairs }, { mode: "ready", firstStart: false, migrated: null, repairs: [] });
    assert.equal(log.length, 0);
    assert.equal(Object.keys(again.storage.getGroups()).length, 1);
});

test("migration framework: chain, newer version, missing version, failing step", () => {
    const migrations = {
        1: (s) => ({ ...s, todos: Object.fromEntries(Object.entries(s.todos).map(([id, t]) => [id, { ...t, comments: t.notes ?? "", notes: undefined }])) }),
        2: (s) => ({ ...s, settings: { ...s.settings, theme: "system" } })
    };
    assert.deepEqual(planMigration(3, { current: 3, migrations }), { needed: false, from: 3, to: 3, steps: [] });
    assert.deepEqual(planMigration(1, { current: 3, migrations }).steps, [1, 2]);
    const fixture = { schemaVersion: 1, todos: { a: { id: "a", notes: "old text" } }, groups: {}, settings: {} };
    const out = migrateStored(fixture, { current: 3, migrations });
    assert.deepEqual({ from: out.from, to: out.to, migrated: out.migrated }, { from: 1, to: 3, migrated: true });
    assert.equal(out.stored.schemaVersion, 3);
    assert.equal(out.stored.todos.a.comments, "old text");
    assert.equal(out.stored.settings.theme, "system");
    assert.equal(fixture.schemaVersion, 1, "the input is not changed");
    assert.equal(fixture.settings.theme, undefined);

    for (const [version, code] of [[4, "newer"], [null, "missing"], [0, "missing"], ["1", "missing"]]) {
        const error = (() => { try { planMigration(version, { current: 3, migrations }); } catch (e) { return e; } })();
        assert.ok(error instanceof MigrationError, `version ${String(version)}`);
        assert.equal(error.code, code);
    }
    assert.throws(() => planMigration(1, { current: 3, migrations: { 1: migrations[1] } }), /No migration from schema 2/);
    const failing = (() => { try { migrateStored(fixture, { current: 2, migrations: { 1: () => { throw new Error("bad"); } } }); } catch (e) { return e; } })();
    assert.equal(failing.code, "failed");
    assert.equal(failing.cause.message, "bad");
    assert.equal((() => { try { migrateStored(fixture, { current: 2, migrations: { 1: () => null } }); } catch (e) { return e.code; } })(), "failed");
});

test("AC-64: a migration runs before the UI, from an old-version fixture, and clears the old undo steps", async () => {
    const migrations = { 1: (s) => ({ ...s, todos: Object.fromEntries(Object.entries(s.todos).map(([id, t]) => [id, { ...t, comments: `${t.comments} [v2]` }])) }) };
    const { group, stored } = rawData({ todos: [], schemaVersion: 1 });
    const item = todoIn(group.id, "Old item", { comments: "text" });
    stored.todos[item.id] = item;
    const adapter = new MemoryStorageAdapter(stored);
    const { storage, controller } = boot(adapter, { migrations, currentVersion: 2 });
    const result = await controller.startup();
    assert.equal(result.mode, "ready");
    assert.deepEqual(result.migrated, { from: 1, to: 2 });
    assert.equal(storage.getSchemaVersion(), 2);
    assert.equal(storage.getTodo(item.id).comments, "text [v2]");
    assert.equal(storage.getTodo(item.id).title, "Old item");
    assert.equal(storage.getUndoHistory().length, 0);
    assert.equal(storage.getMeta().checkedRevision, storage.getRevision(), "the integrity check ran after the migration");
    assert.equal(adapter.snapshot().schemaVersion, 2);
});

test("AC-64: a failing migration, newer data, missing version, invalid data and unreadable storage all end in safe mode, nothing changed", async () => {
    const safe = async (adapter, expectedReason, options = {}) => {
        const before = adapter.snapshot();
        const { controller } = boot(adapter, options);
        const result = await controller.startup();
        assert.equal(result.mode, "safe", expectedReason);
        assert.equal(result.reason, expectedReason);
        assert.deepEqual(adapter.snapshot(), before, `${expectedReason}: storage unchanged`);
        return result;
    };
    const base = () => rawData({ todos: [] });

    const old = () => rawData({ todos: [], schemaVersion: 1 });
    const failing = await safe(new MemoryStorageAdapter(old().stored), "migration", { currentVersion: 2, migrations: { 1: () => { throw new Error("boom"); } } });
    assert.equal(failing.error.code, "failed");
    assert.equal(failing.from, 1);
    await safe(new MemoryStorageAdapter(old().stored), "migration", { currentVersion: 2, migrations: {} });

    await safe(new MemoryStorageAdapter({ ...base().stored, schemaVersion: 9 }), "newer");
    await safe(new MemoryStorageAdapter({ ...base().stored, schemaVersion: undefined }), "invalid");

    // invalid TODO, wrong types
    const { group, stored } = rawData({ todos: [] });
    const bad = todoIn(group.id, "x", { title: "", priority: 9 });
    stored.todos[bad.id] = bad;
    const invalid = await safe(new MemoryStorageAdapter(stored), "invalid");
    assert.deepEqual(invalid.problems.map((p) => `${p.where}/${p.field}/${p.code}`).sort(), ["todos/priority/invalid", "todos/title/invalid"]);
    assert.equal(invalid.total, 2);
    await safe(new MemoryStorageAdapter({ ...base().stored, todos: [] }), "invalid");
    await safe(new MemoryStorageAdapter({ ...base().stored, meta: { revision: "x", checkedRevision: 0, recovery: [], lastExportedAt: null } }), "invalid");
    await safe(new MemoryStorageAdapter({ ...base().stored, groups: { "not-the-id": { ...group } } }), "invalid");

    // unreadable
    const unreadable = new MemoryStorageAdapter(base().stored);
    unreadable.get = async () => { throw new Error("storage is not available"); };
    const { controller } = boot(unreadable);
    const result = await controller.startup();
    assert.equal(result.mode, "safe");
    assert.equal(result.reason, "unreadable");
    assert.match(result.error.message, /not available/);
});

test("the 'Updating your data' screen appears only for a slow migration", async () => {
    const calls = [];
    const ui = { showUpdating: () => calls.push("show"), hideUpdating: () => calls.push("hide") };
    const fast = rawData({ schemaVersion: 1 });
    await boot(new MemoryStorageAdapter(fast.stored), { ui, currentVersion: 2, migrations: { 1: (s) => s } }).controller.startup();
    assert.deepEqual(calls, [], "a fast migration shows nothing");
    const slow = rawData({ schemaVersion: 1 });
    const adapter = new MemoryStorageAdapter(slow.stored);
    adapter.simulateDelay(300);
    const result = await boot(adapter, { ui, currentVersion: 2, migrations: { 1: (s) => s } }).controller.startup();
    assert.equal(result.mode, "ready");
    assert.deepEqual(calls, ["show", "hide"]);
});

test("validateStoredData lists at most 50 problems and counts all", () => {
    const { group, stored } = rawData({});
    for (let i = 0; i < 80; i++) { const t = todoIn(group.id, "x", { priority: 9 }); stored.todos[t.id] = t; }
    const { problems, total } = validateStoredData(stored);
    assert.equal(problems.length, 50);
    assert.equal(total, 80);
    assert.deepEqual(validateStoredData(rawData({}).stored), { problems: [], total: 0 });
});

// A deliberately damaged world: every relationship problem the check knows, plus group and setting problems.
function damagedWorld() {
    const g1 = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: NOW });
    const g2 = createGroup({ name: "inbox", sortOrder: 2048 }, { now: NOW });         // duplicate name
    const ghostGroup = newId();
    const t = {};
    const add = (title, groupId = g1.id, extra = {}) => { const todo = todoIn(groupId, title, extra); t[title] = todo; return todo; };
    add("self"); t.self.parentId = t.self.id;
    add("orphan", g1.id, { parentId: newId() });
    const parent = add("parent");
    add("othergroup", g2.id, { parentId: parent.id });
    add("cycleA"); add("cycleB"); t.cycleA.parentId = t.cycleB.id; t.cycleB.parentId = t.cycleA.id;
    let prev = null;
    for (let i = 1; i <= 12; i++) { const n = add(`deep${i}`, g1.id, { parentId: prev }); prev = n.id; }
    add("one"); add("two"); t.one.linkedItemIds = [t.two.id, t.two.id, t.one.id, newId()];
    add("closed", g1.id, { state: "done", doneAt: NOW, closedByParentId: parent.id, stateBeforeClose: "new" });
    add("lost", ghostGroup);
    add("doneNoDate", g1.id, { state: "done", doneAt: null });
    const todos = Object.values(t);
    const { stored } = rawData({ todos, groups: [g1, g2], settings: { undoLevels: 5000, theme: "blue", virtualViews: "nope", defaultGroupId: newId() }, revision: 7, checkedRevision: 3 });
    return { stored, t, g1, g2 };
}

test("integrity check: repairs every relationship problem in one write, without touching texts, dates or undo", async () => {
    const { stored, t, g1, g2 } = damagedWorld();
    const adapter = new MemoryStorageAdapter(stored);
    const log = countWrites(adapter);
    const { storage, controller } = boot(adapter);
    const result = await controller.startup();
    assert.equal(result.mode, "ready");
    assert.equal(log.length, 1, "all repairs in ONE write");
    const codes = [...new Set(result.repairs.map((r) => r.code))].sort();
    assert.deepEqual(codes, ["danglingLink", "danglingParent", "defaultGroup", "differentGroupParent", "doneAtMismatch", "duplicateLink", "groupNameDuplicate", "invalidSetting", "oneSidedLink",
        "parentCycle", "selfLink", "selfParent", "staleMarker", "tooDeep", "unknownGroup"]);
    assert.deepEqual(findProblems(storage.getAllTodos()), [], "the same rules that define the problems find none left");
    assert.equal(storage.getMeta().checkedRevision, storage.getRevision());
    assert.equal(storage.getMeta().revision, 8);

    // what was repaired
    const todos = storage.getAllTodos();
    assert.equal(todos[t.self.id].parentId, null);
    assert.equal(todos[t.orphan.id].parentId, null);
    assert.equal(todos[t.othergroup.id].parentId, null);
    assert.equal(todos[t.othergroup.id].groupId, g2.id, "a detached item keeps its group");
    assert.equal(todos[t.lost.id].groupId, g1.id, "an unknown group is replaced by the default group");
    assert.deepEqual(todos[t.one.id].linkedItemIds, [t.two.id]);
    assert.deepEqual(todos[t.two.id].linkedItemIds, [t.one.id], "the link is two-sided now");
    assert.equal(todos[t.closed.id].closedByParentId, null);
    assert.equal(todos[t.closed.id].state, "done", "the item keeps its state");
    assert.equal([todos[t.cycleA.id].parentId, todos[t.cycleB.id].parentId].filter((p) => p === null).length, 1, "exactly one cycle member was detached");
    assert.equal(todos[t.deep11.id].parentId, null, "the first item below level 10 was detached");
    assert.equal(todos[t.deep12.id].parentId, t.deep11.id, "its own subitems stay with it");
    const names = Object.values(storage.getGroups()).map((g) => g.name).sort();
    assert.deepEqual(names, ["Inbox", "inbox (2)"]);
    assert.equal(storage.getSettings().defaultGroupId, g1.id);
    assert.equal(storage.getSettings().undoLevels, 50, "an invalid setting is reset to its default");
    assert.equal(storage.getSettings().theme, "system");
    assert.equal(storage.getSettings().virtualViews.all.name, "All Items");

    // texts and dates untouched; no undo entry for repairs
    for (const todo of Object.values(t)) {
        assert.equal(todos[todo.id].title, todo.title);
        assert.equal(todos[todo.id].comments, todo.comments);
        assert.equal(todos[todo.id].modifiedAt, todo.modifiedAt, `${todo.title}: modifiedAt untouched`);
    }
    assert.equal(storage.getUndoHistory().length, 1, "only the old entry; the repair added none");

    // the next start has nothing to do and writes nothing
    const next = boot(adapter);
    log.length = 0;
    const second = await next.controller.startup();
    assert.deepEqual(second.repairs, []);
    assert.equal(log.length, 0);
});

test("integrity check runs only when the revision changed, always after a migration, and a slow check runs after the first render", async () => {
    const { group, stored } = rawData({ todos: [], revision: 5, checkedRevision: 5 });
    const adapter = new MemoryStorageAdapter(stored);
    const log = countWrites(adapter);
    const first = boot(adapter);
    await first.controller.startup();
    assert.equal(log.length, 0, "revision equals checkedRevision: no check, no write");

    // another change makes the revision differ from the checked one
    await first.storage.transaction((tx) => { const todo = createTodo({ groupId: group.id, title: "New", sortOrder: 1024 }); tx.putTodo(todo); }, { label: "add" });
    log.length = 0;
    const second = boot(adapter);
    const result = await second.controller.startup();
    assert.equal(log.length, 1, "the check ran (it records checkedRevision)");
    assert.equal(second.storage.getMeta().checkedRevision, second.storage.getRevision());
    assert.deepEqual(result.repairs, []);

    // a check that was slow last time is deferred
    const slow = damagedWorld();
    slow.stored.meta.lastCheckMs = 450;
    const slowAdapter = new MemoryStorageAdapter(slow.stored);
    const slowApp = boot(slowAdapter);
    const slowResult = await slowApp.controller.startup();
    assert.equal(slowResult.mode, "ready");
    assert.deepEqual(slowResult.repairs, [], "nothing repaired before the first render");
    assert.equal(typeof slowResult.deferredCheck, "function");
    assert.notEqual(findProblems(slowApp.storage.getAllTodos()).length, 0);
    const later = await slowResult.deferredCheck();
    assert.ok(later.length > 5);
    assert.deepEqual(findProblems(slowApp.storage.getAllTodos()), []);

    // forced check
    const forced = await runIntegrityCheck(slowApp.storage, { force: true });
    assert.equal(forced.skipped, false);
    assert.equal((await runIntegrityCheck(slowApp.storage)).skipped, true);
});

test("a failing integrity check does not stop the start", async () => {
    const { group, stored } = rawData({ todos: [], revision: 5, checkedRevision: 1 });
    const adapter = new MemoryStorageAdapter(stored);
    const { controller } = boot(adapter);
    let first = true;
    const original = adapter.set.bind(adapter);
    adapter.set = async (items) => { if (first) { first = false; throw new Error("write failed"); } return original(items); };
    const warn = console.warn; console.warn = () => {};
    const result = await controller.startup();
    console.warn = warn;
    assert.equal(result.mode, "ready");
    assert.deepEqual(result.repairs, []);
    assert.equal(group.name, "Inbox");
});

test("a store without groups gets a default group and the items move into it", async () => {
    const orphanGroup = newId();
    const item = todoIn(orphanGroup, "Alone");
    const { stored } = rawData({ todos: [item], checkedRevision: 1 });
    stored.groups = {};
    delete stored.settings.defaultGroupId;
    const adapter = new MemoryStorageAdapter(stored);
    const { storage, controller } = boot(adapter);
    const result = await controller.startup();
    assert.equal(result.mode, "ready");
    assert.deepEqual([...new Set(result.repairs.map((r) => r.code))].sort(), ["noGroup", "unknownGroup"]);
    const groups = Object.values(storage.getGroups());
    assert.equal(groups.length, 1);
    assert.equal(groups[0].name, "Inbox");
    assert.equal(storage.getTodo(item.id).groupId, groups[0].id);
    assert.equal(storage.getSettings().defaultGroupId, groups[0].id);
});

function mulberry32(seed) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

test("AC-91: randomly damaged data is always repaired to a state the relationship rules accept, and the repair is idempotent", () => {
    let repairedTotal = 0;
    for (let seed = 1; seed <= 150; seed++) {
        const rnd = mulberry32(seed);
        const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
        const groupIds = ["g1", "g2", "g3"];
        const ids = Array.from({ length: 5 + Math.floor(rnd() * 30) }, (_, i) => `t${i}`);
        const todos = {};
        for (const id of ids) {
            todos[id] = {
                id, title: id, createdAt: NOW, modifiedAt: NOW, doneAt: null, closedByParentId: null, stateBeforeClose: null, comments: "", priority: 0, color: null, urls: [],
                linkedItemIds: [], parentId: rnd() < 0.7 ? pick([...ids, "ghost"]) : null, groupId: pick([...groupIds, "ghostGroup"]), state: pick(["new", "opened", "done"]), sortOrder: 1024
            };
            if (todos[id].state === "done") todos[id].doneAt = NOW;
            for (let k = Math.floor(rnd() * 4); k > 0; k--) todos[id].linkedItemIds.push(pick([...ids, "ghost"]));
            if (rnd() < 0.3) { todos[id].closedByParentId = pick(ids); todos[id].stateBeforeClose = pick(["new", "opened", null]); }
        }
        const result = repairRelationships(todos, { groupIds: new Set(groupIds), defaultGroupId: "g1" });
        repairedTotal += result.repairs.length;
        assert.deepEqual(findProblems(todos), [], `seed ${seed}`);
        for (const todo of Object.values(todos)) assert.ok(groupIds.includes(todo.groupId), `seed ${seed}: group ${todo.groupId}`);
        const again = repairRelationships(todos, { groupIds: new Set(groupIds), defaultGroupId: "g1" });
        assert.deepEqual(again.repairs, [], `seed ${seed}: a second repair finds nothing`);
    }
    assert.ok(repairedTotal > 1500, `the damage was too mild: ${repairedTotal} repairs`);
});

test("every repair code has a message", () => {
    for (const [code, key] of Object.entries(REPAIR_MESSAGE_KEYS)) assert.ok(messages[key], `repair code ${code}: no message ${key}`);
    assert.equal(Object.keys(REPAIR_MESSAGE_KEYS).length, 18);
    assert.ok(messages.safeModeTitle && messages.workspaceEmpty);
});

if (isBrowser) {
    test.skip("AC-91: the integrity check imports the relationship rules", "needs the file system; run node extension/tests/run-node.mjs");
} else {
    test("AC-91: the integrity check imports the relationship rules and has no rule of its own", async () => {
        const { readFileSync } = await import("node:fs");
        const { fileURLToPath } = await import("node:url");
        const src = readFileSync(fileURLToPath(new URL("../../app/core/integrity-check.js", import.meta.url)), "utf8");
        assert.match(src, /from "\.\/relationship-rules\.js"/);
        assert.match(src, /findProblems/);
        assert.match(src, /clearStaleMarkers/);
        assert.match(src, /depthOf/);
    });
}
