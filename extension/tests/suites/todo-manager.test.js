// TodoManager: AC-01 (create), AC-02 (edit and reload), AC-05 (state and doneAt), AC-06 (priority).
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS, STATES } from "../../app/core/constants.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("TodoManager");

const START = Date.parse("2026-11-25T10:00:00.000Z");

// A tab on a shared adapter with a fresh clock; the group exists and is the default group.
async function openTab(adapter, { seed = false } = {}) {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(adapter, { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let group = Object.values(storage.getGroups())[0] ?? null;
    if (seed) {
        group = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: "2026-11-25T09:00:00.000Z" });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    }
    const todos = new TodoManager(storage, settings, { events, now });
    return { storage, settings, todos, events, group, undo: new UndoManager(storage, { events }) };
}

test("AC-01: a new item has the default title, state Opened, color null, equal timestamps, and survives a reload", async () => {
    const adapter = new MemoryStorageAdapter();
    const { todos, group } = await openTab(adapter, { seed: true });
    const { ok, todo } = await todos.create();
    assert.equal(ok, true);
    assert.equal(todo.title, "New TODO");
    assert.equal(todo.state, STATES.OPENED);
    assert.equal(todo.color, null);
    assert.equal(todo.groupId, group.id);
    assert.equal(todo.createdAt, todo.modifiedAt);
    assert.equal(todo.doneAt, null);

    const reloaded = await openTab(adapter);
    assert.deepEqual(reloaded.storage.getTodo(todo.id), todo);
});

test("AC-01: the state of new items follows the setting and the item goes to the given or the default group", async () => {
    const adapter = new MemoryStorageAdapter();
    const { todos, settings, storage, group } = await openTab(adapter, { seed: true });
    const other = createGroup({ name: "Work", sortOrder: 2048 });
    await storage.transaction((tx) => tx.putGroup(other), { label: "group" });
    await settings.set("newTodoState", "new");
    const inDefault = (await todos.create()).todo;
    const inOther = (await todos.create({ groupId: other.id })).todo;
    const unknown = (await todos.create({ groupId: "00000000-0000-4000-8000-000000000000" })).todo;
    assert.equal(inDefault.state, STATES.NEW);
    assert.equal(inDefault.groupId, group.id);
    assert.equal(inOther.groupId, other.id);
    assert.equal(unknown.groupId, group.id, "an unknown group falls back to the default group");
    assert.ok(inOther.sortOrder > 0 && unknown.sortOrder > inDefault.sortOrder, "new items go to the end of their group");
});

test("AC-01: creating is one undo step, announces todo:created and refuses a bad title", async () => {
    const { todos, events, undo, storage } = await openTab(new MemoryStorageAdapter(), { seed: true });
    const created = [];
    events.on(EVENTS.TODO_CREATED, (detail) => created.push(detail.id));
    const { todo } = await todos.create({ title: "Pay rent" });
    assert.deepEqual(created, [todo.id]);
    assert.equal(undo.size(), 1);
    assert.equal(undo.peek().label, "Create “Pay rent”");
    await undo.undo();
    assert.equal(storage.getTodo(todo.id), null);

    const refused = await todos.create({ title: "   " });
    assert.deepEqual([refused.ok, refused.errorKey], [false, "titleEmpty"]);
    assert.equal(Object.keys(storage.getAllTodos()).length, 0);
});

test("AC-02: every editable field is saved, updates modifiedAt and survives a reload", async () => {
    const adapter = new MemoryStorageAdapter();
    const { todos } = await openTab(adapter, { seed: true });
    const { todo } = await todos.create({ title: "First" });
    const url = { id: "11111111-1111-4111-8111-111111111111", label: "Docs", url: "https://example.com/" };
    const outcome = await todos.update(todo.id, { title: "Second", comments: "some text", priority: 3, color: "#aa00bb", urls: [url], state: STATES.NEW });
    assert.equal(outcome.ok, true);
    assert.equal(outcome.changed, true);
    assert.ok(outcome.todo.modifiedAt > todo.modifiedAt, "modifiedAt moved forward");
    assert.equal(outcome.todo.createdAt, todo.createdAt);

    const reloaded = await openTab(adapter);
    const stored = reloaded.storage.getTodo(todo.id);
    assert.deepEqual([stored.title, stored.comments, stored.priority, stored.color, stored.state], ["Second", "some text", 3, "#aa00bb", STATES.NEW]);
    assert.deepEqual(stored.urls, [url]);
});

test("AC-02: an update that changes nothing writes nothing and keeps modifiedAt", async () => {
    const { todos, storage } = await openTab(new MemoryStorageAdapter(), { seed: true });
    const { todo } = await todos.create({ title: "Same" });
    const writes = storage.stats.writes;
    const outcome = await todos.update(todo.id, { title: "Same", priority: todo.priority });
    assert.equal(outcome.changed, false);
    assert.equal(storage.stats.writes, writes);
    assert.equal(storage.getTodo(todo.id).modifiedAt, todo.modifiedAt);
});

test("AC-02: invalid values are refused and nothing is written; an unknown id is reported", async () => {
    const { todos, storage } = await openTab(new MemoryStorageAdapter(), { seed: true });
    const { todo } = await todos.create({ title: "Keep" });
    const writes = storage.stats.writes;
    for (const patch of [{ title: "" }, { title: "x".repeat(1025) }, { priority: 9 }, { color: "red" }, { state: "waiting" }, { comments: 5 }]) {
        const outcome = await todos.update(todo.id, patch);
        assert.equal(outcome.ok, false, JSON.stringify(patch));
    }
    assert.equal(storage.stats.writes, writes);
    assert.deepEqual(await todos.update("00000000-0000-4000-8000-000000000000", { title: "x" }), { ok: false, reason: "notFound" });
});

test("AC-05: state moves in any direction; doneAt is set on entering Done and cleared on leaving", async () => {
    const { todos } = await openTab(new MemoryStorageAdapter(), { seed: true });
    const { todo } = await todos.create({ state: STATES.NEW });
    const path = [STATES.OPENED, STATES.DONE, STATES.NEW, STATES.DONE, STATES.OPENED, STATES.DONE];
    let previous = todo;
    for (const state of path) {
        const { todo: next } = await todos.setState(todo.id, state);
        assert.equal(next.state, state);
        if (state === STATES.DONE) assert.ok(next.doneAt !== null && next.doneAt >= previous.modifiedAt, `doneAt set when entering Done from ${previous.state}`);
        else assert.equal(next.doneAt, null, `doneAt cleared when ${state}`);
        previous = next;
    }
});

test("AC-06: priority 0 to 4 can be set and survives a reload; other values are refused", async () => {
    const adapter = new MemoryStorageAdapter();
    const { todos } = await openTab(adapter, { seed: true });
    const { todo } = await todos.create({ title: "Prio" });
    for (const priority of [0, 1, 2, 3, 4]) {
        const outcome = await todos.setPriority(todo.id, priority);
        assert.equal(outcome.todo.priority, priority);
    }
    assert.equal((await todos.setPriority(todo.id, 5)).ok, false);
    assert.equal((await todos.setPriority(todo.id, -1)).ok, false);
    const reloaded = await openTab(adapter);
    assert.equal(reloaded.storage.getTodo(todo.id).priority, 4);
});

test("list: items come in group order, then manual order", async () => {
    const { todos } = await openTab(new MemoryStorageAdapter(), { seed: true });
    const a = (await todos.create({ title: "A" })).todo;
    const b = (await todos.create({ title: "B" })).todo;
    assert.deepEqual(todos.list().map((item) => item.id), [a.id, b.id]);
});
