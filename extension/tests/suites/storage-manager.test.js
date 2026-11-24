// StorageManager: transaction, validation, undo entries, failed writes, two tabs, uiState, lock fallback.
// Two StorageManager instances on one MemoryStorageAdapter simulate two tabs.
import { assert, assertTestAdapter, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { hasWebLocks, LockTimeoutError, withStoredLock, withWebLock } from "../../app/core/lock.js";
import { StorageError, StorageManager, STORAGE_ERRORS, mergeUiState } from "../../app/managers/storage-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";
import { addLink, setParent, setState, deleteItem } from "../../app/core/relationship-rules.js";

suite("StorageManager");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CLOCK_START = Date.parse("2026-11-24T10:00:00.000Z");

// A tab: a manager with its own event bus and a clock that advances one second per reading.
async function openTab(adapter, { load = true } = {}) {
    let tick = 0;
    const events = createEventBus();
    const synced = [];
    events.on(EVENTS.STORAGE_SYNCED, (detail) => synced.push(detail));
    const manager = new StorageManager(adapter, { events, now: () => new Date(CLOCK_START + 1000 * tick++).toISOString() });
    if (load) await manager.load();
    return { manager, synced, events };
}

// Counts the set calls of an adapter.
function countWrites(adapter) {
    const log = [];
    const original = adapter.set.bind(adapter);
    adapter.set = async (items) => { log.push(Object.keys(items).sort()); return original(items); };
    return log;
}

// Seeds one group and a few TODOs through real transactions.
async function seed(manager, { todos = 3 } = {}) {
    const now = "2026-11-24T09:00:00.000Z";                  // before the test clock, so a touch is visible
    const group = createGroup({ name: "Inbox", sortOrder: 1024 }, { now });
    const items = Array.from({ length: todos }, (_, i) => createTodo({ groupId: group.id, title: `Item ${i + 1}`, sortOrder: (i + 1) * 1024 }, { now }));
    await manager.transaction((tx) => { tx.putGroup(group); for (const t of items) tx.putTodo(t); }, { label: "seed" });
    return { group, items };
}

const problemCodes = (error) => error.problems.map((p) => `${p.kind}:${p.field ?? p.code}${p.field ? `/${p.code}` : ""}`).sort();

test("first start: nothing stored, then one transaction writes everything in ONE set call", async () => {
    const adapter = assertTestAdapter(new MemoryStorageAdapter());
    const log = countWrites(adapter);
    const { manager } = await openTab(adapter);
    assert.equal((await manager.load()).empty, true);
    const { group, items } = await seed(manager);
    assert.deepEqual(log, [["groups", "meta", "todos", "undoHistory"]], "exactly one write, with these keys");
    assert.equal(manager.getRevision(), 1);
    assert.equal(manager.getMeta().writerId, manager.writerId);
    assert.deepEqual(Object.keys(manager.getAllTodos()).sort(), items.map((t) => t.id).sort());
    assert.equal(manager.getGroup(group.id).name, "Inbox");
    assert.equal(manager.getTodo("nope"), null);
    assert.equal(manager.getTodo("constructor"), null);
    assert.equal(adapter.snapshot().meta.revision, 1);
});

test("AC-26: data, groups and settings survive a restart (a new manager on the same storage)", async () => {
    const adapter = new MemoryStorageAdapter();
    const first = (await openTab(adapter)).manager;
    const { group, items } = await seed(first);
    await first.transaction((tx) => tx.setSetting("defaultView", "tiles"), { label: "settings" });
    const second = (await openTab(adapter)).manager;           // "after closing and reopening Edge"
    assert.equal((await second.load()).empty, false);
    assert.deepEqual(second.getTodo(items[1].id), first.getTodo(items[1].id));
    assert.equal(second.getGroup(group.id).name, "Inbox");
    assert.equal(second.getSettings().defaultView, "tiles");
    assert.equal(second.getRevision(), 2);
});

test("cached data is frozen: changing it outside a transaction throws", async () => {
    const { manager } = await openTab(new MemoryStorageAdapter());
    const { items } = await seed(manager);
    assert.throws(() => { manager.getTodo(items[0].id).title = "hacked"; }, TypeError);
    assert.throws(() => { manager.getTodo(items[0].id).linkedItemIds.push("x"); }, TypeError);
    assert.throws(() => { manager.getAllTodos()["x"] = {}; }, TypeError);
    assert.equal(manager.getTodo(items[0].id).title, "Item 1");
});

test("modifiedAt: set on a real change, not on a no-op, not on create, optional with touch:false", async () => {
    const adapter = new MemoryStorageAdapter();
    const { manager } = await openTab(adapter);
    const { items } = await seed(manager);
    const created = manager.getTodo(items[0].id);
    assert.equal(created.modifiedAt, created.createdAt, "creating does not touch modifiedAt");

    const log = countWrites(adapter);
    await manager.transaction((tx) => tx.putTodo(tx.getTodo(items[0].id)), { label: "autosave without change" });
    assert.deepEqual(log, [], "an autosave that found no change writes nothing");
    assert.equal(manager.getRevision(), 1);
    assert.equal(manager.getTodo(items[0].id).modifiedAt, created.modifiedAt);

    await manager.transaction((tx) => { const t = tx.getTodo(items[0].id); t.comments = "edited"; tx.putTodo(t); }, { label: "edit" });
    const edited = manager.getTodo(items[0].id);
    assert.notEqual(edited.modifiedAt, created.modifiedAt);
    assert.ok(edited.modifiedAt > created.modifiedAt);
    assert.equal(edited.createdAt, created.createdAt);

    await manager.transaction((tx) => { const t = tx.getTodo(items[1].id); t.sortOrder = 5000; tx.putTodo(t, { touch: false }); }, { label: "renumber" });
    assert.equal(manager.getTodo(items[1].id).sortOrder, 5000);
    assert.equal(manager.getTodo(items[1].id).modifiedAt, manager.getTodo(items[1].id).createdAt);
});

test("undo entries hold the before-state; settings changes have none; the history is trimmed to undoLevels", async () => {
    const adapter = new MemoryStorageAdapter();
    const { manager } = await openTab(adapter);
    const { items } = await seed(manager);
    assert.equal(manager.getUndoHistory().length, 1);
    assert.equal(manager.getUndoHistory()[0].label, "seed");
    assert.deepEqual(Object.values(manager.getUndoHistory()[0].todos), [null, null, null], "created records have no before-state");

    const before = manager.getTodo(items[0].id);
    await manager.transaction((tx) => { const t = tx.getTodo(items[0].id); t.title = "Renamed"; tx.putTodo(t); }, { label: "rename" });
    const entry = manager.getUndoHistory()[1];
    assert.equal(entry.label, "rename");
    assert.deepEqual(entry.todos, { [items[0].id]: before });
    assert.deepEqual(entry.groups, {});

    await manager.transaction((tx) => tx.setSetting("exportReminder", false), { label: "settings" });
    assert.equal(manager.getUndoHistory().length, 2, "no undo entry for settings");

    await manager.transaction((tx) => { const t = tx.getTodo(items[1].id); t.title = "No entry"; tx.putTodo(t); }, { label: "undo engine", undo: false });
    assert.equal(manager.getUndoHistory().length, 2, "undo:false adds no entry");

    await manager.transaction((tx) => tx.setSetting("undoLevels", 2), { label: "levels" });
    for (const title of ["a", "b", "c"]) {
        await manager.transaction((tx) => { const t = tx.getTodo(items[2].id); t.title = title; tx.putTodo(t); }, { label: title });
    }
    assert.deepEqual(manager.getUndoHistory().map((e) => e.label), ["b", "c"]);
    assert.deepEqual(adapter.snapshot().undoHistory.map((e) => e.label), ["b", "c"]);
});

test("validation refuses bad data and writes nothing", async () => {
    const adapter = new MemoryStorageAdapter();
    const { manager } = await openTab(adapter);
    const { group, items } = await seed(manager);
    const stored = adapter.snapshot();
    const log = countWrites(adapter);

    const refuse = async (label, fn, expected) => {
        const error = await assert.rejects(() => manager.transaction(fn, { label }), StorageError);
        assert.equal(error.code, STORAGE_ERRORS.VALIDATION, label);
        assert.deepEqual(problemCodes(error), expected, label);
        assert.deepEqual(adapter.snapshot(), stored, `${label}: storage unchanged`);
        assert.equal(manager.getRevision(), 1, `${label}: cache unchanged`);
    };

    await refuse("empty title", (tx) => { const t = tx.getTodo(items[0].id); t.title = ""; tx.putTodo(t); }, ["todo:title/invalid"]);
    await refuse("bad color", (tx) => { const t = tx.getTodo(items[0].id); t.color = "red"; tx.putTodo(t); }, ["todo:color/invalid"]);
    await refuse("unknown group", (tx) => { const t = tx.getTodo(items[0].id); t.groupId = createGroup({ name: "x" }).id; tx.putTodo(t); }, ["todo:groupId/unknownGroup"]);
    await refuse("dangling parent", (tx) => { const t = tx.getTodo(items[0].id); t.parentId = createTodo({ groupId: group.id }).id; tx.putTodo(t); }, ["relationship:danglingParent"]);
    await refuse("one-sided link", (tx) => { const t = tx.getTodo(items[0].id); t.linkedItemIds = [items[1].id]; tx.putTodo(t); }, ["relationship:oneSidedLink"]);
    await refuse("cycle", (tx) => {
        const a = tx.getTodo(items[0].id); const b = tx.getTodo(items[1].id);
        a.parentId = b.id; b.parentId = a.id; tx.putTodo(a); tx.putTodo(b);
    }, ["relationship:parentCycle", "relationship:parentCycle"]);
    await refuse("deleting a parent leaves its child dangling", (tx) => {
        const child = tx.getTodo(items[1].id); child.parentId = items[0].id; tx.putTodo(child);
        tx.deleteTodo(items[0].id);
    }, ["relationship:danglingParent"]);
    await refuse("deleting a group that still has items", (tx) => tx.deleteGroup(group.id), ["group:id/groupNotEmpty", "group:id/groupNotEmpty", "group:id/groupNotEmpty"]);
    await refuse("duplicate group name", (tx) => tx.putGroup(createGroup({ name: "INBOX", sortOrder: 2048 })), ["group:name/taken"]);
    assert.deepEqual(log, [], "no write was attempted");

    // A mutator that throws passes its own error through and writes nothing.
    await assert.rejects(() => manager.transaction(() => { throw new RangeError("domain refusal"); }), RangeError);
    assert.deepEqual(adapter.snapshot(), stored);
});

test("relationship operations: rules on workingTodos, changed ids put back, all in one write", async () => {
    const adapter = new MemoryStorageAdapter();
    const { manager } = await openTab(adapter);
    const { items } = await seed(manager, { todos: 4 });
    const [a, b, c, d] = items.map((t) => t.id);
    const log = countWrites(adapter);

    // parent, link and Done cascade
    await manager.transaction((tx) => {
        const todos = tx.workingTodos();
        for (const r of [setParent(todos, b, a), setParent(todos, c, b), addLink(todos, a, d)]) {
            assert.equal(r.ok, true);
            for (const id of r.changed) tx.putTodo(todos[id]);
        }
    }, { label: "build tree" });
    assert.equal(log.length, 1);
    assert.equal(manager.getTodo(c).parentId, b);
    assert.deepEqual(manager.getTodo(d).linkedItemIds, [a], "both sides of the link were written");

    const closeResult = await manager.transaction((tx) => {
        const todos = tx.workingTodos();
        const r = setState(todos, a, "done", "2026-11-24T12:00:00.000Z");
        for (const id of r.changed) tx.putTodo(todos[id]);
        return [...r.changed].sort();
    }, { label: "done" });
    assert.deepEqual(closeResult, [a, b, c].sort());
    assert.deepEqual([a, b, c, d].map((id) => manager.getTodo(id).state), ["done", "done", "done", "new"]);
    assert.ok(manager.getTodo(b).modifiedAt > manager.getTodo(b).createdAt);
    assert.equal(manager.getTodo(d).modifiedAt > manager.getTodo(d).createdAt, true, "the linked item was touched by the link");

    // delete with scrubbing of links and detaching of children
    await manager.transaction((tx) => {
        const todos = tx.workingTodos();
        const r = deleteItem(todos, a, { children: "detach" });
        for (const id of r.removed) tx.deleteTodo(id);
        for (const id of r.changed) tx.putTodo(todos[id]);
    }, { label: "delete a" });
    assert.equal(manager.getTodo(a), null);
    assert.deepEqual(manager.getTodo(d).linkedItemIds, []);
    assert.equal(manager.getTodo(b).parentId, null);
    assert.equal(manager.getTodo(b).closedByParentId, null);
    // the undo entry has the before-state of every record the delete touched
    assert.deepEqual(Object.keys(manager.getUndoHistory().at(-1).todos).sort(), [a, b, c, d].sort());   // c: its Done marker pointed at the deleted a
});

test("AC-49: a failed write leaves data and cache unchanged and the next transaction works", async () => {
    const adapter = new MemoryStorageAdapter();
    const { manager } = await openTab(adapter);
    const { items } = await seed(manager);
    const stored = adapter.snapshot();
    adapter.failNextWrites(1);
    const error = await assert.rejects(() => manager.transaction((tx) => { const t = tx.getTodo(items[0].id); t.title = "Lost"; tx.putTodo(t); }, { label: "edit" }), StorageError);
    assert.equal(error.code, STORAGE_ERRORS.WRITE_FAILED);
    assert.equal(error.cause.name, "WriteFailedError");
    assert.deepEqual(adapter.snapshot(), stored);
    assert.equal(manager.getTodo(items[0].id).title, "Item 1");
    assert.equal(manager.getRevision(), 1);
    await manager.transaction((tx) => { const t = tx.getTodo(items[0].id); t.title = "Saved"; tx.putTodo(t); }, { label: "retry" });
    assert.equal(manager.getTodo(items[0].id).title, "Saved");
    assert.equal(manager.getRevision(), 2);
});

test("LOCK_TIMEOUT: a transaction that cannot get the lock fails cleanly", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = (await openTab(adapter)).manager;
    const b = (await openTab(adapter)).manager;
    const { items } = await seed(a);
    const slow = a.transaction(async (tx) => { await sleep(120); const t = tx.getTodo(items[0].id); t.title = "Slow"; tx.putTodo(t); }, { label: "slow" });
    await sleep(10);
    const error = await assert.rejects(() => b.transaction((tx) => { const t = tx.getTodo(items[1].id); t.title = "Blocked"; tx.putTodo(t); }, { label: "blocked", lockTimeoutMs: 30 }), StorageError);
    assert.equal(error.code, STORAGE_ERRORS.LOCK_TIMEOUT);
    await slow;
    assert.deepEqual(Object.values(adapter.snapshot().todos).map((t) => t.title).sort(), ["Item 2", "Item 3", "Slow"]);
});

test("AC-38 and AC-67: another tab updates without reload, the writer does not reload its own write", async () => {
    const adapter = new MemoryStorageAdapter();
    const tabA = await openTab(adapter);
    const tabB = await openTab(adapter);
    const { items } = await seed(tabA.manager);
    await sleep(20);
    assert.equal(tabB.manager.getTodo(items[0].id)?.title, "Item 1", "the new items reached the other tab");
    assert.equal(tabA.synced.length, 0, "the writer ignores the event of its own write");
    assert.equal(tabA.manager.stats.reloads, 0);
    assert.equal(tabA.manager.stats.remoteApplied, 0);

    const started = performance.now();
    await tabA.manager.transaction((tx) => { const t = tx.getTodo(items[1].id); t.title = "Changed in A"; tx.putTodo(t); }, { label: "edit" });
    while (tabB.manager.getTodo(items[1].id).title !== "Changed in A" && performance.now() - started < 1000) await sleep(5);
    assert.equal(tabB.manager.getTodo(items[1].id).title, "Changed in A");
    assert.ok(performance.now() - started < 1000, "within one second");
    assert.equal(tabB.synced.at(-1).revision, tabA.manager.getRevision());
    assert.deepEqual(tabB.synced.at(-1).keys.sort(), ["meta", "todos", "undoHistory"]);
    assert.equal(tabB.manager.stats.reloads, 0, "applied from the event, no re-read");
    assert.equal(tabA.synced.length, 0);
    assert.equal(tabB.manager.getRevision(), 2);
});

test("two tabs writing at once lose no update", async () => {
    const adapter = new MemoryStorageAdapter();
    adapter.simulateDelay(1);
    const a = (await openTab(adapter)).manager;
    const b = (await openTab(adapter)).manager;
    const { items } = await seed(a, { todos: 1 });
    await sleep(20);
    const bump = (manager) => manager.transaction((tx) => {
        const t = tx.getTodo(items[0].id);
        t.comments = String(Number(t.comments || "0") + 1);
        tx.putTodo(t);
    }, { label: "bump" });
    await Promise.all(Array.from({ length: 12 }, (_, i) => bump(i % 2 === 0 ? a : b)));
    await sleep(30);
    assert.equal(adapter.snapshot().todos[items[0].id].comments, "12");
    assert.equal(adapter.snapshot().meta.revision, 13);
    assert.equal(a.getTodo(items[0].id).comments, "12");
    assert.equal(b.getTodo(items[0].id).comments, "12");
});

test("a tab that never heard of a write re-reads before it writes", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = (await openTab(adapter)).manager;
    const { items } = await seed(a);
    const late = (await openTab(adapter, { load: false })).manager;       // no load(), no listener: knows nothing
    await late.transaction((tx) => { const t = tx.getTodo(items[0].id); t.title = "From the late tab"; tx.putTodo(t); }, { label: "edit" });
    assert.equal(late.stats.reloads, 1);
    assert.equal(Object.keys(adapter.snapshot().todos).length, 3, "the data written by the other tab is still there");
    assert.equal(adapter.snapshot().todos[items[0].id].title, "From the late tab");
});

test("settings, meta and backup go through the transaction too", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = (await openTab(adapter)).manager;
    const b = (await openTab(adapter)).manager;
    await seed(a);
    await a.transaction((tx) => { tx.setSetting("defaultView", "tiles"); tx.setMeta("lastExportedAt", "2026-11-24T10:00:00.000Z"); tx.setBackup({ todos: {} }); tx.setSchemaVersion(1); }, { label: "bits" });
    await sleep(20);
    assert.equal(b.getSettings().defaultView, "tiles");
    assert.equal(b.getMeta().lastExportedAt, "2026-11-24T10:00:00.000Z");
    assert.deepEqual(b.getBackup(), { todos: {} });
    assert.equal(b.getSchemaVersion(), 1);
    assert.equal(b.getRevision(), 2);
    await assert.rejects(() => a.transaction((tx) => tx.setMeta("revision", 99)), TypeError);
    await assert.rejects(() => a.transaction((tx) => tx.setMeta("writerId", "x")), TypeError);
    await assert.rejects(() => a.transaction((tx) => tx.putTodo({ title: "no id" })), TypeError);
});

test("uiState: debounced, merged by view, no revision, not synced between tabs", async () => {
    const adapter = new MemoryStorageAdapter();
    const timers = [];
    const fakeTimers = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; } };
    const events = createEventBus();
    const tabA = new StorageManager(adapter, { events, timers: fakeTimers });
    const eventsB = createEventBus();
    const syncedB = [];
    eventsB.on(EVENTS.STORAGE_SYNCED, (d) => syncedB.push(d));
    const tabB = new StorageManager(adapter, { events: eventsB });
    await tabA.load();
    await tabB.load();
    await seed(tabA);
    await sleep(20);
    syncedB.length = 0;                                       // the seed reached tab B; only uiState events matter below
    const log = countWrites(adapter);

    tabA.setUiState({ tileSize: "large", views: { "group:1": { mode: "tiles" } } });
    tabA.setUiState({ views: { "group:2": { mode: "list" } } });
    assert.deepEqual(tabA.getUiState(), { tileSize: "large", views: { "group:1": { mode: "tiles" }, "group:2": { mode: "list" } } }, "the cache is current at once");
    assert.deepEqual(log, [], "nothing written before the pause");
    assert.equal(timers.filter((t) => t.fn).length, 1, "the debounce timer was restarted, not stacked");
    assert.equal(timers[0].ms, 1000);

    // another tab stores a different view meanwhile; flush merges instead of overwriting
    await adapter.set({ uiState: { views: { "group:9": { mode: "tiles" } }, sidebarCollapsed: true } });
    log.length = 0;
    timers.at(-1).fn();
    await tabA.flushUiState();
    assert.deepEqual(log, [["uiState"]], "one write with only the uiState key");
    assert.deepEqual(adapter.snapshot().uiState, {
        sidebarCollapsed: true, tileSize: "large",
        views: { "group:9": { mode: "tiles" }, "group:1": { mode: "tiles" }, "group:2": { mode: "list" } }
    });
    assert.equal(adapter.snapshot().meta.revision, 1, "uiState does not touch the revision");
    await sleep(20);
    assert.equal(syncedB.length, 0, "other tabs ignore uiState events");

    // removing a view, and a failed write stays pending
    tabA.setUiState({ views: { "group:1": null } });
    adapter.failNextWrites(1);
    const warn = console.warn; console.warn = () => {};
    await tabA.flushUiState();
    console.warn = warn;
    assert.ok(adapter.snapshot().uiState.views["group:1"], "the failed write changed nothing");
    await tabA.flushUiState();
    assert.equal(adapter.snapshot().uiState.views["group:1"], undefined, "retried and written");
    assert.deepEqual(mergeUiState({ views: { a: { x: 1 } } }, { views: { a: { y: 2 } } }), { views: { a: { y: 2 } } }, "a view is replaced as a whole");
    assert.deepEqual(mergeUiState({ views: { a: 1, b: 2 } }, { views: { a: null } }), { views: { b: 2 } });
    assert.deepEqual(mergeUiState({}, { views: { a: null } }, { keepRemovals: true }), { views: { a: null } }, "pending patches keep removals");
});

test("the lock fallback under meta.lock excludes a second owner, times out, and takes over an expired lease", async () => {
    const adapter = new MemoryStorageAdapter({ meta: { revision: 3 } });
    const storage = { get: (k) => adapter.get(k), set: (i) => adapter.set(i) };
    const options = { settleMs: 5, pollMs: 5, leaseMs: 60 };
    const order = [];
    const job = (owner, ms) => withStoredLock(storage, owner, async () => { order.push(`${owner}-start`); await sleep(ms); order.push(`${owner}-end`); }, { ...options, timeoutMs: 1000 });
    await Promise.all([job("tab-a", 40), job("tab-b", 10)]);
    assert.equal(order.length, 4);
    assert.equal(order[0].endsWith("-start") && order[1] === order[0].replace("start", "end"), true, "the jobs did not overlap");
    assert.equal(adapter.snapshot().meta.lock, undefined, "the lock was released");
    assert.equal(adapter.snapshot().meta.revision, 3, "other meta fields are kept");

    // timeout while another owner holds a valid lease
    await adapter.set({ meta: { revision: 3, lock: { owner: "other", expires: Date.now() + 10000 } } });
    await assert.rejects(() => withStoredLock(storage, "me", () => "never", { ...options, timeoutMs: 40 }), /not obtained/);
    // an expired lease is taken over
    await adapter.set({ meta: { revision: 3, lock: { owner: "other", expires: Date.now() - 1 } } });
    assert.equal(await withStoredLock(storage, "me", () => "got it", { ...options, timeoutMs: 200 }), "got it");
});

if (isBrowser) {
    test.skip("AC-72: no direct data writes in managers/ outside tx", "needs the file system; run node extension/tests/run-node.mjs");
} else {
    test("AC-72: no direct data writes in managers/ outside tx", async () => {
        const { readdirSync, readFileSync, statSync } = await import("node:fs");
        const { join } = await import("node:path");
        const { fileURLToPath } = await import("node:url");
        const appDir = fileURLToPath(new URL("../../app", import.meta.url));
        const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
        const direct = /chrome\.storage|storage\.local|adapter\.(set|remove)\b|localStorage|indexedDB/;
        // Source without comments (a comment may mention storage).
        const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

        const managers = walk(join(appDir, "managers")).filter((f) => f.endsWith(".js") && !f.endsWith("storage-manager.js"));
        for (const file of managers) {
            const src = code(file);
            assert.ok(!direct.test(src), `${file} writes to storage directly; use StorageManager.transaction`);
            assert.ok(!/chrome-adapter/.test(src), `${file} imports the chrome adapter`);
        }
        // Across the whole app, only the adapter and the lock fallback touch chrome.storage.
        const allowed = ["storage-manager.js", "chrome-adapter.js", "lock.js"];
        for (const file of walk(appDir).filter((f) => f.endsWith(".js") && !allowed.some((a) => f.endsWith(a)))) {
            assert.ok(!/chrome\.storage|storage\.local/.test(code(file)), `${file} uses chrome.storage`);
        }
        const own = code(join(appDir, "managers", "storage-manager.js"));
        assert.ok(!/chrome\.storage/.test(own), "StorageManager goes through the adapter");
    });
}

if (isBrowser) {
    test("navigator.locks lock: exclusive, first come first served, times out, releases after an error", async () => {
        assert.equal(hasWebLocks(), true);
        const name = `test-lock-${Math.random()}`;
        const order = [];
        const job = (label, ms) => withWebLock(name, async () => { order.push(`${label}-start`); await sleep(ms); order.push(`${label}-end`); }, { timeoutMs: 1000 });
        await Promise.all([job("a", 40), job("b", 5)]);
        assert.deepEqual(order, ["a-start", "a-end", "b-start", "b-end"]);
        const holder = withWebLock(name, () => sleep(80));
        const error = await assert.rejects(() => withWebLock(name, () => "never", { timeoutMs: 20 }), LockTimeoutError);
        assert.match(error.message, /within 20 ms/);
        await holder;
        await assert.rejects(() => withWebLock(name, () => { throw new Error("boom"); }), /boom/);
        assert.equal(await withWebLock(name, () => "free", { timeoutMs: 50 }), "free");
        // a long job is not cut off by its own timeout once it has the lock
        assert.equal(await withWebLock(name, async () => { await sleep(60); return "long"; }, { timeoutMs: 20 }), "long");
    });
} else {
    test.skip("navigator.locks lock: exclusive, first come first served, times out", "needs navigator.locks in an extension page; runs on the test pages in Edge");
}
