// GroupManager (feature 3.1): AC-13, AC-14 (rule part), AC-32, AC-44, AC-76.
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { setParent } from "../../app/core/relationship-rules.js";

suite("GroupManager");

const START = Date.parse("2026-11-26T09:00:00.000Z");

async function openTab(adapter = new MemoryStorageAdapter()) {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(adapter, { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let inbox = Object.values(storage.getGroups())[0] ?? null;
    if (!inbox) {
        inbox = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: "2026-11-26T08:00:00.000Z" });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); }, { label: "seed", undo: false });
    }
    const groups = new GroupManager(storage, { events, now });
    const todos = new TodoManager(storage, settings, { events, now });
    return { storage, settings, groups, todos, events, inbox, undo: new UndoManager(storage, { events }), adapter };
}

test("AC-13 / AC-44: a new group gets the lowest unused 'New group n' and goes to the end of the list", async () => {
    const { groups, inbox } = await openTab();
    const first = (await groups.create()).group;
    const second = (await groups.create()).group;
    assert.deepEqual([first.name, second.name], ["New group 1", "New group 2"]);
    assert.deepEqual(groups.list().map((g) => g.name), ["Inbox", "New group 1", "New group 2"]);
    assert.ok(second.sortOrder > first.sortOrder && first.sortOrder > inbox.sortOrder);
    assert.equal(first.color, null);
    assert.equal(first.createdAt, first.modifiedAt);
    await groups.rename(first.id, "Work");
    assert.equal((await groups.create()).group.name, "New group 1", "the lowest number that is free again");
});

test("AC-44 / AC-76: an empty, over-long or duplicate name is refused; duplicates ignore case and accents; names are trimmed and collapsed", async () => {
    const { groups, storage } = await openTab();
    const { group } = await groups.create({ name: "  Café   Work " });
    assert.equal(group.name, "Café Work", "trimmed, repeated spaces collapsed");
    const writes = storage.stats.writes;
    for (const [name, errorKey] of [["", "groupNameEmpty"], ["   ", "groupNameEmpty"], ["x".repeat(65), "groupNameTooLong"], ["CAFE WORK", "groupNameTaken"], ["inbox", "groupNameTaken"], ["cafe  work", "groupNameTaken"]]) {
        assert.deepEqual(await groups.create({ name }), { ok: false, errorKey }, JSON.stringify(name));
    }
    assert.equal((await groups.create({ name: "x".repeat(64) })).ok, true, "exactly 64 characters are fine");
    assert.equal(storage.stats.writes, writes + 1, "refused names write nothing");
});

test("AC-14: rename shows the new name; a duplicate or empty name is refused; renaming to the own name with other case is allowed", async () => {
    const { groups, events, inbox } = await openTab();
    const other = (await groups.create({ name: "Other" })).group;
    const updated = [];
    events.on(EVENTS.GROUP_UPDATED, (detail) => updated.push(detail.id));
    assert.equal((await groups.rename(other.id, "Renamed")).group.name, "Renamed");
    assert.deepEqual(updated, [other.id]);
    assert.deepEqual(await groups.rename(other.id, "INBOX"), { ok: false, errorKey: "groupNameTaken" });
    assert.deepEqual(await groups.rename(other.id, " "), { ok: false, errorKey: "groupNameEmpty" });
    assert.equal((await groups.rename(other.id, "RENAMED")).ok, true, "same group, other case");
    assert.equal((await groups.rename(inbox.id, "Inbox 2")).ok, true, "no group is protected");
    assert.deepEqual(await groups.rename("00000000-0000-4000-8000-000000000000", "X"), { ok: false, reason: "notFound" });
});

test("recolor: a hex color or null; anything else is refused; modifiedAt moves", async () => {
    const { groups, inbox } = await openTab();
    const before = groups.get(inbox.id).modifiedAt;
    assert.equal((await groups.recolor(inbox.id, "#aabbcc")).group.color, "#aabbcc");
    assert.ok(groups.get(inbox.id).modifiedAt > before);
    assert.equal((await groups.recolor(inbox.id, null)).group.color, null);
    for (const bad of ["red", "#abc", 5, "url(x)"]) assert.equal((await groups.recolor(inbox.id, bad)).ok, false, String(bad));
});

test("move up and down swap neighbours; the ends are reported; each move is one undo step", async () => {
    const { groups, undo } = await openTab();
    const a = groups.list()[0];
    const b = (await groups.create({ name: "B" })).group;
    const c = (await groups.create({ name: "C" })).group;
    assert.deepEqual(await groups.move(a.id, "up"), { ok: false, reason: "atStart" });
    assert.deepEqual(await groups.move(c.id, "down"), { ok: false, reason: "atEnd" });
    await groups.move(c.id, "up");
    assert.deepEqual(groups.list().map((g) => g.name), ["Inbox", "C", "B"]);
    await groups.move(a.id, "down");
    assert.deepEqual(groups.list().map((g) => g.name), ["C", "Inbox", "B"]);
    await undo.undo();
    assert.deepEqual(groups.list().map((g) => g.name), ["Inbox", "C", "B"]);
    await undo.undo();
    assert.deepEqual(groups.list().map((g) => g.name), ["Inbox", "B", "C"]);
    assert.ok(b);
});

test("AC-32: the last group cannot be deleted; a target is required; cancelling (not calling) changes nothing", async () => {
    const { groups, storage, inbox } = await openTab();
    assert.equal(groups.canDelete(), false);
    assert.deepEqual(await groups.remove(inbox.id, inbox.id), { ok: false, reason: "lastGroup" });
    const other = (await groups.create({ name: "Other" })).group;
    assert.equal(groups.canDelete(), true);
    const writes = storage.stats.writes;
    assert.deepEqual(await groups.remove(other.id, other.id), { ok: false, reason: "badTarget" }, "not itself");
    assert.deepEqual(await groups.remove(other.id, "00000000-0000-4000-8000-000000000000"), { ok: false, reason: "badTarget" });
    assert.deepEqual(await groups.remove("00000000-0000-4000-8000-000000000000", inbox.id), { ok: false, reason: "notFound" });
    assert.equal(storage.stats.writes, writes);
});

test("AC-32: deleting moves the items (and subitems) to the target at the end in their previous order; one undo step brings everything back", async () => {
    const { groups, todos, storage, undo, inbox, settings } = await openTab();
    const work = (await groups.create({ name: "Work" })).group;
    const keepA = (await todos.create({ title: "Inbox A", groupId: inbox.id })).todo;
    const w1 = (await todos.create({ title: "Work 1", groupId: work.id })).todo;
    const w2 = (await todos.create({ title: "Work 2", groupId: work.id })).todo;
    const sub = (await todos.create({ title: "Work 1 sub", groupId: work.id })).todo;
    await storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, sub.id, w1.id); tx.putTodo(w[sub.id]); }, { label: "parent" });
    await settings.set("defaultGroupId", work.id);
    const before = structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() });
    const steps = undo.size();

    const outcome = await groups.remove(work.id, inbox.id);
    assert.deepEqual([outcome.ok, outcome.moved, outcome.targetGroupId], [true, 3, inbox.id]);
    assert.equal(storage.getGroup(work.id), null);
    const roots = Object.values(storage.getAllTodos()).filter((t) => t.groupId === inbox.id && t.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder).map((t) => t.title);
    assert.deepEqual(roots, ["Inbox A", "Work 1", "Work 2"], "appended after the target's own items, previous order kept");
    assert.equal(storage.getTodo(sub.id).groupId, inbox.id, "a subitem stays with its parent");
    assert.equal(storage.getTodo(sub.id).parentId, w1.id);
    assert.equal(settings.get("defaultGroupId"), inbox.id, "the first remaining group becomes the default");
    assert.equal(undo.size(), steps + 1, "one step");

    await undo.undo();
    assert.deepEqual(structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() }), before, "the group and every item are back exactly");
    assert.ok(keepA && w2);
});

test("delete: an empty group is deleted without moving anything; counts report items and subitems", async () => {
    const { groups, todos, inbox, storage } = await openTab();
    const empty = (await groups.create({ name: "Empty" })).group;
    assert.deepEqual(groups.counts(empty.id), { items: 0, subitems: 0 });
    const parent = (await todos.create({ title: "P", groupId: inbox.id })).todo;
    const kid = (await todos.create({ title: "K", groupId: inbox.id })).todo;
    await storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "parent" });
    assert.deepEqual(groups.counts(inbox.id), { items: 2, subitems: 1 });
    const outcome = await groups.remove(empty.id, inbox.id);
    assert.deepEqual([outcome.ok, outcome.moved], [true, 0]);
    assert.equal(storage.getGroup(empty.id), null);
});

test("a name taken by another tab at the same moment is refused inside the lock", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = await openTab(adapter);
    const b = await openTab(adapter);
    await b.groups.create({ name: "Race" });
    // Tab A still has its old cache when asked; the transaction brings it up to date and refuses the duplicate.
    assert.deepEqual(await a.groups.create({ name: "race" }), { ok: false, errorKey: "groupNameTaken" });
    assert.equal(Object.values(a.storage.getGroups()).filter((g) => g.name.toLowerCase() === "race").length, 1);
});
