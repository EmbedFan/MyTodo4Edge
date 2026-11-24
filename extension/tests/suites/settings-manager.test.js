// SettingsManager: defaults, validation and ranges, reset, live sync, virtual views, uiState (AC-52 manager part, AC-78).
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager, SETTING_RANGES, defaultSettings, defaultUiState, validateSetting } from "../../app/managers/settings-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("SettingsManager");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const NOW = "2026-11-24T09:00:00.000Z";

async function openTab(adapter, { timers } = {}) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events, ...(timers ? { timers } : {}) });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const seen = [];
    events.on(EVENTS.SETTINGS_CHANGED, (detail) => seen.push(detail));
    return { storage, settings, events, seen };
}

async function seedData(storage) {
    const first = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: NOW });
    const second = createGroup({ name: "Work", sortOrder: 2048 }, { now: NOW });
    const todo = createTodo({ groupId: first.id, title: "One", sortOrder: 1024 }, { now: NOW });
    await storage.transaction((tx) => { tx.putGroup(first); tx.putGroup(second); tx.putTodo(todo); }, { label: "seed" });
    return { first, second, todo };
}

test("defaults apply when nothing is stored, stored values win, virtual views merge per view", async () => {
    const { settings } = await openTab(new MemoryStorageAdapter());
    const all = settings.getAll();
    assert.deepEqual({ ...all, virtualViews: undefined, defaultGroupId: undefined }, { ...defaultSettings(), virtualViews: undefined, defaultGroupId: undefined });
    assert.equal(all.autosaveDebounceMs, 300000);
    assert.equal(all.undoLevels, 50);
    assert.equal(all.newTodoState, "opened");
    assert.equal(all.theme, "system");
    assert.deepEqual(all.virtualViews.all, { name: "All Items", color: null });
    assert.deepEqual(Object.keys(all.virtualViews), ["all", "opened", "new", "done"]);

    const adapter = new MemoryStorageAdapter({ settings: { undoLevels: 10, virtualViews: { done: { name: "Finished" } } } });
    const stored = (await openTab(adapter)).settings;
    assert.equal(stored.get("undoLevels"), 10);
    assert.equal(stored.get("autosaveDebounceMs"), 300000);
    assert.deepEqual(stored.getVirtualView("done"), { name: "Finished", color: null });
    assert.deepEqual(stored.getVirtualView("new"), { name: "New", color: null });
});

test("AC-52: ranges are enforced and refused values write nothing", async () => {
    const adapter = new MemoryStorageAdapter();
    const { settings, storage, seen } = await openTab(adapter);
    await seedData(storage);
    const revision = storage.getRevision();

    const refuse = async (key, value, errorKey) => {
        const result = await settings.set(key, value);
        assert.deepEqual({ ok: result.ok, errorKey: result.errorKey, key: result.key }, { ok: false, errorKey, key }, `${key} = ${String(value)}`);
        assert.equal(storage.getRevision(), revision, `${key} = ${String(value)}: nothing written`);
    };
    for (const value of [4999, 3600001, 0, -1, 1.5, "abc", "", null, NaN, true]) await refuse("autosaveDebounceMs", value, "settingsAutosaveRange");
    for (const value of [0, 201, 1.5, "x", null, -5]) await refuse("undoLevels", value, "settingsUndoRange");
    await refuse("defaultView", "grid", "settingsInvalidValue");
    await refuse("defaultPriority", 5, "settingsInvalidValue");
    await refuse("defaultPriority", "high", "settingsInvalidValue");
    await refuse("newTodoState", "done", "settingsInvalidValue");
    await refuse("theme", "blue", "settingsInvalidValue");
    await refuse("defaultColor", "red", "settingsInvalidValue");
    await refuse("hintsDismissed", "yes", "settingsInvalidValue");
    await refuse("exportReminder", 1, "settingsInvalidValue");
    await refuse("defaultGroupId", 7, "settingsInvalidValue");
    await refuse("defaultGroupId", "no-such-group", "settingsGroupUnknown");
    await assert.rejects(() => settings.set("nonsense", 1), TypeError);
    assert.equal(seen.length, 0, "no change event for refused values");

    // the boundaries are valid
    for (const [key, value] of [["autosaveDebounceMs", SETTING_RANGES.autosaveDebounceMs.min], ["autosaveDebounceMs", 3600000], ["undoLevels", 1], ["undoLevels", 200]]) {
        assert.deepEqual(await settings.set(key, value), { ok: true }, `${key} = ${value}`);
        assert.equal(settings.get(key), value);
    }
    assert.equal((await settings.set("autosaveDebounceMs", "60000")).ok, true, "a numeric string from a form field is accepted");
    assert.equal(settings.get("autosaveDebounceMs"), 60000);
    assert.equal(validateSetting("defaultColor", "#12ab9F").ok, true);
    assert.equal(validateSetting("defaultColor", null).ok, true);
});

test("a change is one write, has no undo entry, and a bad value in a batch refuses the whole batch", async () => {
    const adapter = new MemoryStorageAdapter();
    const { settings, storage } = await openTab(adapter);
    await seedData(storage);
    const history = storage.getUndoHistory().length;
    const revision = storage.getRevision();
    assert.equal((await settings.setMany({ defaultView: "tiles", theme: "dark", undoLevels: 20 })).ok, true);
    assert.equal(storage.getRevision(), revision + 1, "three settings, one write");
    assert.equal(storage.getUndoHistory().length, history, "settings are not undoable");
    assert.deepEqual(adapter.snapshot().settings, { defaultView: "tiles", theme: "dark", undoLevels: 20 });

    const refused = await settings.setMany({ exportReminder: false, autosaveDebounceMs: 1 });
    assert.equal(refused.ok, false);
    assert.equal(settings.get("exportReminder"), true, "the valid half of a refused batch is not applied");
    assert.equal(storage.getRevision(), revision + 1);
    assert.equal((await settings.set("theme", "dark")).ok, true, "setting the same value is fine");
    assert.equal(storage.getRevision(), revision + 1, "and writes nothing");
});

test("reset one setting, reset all (data and default group untouched)", async () => {
    const adapter = new MemoryStorageAdapter();
    const { settings, storage } = await openTab(adapter);
    const { first, second, todo } = await seedData(storage);
    await settings.setMany({ defaultGroupId: second.id, defaultPriority: 3, autosaveDebounceMs: 10000, theme: "light", defaultColor: "#aabbcc", hintsDismissed: true });
    await settings.setVirtualView("done", { name: "Finished", color: "#112233" });

    await settings.reset("autosaveDebounceMs");
    assert.equal(settings.get("autosaveDebounceMs"), 300000);
    assert.equal(settings.get("defaultPriority"), 3, "other settings untouched");

    await settings.reset("defaultGroupId");
    assert.equal(settings.get("defaultGroupId"), first.id, "the first group by sortOrder");

    const todosBefore = storage.getAllTodos();
    await settings.setMany({ defaultGroupId: second.id });
    const result = await settings.resetAll();
    assert.equal(result.ok, true);
    const all = settings.getAll();
    assert.deepEqual({ ...all, virtualViews: undefined, defaultGroupId: undefined }, { ...defaultSettings(), virtualViews: undefined, defaultGroupId: undefined });
    assert.deepEqual(all.virtualViews.done, { name: "Done", color: null });
    assert.equal(all.defaultGroupId, second.id, "reset all does not change the default group");
    assert.equal(storage.getAllTodos(), todosBefore, "data is not touched");
    assert.equal(storage.getTodo(todo.id).title, "One");
    assert.equal(Object.keys(storage.getGroups()).length, 2);
});

test("virtual views: name and color, empty name restores the default, limits, reset", async () => {
    const { settings } = await openTab(new MemoryStorageAdapter());
    assert.equal((await settings.setVirtualView("opened", { name: "  In   progress ", color: "#aabbcc" })).ok, true);
    assert.deepEqual(settings.getVirtualView("opened"), { name: "In progress", color: "#aabbcc" });
    assert.deepEqual(settings.getVirtualView("all"), { name: "All Items", color: null });
    assert.equal((await settings.setVirtualView("opened", { name: "   " })).ok, true);
    assert.deepEqual(settings.getVirtualView("opened"), { name: "Opened", color: "#aabbcc" }, "an empty name restores the default; the color stays");
    assert.equal((await settings.setVirtualView("new", { name: "x".repeat(65) })).errorKey, "settingsViewNameTooLong");
    assert.equal((await settings.setVirtualView("new", { name: "x".repeat(64) })).ok, true);
    assert.equal((await settings.setVirtualView("new", { color: "red" })).errorKey, "settingsInvalidValue");
    assert.equal(settings.getVirtualView("new").color, null);
    assert.equal((await settings.resetVirtualView("new")).ok, true);
    assert.deepEqual(settings.getVirtualView("new"), { name: "New", color: null });
    await assert.rejects(() => settings.setVirtualView("nope", { name: "x" }), TypeError);
    // the filters are not customizable: only name and color exist
    assert.deepEqual(Object.keys(settings.getVirtualView("done")).sort(), ["color", "name"]);
});

test("lowering the undo levels drops the oldest steps in the same write", async () => {
    const { settings, storage } = await openTab(new MemoryStorageAdapter());
    const { todo } = await seedData(storage);
    for (const title of ["a", "b", "c", "d"]) {
        await storage.transaction((tx) => { const t = tx.getTodo(todo.id); t.title = title; tx.putTodo(t); }, { label: title });
    }
    assert.equal(storage.getUndoHistory().length, 5);
    assert.equal(settings.undoStepsToDrop(2), 3);
    assert.equal(settings.undoStepsToDrop(10), 0);
    await settings.set("undoLevels", 2);
    assert.deepEqual(storage.getUndoHistory().map((e) => e.label), ["c", "d"]);
});

test("settings changes reach the other tab live; the writer gets a local event, the other a remote one", async () => {
    const adapter = new MemoryStorageAdapter();
    const tabA = await openTab(adapter);
    const tabB = await openTab(adapter);
    await seedData(tabA.storage);
    await sleep(20);
    tabA.seen.length = 0; tabB.seen.length = 0;
    await tabA.settings.set("theme", "dark");
    await sleep(20);
    assert.equal(tabB.settings.get("theme"), "dark");
    assert.deepEqual(tabA.seen, [{ keys: ["theme"], source: "local" }]);
    assert.deepEqual(tabB.seen, [{ keys: null, source: "remote" }]);
});

test("uiState: defaults, per-view layout defaults, and no live sync between tabs (AC-78)", async () => {
    const adapter = new MemoryStorageAdapter();
    const tabA = await openTab(adapter);
    const tabB = await openTab(adapter);
    assert.deepEqual(tabA.settings.getUiState(), defaultUiState());
    assert.deepEqual(tabA.settings.getViewLayout("group:abc"), { mode: "list", sort: "manual", expanded: [], columns: {} });
    assert.deepEqual(tabA.settings.getViewLayout("view:all"), { mode: "list", sort: { column: "modified", direction: "desc" }, expanded: [], columns: {} });
    await tabA.settings.set("defaultView", "tiles");
    assert.equal(tabA.settings.getViewLayout("group:abc").mode, "tiles", "the default visualization applies to views without an entry");

    tabA.settings.setUiState({ tileSize: "large", views: { "group:abc": { mode: "list", sort: "manual", expanded: ["x"], columns: { title: { width: 300 } } } } });
    assert.equal(tabA.settings.getUiState().tileSize, "large");
    assert.deepEqual(tabA.settings.getViewLayout("group:abc").columns, { title: { width: 300 } });
    await tabA.storage.flushUiState();
    await sleep(30);
    assert.equal(tabB.settings.getUiState().tileSize, "medium", "another tab is not changed");
    assert.deepEqual(tabB.settings.getViewLayout("group:abc").expanded, []);
});

test("AC-78: layout entries of deleted groups and items are dropped on load and after a sync", async () => {
    const adapter = new MemoryStorageAdapter();
    const setup = await openTab(adapter);
    const { first, second, todo } = await seedData(setup.storage);
    const other = createTodo({ groupId: first.id, title: "Two", sortOrder: 2048 }, { now: NOW });
    await setup.storage.transaction((tx) => tx.putTodo(other), { label: "second item" });
    const ghostGroup = "00000000-0000-4000-8000-000000000001";
    const ghostItem = "00000000-0000-4000-8000-000000000002";
    await adapter.set({ uiState: {
        sidebarCollapsed: true,
        last: { view: `group:${ghostGroup}`, itemId: ghostItem },
        views: {
            [`group:${first.id}`]: { mode: "tiles", expanded: [todo.id, ghostItem, other.id] },
            [`group:${second.id}`]: { mode: "list", expanded: [] },
            [`group:${ghostGroup}`]: { mode: "tiles", expanded: [] },
            "view:all": { mode: "tiles", expanded: [ghostItem] },
            "view:bogus": { mode: "list" }
        }
    } });

    // load: a new tab prunes the unknown ids
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    assert.equal(settings.pruneUiState(), true);
    const ui = settings.getUiState();
    assert.deepEqual(Object.keys(ui.views).sort(), [`group:${first.id}`, `group:${second.id}`, "view:all"].sort());
    assert.deepEqual(ui.views[`group:${first.id}`].expanded, [todo.id, other.id]);
    assert.deepEqual(ui.views["view:all"].expanded, []);
    assert.deepEqual(ui.last, { view: null, itemId: null });
    assert.equal(ui.sidebarCollapsed, true, "other layout state is kept");
    assert.equal(settings.pruneUiState(), false, "nothing left to drop");

    // saved with the next debounced write
    assert.deepEqual(Object.keys(adapter.snapshot().uiState.views).length, 5, "storage still has the old entries until the write");
    await storage.flushUiState();
    assert.deepEqual(Object.keys(adapter.snapshot().uiState.views).sort(), [`group:${first.id}`, `group:${second.id}`, "view:all"].sort());
    assert.deepEqual(adapter.snapshot().uiState.views[`group:${first.id}`].expanded, [todo.id, other.id]);

    // after a sync: another tab deletes a group and an item
    settings.setUiState({ last: { view: `group:${second.id}`, itemId: other.id }, views: { [`group:${first.id}`]: { mode: "tiles", expanded: [todo.id, other.id] } } });
    const tabB = await openTab(adapter);
    await tabB.storage.transaction((tx) => { tx.deleteGroup(second.id); tx.deleteTodo(other.id); }, { label: "delete in B" });
    await sleep(30);
    const after = settings.getUiState();
    assert.equal(after.views[`group:${second.id}`], undefined, "the deleted group's layout is gone");
    assert.deepEqual(after.views[`group:${first.id}`].expanded, [todo.id], "the deleted item is no longer expanded");
    assert.deepEqual(after.last, { view: null, itemId: null });
});
