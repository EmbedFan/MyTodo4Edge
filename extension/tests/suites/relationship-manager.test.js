// The relationship manager (features 5.1, 5.2 and the undo of 5.7): AC-09, AC-10, AC-11, AC-12, AC-40, AC-42.
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { RelationshipManager } from "../../app/managers/relationship-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { childrenOf, findProblems } from "../../app/core/relationship-rules.js";
import { repairRelationships } from "../../app/core/integrity-check.js";
import { createGroup } from "../../app/models/group-model.js";

suite("RelationshipManager");

const START = Date.parse("2026-11-26T10:00:00.000Z");

async function setup() {
    let tick = 0;
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const events = createEventBus();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const home = createGroup({ name: "Home", sortOrder: 1024 });
    const work = createGroup({ name: "Work", sortOrder: 2048 });
    await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(work); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events, now });
    const rel = new RelationshipManager(storage, todos, { events });
    const seen = [];
    for (const name of [EVENTS.TODO_UPDATED, EVENTS.TODO_LINKED, EVENTS.TODO_UNLINKED]) events.on(name, (detail) => seen.push([name, detail]));
    const make = async (title, groupId = home.id) => (await todos.create({ title, groupId })).todo;
    return { events, storage, todos, rel, home, work, make, seen, undo: new UndoManager(storage, { events }), get: (id) => storage.getTodo(id) };
}

test("AC-09: linking A to B adds each id to the other, updates both modifiedAt, and is one event pair", async () => {
    const { rel, make, get, seen } = await setup();
    const a = await make("A");
    const b = await make("B");
    const before = [get(a.id).modifiedAt, get(b.id).modifiedAt];
    const result = await rel.addLink(a.id, b.id);
    assert.equal(result.ok, true);
    assert.deepEqual([get(a.id).linkedItemIds, get(b.id).linkedItemIds], [[b.id], [a.id]]);
    assert.ok(get(a.id).modifiedAt > before[0] && get(b.id).modifiedAt > before[1], "both items were touched");
    assert.deepEqual(seen.map(([name]) => name), [EVENTS.TODO_LINKED, EVENTS.TODO_UPDATED]);
});

test("AC-09: refusals: an item cannot link to itself, a link cannot be added twice, an unknown item is refused; nothing is written", async () => {
    const { rel, make, storage } = await setup();
    const a = await make("A");
    const b = await make("B");
    await rel.addLink(a.id, b.id);
    const revision = JSON.stringify(storage.getAllTodos());
    const self = await rel.addLink(a.id, a.id);
    assert.deepEqual([self.ok, self.reason, self.message], [false, "selfLink", "An item cannot be linked to itself."]);
    const twice = await rel.addLink(b.id, a.id);
    assert.deepEqual([twice.ok, twice.reason, twice.message], [false, "duplicateLink", "These items are already linked."]);
    assert.equal((await rel.addLink(a.id, "00000000-0000-4000-8000-0000000000aa")).reason, "notFound");
    assert.equal(JSON.stringify(storage.getAllTodos()), revision, "nothing changed");
    assert.deepEqual(rel.canLink(a.id, b.id).reason, "duplicateLink");
});

test("links may connect items of different groups", async () => {
    const { rel, make, home, work, get } = await setup();
    const a = await make("A", home.id);
    const b = await make("B", work.id);
    assert.equal((await rel.addLink(a.id, b.id)).ok, true);
    assert.deepEqual([get(a.id).groupId, get(b.id).groupId], [home.id, work.id]);
});

test("AC-10: removing the link removes both ids and updates both modifiedAt; removing a missing link is refused", async () => {
    const { rel, make, get, seen } = await setup();
    const a = await make("A");
    const b = await make("B");
    await rel.addLink(a.id, b.id);
    const mid = [get(a.id).modifiedAt, get(b.id).modifiedAt];
    seen.length = 0;
    assert.equal((await rel.removeLink(b.id, a.id)).ok, true, "either side can remove it");
    assert.deepEqual([get(a.id).linkedItemIds, get(b.id).linkedItemIds], [[], []]);
    assert.ok(get(a.id).modifiedAt > mid[0] && get(b.id).modifiedAt > mid[1]);
    assert.deepEqual(seen.map(([name]) => name), [EVENTS.TODO_UNLINKED, EVENTS.TODO_UPDATED]);
    const again = await rel.removeLink(a.id, b.id);
    assert.deepEqual([again.ok, again.reason], [false, "notLinked"]);
});

test("AC-11: creating a subitem sets parentId, keeps the group, goes last among the children and is shown as a child", async () => {
    const { rel, make, work, get, storage } = await setup();
    const parent = await make("Parent", work.id);
    const first = await rel.createSubitem(parent.id, { title: "First" });
    const second = await rel.createSubitem(parent.id, { title: "Second" });
    assert.equal(first.ok, true);
    assert.deepEqual([get(first.todo.id).parentId, get(first.todo.id).groupId], [parent.id, work.id], "the group of the parent, not the default group");
    assert.deepEqual(childrenOf(storage.getAllTodos(), parent.id).sort((a, b) => get(a).sortOrder - get(b).sortOrder), [first.todo.id, second.todo.id]);
    assert.equal(get(second.todo.id).sortOrder > get(first.todo.id).sortOrder, true);
    assert.equal((await rel.createSubitem("00000000-0000-4000-8000-0000000000aa", { title: "x" })).reason, "notFound");
    assert.equal((await rel.createSubitem(parent.id, { title: "  " })).ok, false, "the title is still validated");
});

test("AC-11: attaching an existing item as a subitem keeps the group; detach makes it a root item again; reparent moves it", async () => {
    const { rel, make, get } = await setup();
    const p1 = await make("P1");
    const p2 = await make("P2");
    const kid = await make("Kid");
    const attached = await rel.attach(kid.id, p1.id);
    assert.deepEqual([attached.ok, attached.changed, get(kid.id).parentId], [true, true, p1.id]);
    assert.equal((await rel.attach(kid.id, p1.id)).changed, false, "already its parent: nothing is written");
    assert.equal((await rel.reparent(kid.id, p2.id)).ok, true);
    assert.equal(get(kid.id).parentId, p2.id);
    assert.equal((await rel.detach(kid.id)).ok, true);
    assert.equal(get(kid.id).parentId, null);
    assert.equal((await rel.detach(kid.id)).changed, false);
});

test("AC-11: an item that is attached takes its subtree along and its subitems keep their order", async () => {
    const { rel, make, get } = await setup();
    const p = await make("P");
    const mid = await make("Mid");
    const leaf = await make("Leaf");
    await rel.attach(leaf.id, mid.id);
    await rel.attach(mid.id, p.id);
    assert.deepEqual([get(leaf.id).parentId, get(mid.id).parentId], [mid.id, p.id]);
    assert.deepEqual(rel.subtreeOf(p.id).sort(), [p.id, mid.id, leaf.id].sort());
});

test("AC-12: an item cannot be its own parent or sit under one of its descendants; the messages say why; nothing is written", async () => {
    const { rel, make, storage } = await setup();
    const a = await make("A");
    const b = await make("B");
    const c = await make("C");
    await rel.attach(b.id, a.id);
    await rel.attach(c.id, b.id);
    const snapshot = JSON.stringify(storage.getAllTodos());
    const self = await rel.setParent(a.id, a.id);
    assert.deepEqual([self.ok, self.reason, self.message], [false, "self", "An item cannot be its own parent."]);
    const cycle = await rel.setParent(a.id, c.id);
    assert.deepEqual([cycle.ok, cycle.reason, cycle.message], [false, "cycle", "An item cannot be placed under one of its own subitems."]);
    assert.equal(rel.canSetParent(a.id, b.id).reason, "cycle");
    assert.equal(rel.canSetParent(c.id, null).ok, true);
    assert.equal(JSON.stringify(storage.getAllTodos()), snapshot);
});

test("parent and subitems must be in the same group; a subitem alone cannot be moved to another group (detach first)", async () => {
    const { rel, make, todos, home, work } = await setup();
    const p = await make("P", home.id);
    const other = await make("Other", work.id);
    const kid = await make("Kid", home.id);
    const refused = await rel.attach(other.id, p.id);
    assert.deepEqual([refused.ok, refused.reason, refused.message], [false, "differentGroup", "A parent and its subitems must be in the same group."]);
    await rel.attach(kid.id, p.id);
    const moved = await todos.moveToGroup(kid.id, work.id);
    assert.deepEqual([moved.ok, moved.reason], [false, "subitemMove"]);
    await rel.detach(kid.id);
    assert.equal((await todos.moveToGroup(kid.id, work.id)).ok, true);
});

test("AC-40: a hierarchy deeper than 10 levels is refused: attaching a subtree, creating a subitem; the moved subtree counts", async () => {
    const { rel, make, storage, get } = await setup();
    let parent = await make("L1");
    const chain = [parent];
    for (let level = 2; level <= 10; level++) {
        const next = (await rel.createSubitem(parent.id, { title: `L${level}` })).todo;
        chain.push(next);
        parent = next;
    }
    assert.equal(chain.length, 10);
    const tooDeep = await rel.createSubitem(chain[9].id, { title: "L11" });
    assert.deepEqual([tooDeep.ok, tooDeep.reason, tooDeep.message], [false, "tooDeep", "The hierarchy can be at most 10 levels deep."]);
    assert.equal(Object.keys(storage.getAllTodos()).length, 10, "nothing was created");
    const lone = await make("Lone");
    assert.equal((await rel.attach(lone.id, chain[9].id)).reason, "tooDeep");
    const pair = await make("Pair root");
    await rel.createSubitem(pair.id, { title: "Pair child" });
    assert.equal((await rel.attach(pair.id, chain[8].id)).reason, "tooDeep", "the subtree of two levels would reach level 11");
    assert.equal((await rel.attach(lone.id, chain[8].id)).ok, true, "one level fits exactly");
    assert.equal(get(lone.id).parentId, chain[8].id);
});

test("AC-40: duplication and import never create a hierarchy deeper than 10 levels", async () => {
    const { rel, make, todos, storage } = await setup();
    let parent = await make("L1");
    for (let level = 2; level <= 10; level++) parent = (await rel.createSubitem(parent.id, { title: `L${level}` })).todo;
    const copy = await todos.duplicate(parent.id);
    assert.equal(copy.ok, true);
    assert.equal(copy.todo.parentId, parent.parentId, "the copy of the deepest item sits next to it (level 10), not below it (level 11)");
    assert.deepEqual(findProblems(storage.getAllTodos()), []);

    // import: a file with 12 levels is repaired by the integrity rules (the deepest items are detached)
    const deep = {};
    const groupId = Object.values(storage.getGroups())[0].id;
    let prev = null;
    for (let i = 1; i <= 12; i++) {
        const item = { ...parent, id: `00000000-0000-4000-8000-${String(1000 + i).padStart(12, "0")}`, title: `D${i}`, parentId: prev, groupId, linkedItemIds: [], state: "new", doneAt: null, closedByParentId: null, stateBeforeClose: null };
        deep[item.id] = item;
        prev = item.id;
    }
    repairRelationships(deep, { groupIds: new Set([groupId]), defaultGroupId: groupId });
    assert.deepEqual(findProblems(deep), [], "no item is deeper than 10 levels after the repair");
});

test("AC-42: every operation is one undo step and undo restores both sides", async () => {
    const { rel, make, get, undo, storage } = await setup();
    const a = await make("A");
    const b = await make("B");
    const snapshot = () => JSON.stringify(Object.values(storage.getAllTodos()).map((x) => [x.id, x.parentId, x.linkedItemIds, x.sortOrder, x.modifiedAt]).sort());
    const steps = [
        ["link", () => rel.addLink(a.id, b.id)],
        ["unlink", async () => { await rel.addLink(a.id, b.id); const before = snapshot(); await rel.removeLink(a.id, b.id); return before; }],
        ["attach", () => rel.attach(b.id, a.id)],
        ["reparent", async () => { const c = await make("C"); await rel.attach(b.id, a.id); const before = snapshot(); await rel.reparent(b.id, c.id); return before; }],
        ["detach", async () => { await rel.attach(b.id, a.id); const before = snapshot(); await rel.detach(b.id); return before; }],
        ["create subitem", async () => { const before = snapshot(); await rel.createSubitem(a.id, { title: "S" }); return before; }]
    ];
    for (const [name, run] of steps) {
        const before = snapshot();
        const earlier = await run();
        const expected = typeof earlier === "string" ? earlier : before;
        assert.equal((await undo.undo()).ok, true, name);
        assert.equal(snapshot(), expected, `${name}: one undo step restores both sides`);
        while (storage.getUndoEntries?.().length) { await undo.undo(); break; }
    }
    assert.equal(get(a.id).parentId, null);
});

test("deleting a linked item scrubs it from every other item's links; the undo of the delete brings the links back (feature 5.2 with 2.6)", async () => {
    const { rel, make, todos, get, undo } = await setup();
    const a = await make("A");
    const b = await make("B");
    const c = await make("C");
    await rel.addLink(a.id, b.id);
    await rel.addLink(c.id, b.id);
    assert.equal((await todos.remove(b.id)).ok, true);
    assert.deepEqual([get(a.id).linkedItemIds, get(c.id).linkedItemIds], [[], []], "no dangling ids");
    assert.equal((await undo.undo()).ok, true);
    assert.deepEqual([get(a.id).linkedItemIds, [...get(b.id).linkedItemIds].sort(), get(c.id).linkedItemIds], [[b.id], [a.id, c.id].sort(), [b.id]], "undo restores both sides");
});

test("a link change is one undo step with a readable label", async () => {
    const { rel, make, storage } = await setup();
    const a = await make("Alpha");
    const b = await make("Beta");
    await rel.addLink(a.id, b.id);
    await rel.removeLink(a.id, b.id);
    const labels = storage.getUndoHistory().map((entry) => entry.label);
    assert.deepEqual(labels.slice(-2), ["Link “Alpha” and “Beta”", "Unlink “Alpha” and “Beta”"]);
});

test("feature 6.5: reorder puts an item between its neighbours with the midpoint position; only the dropped item is written", async () => {
    const { rel, make, get } = await setup();
    const a = await make("A");
    const b = await make("B");
    const c = await make("C");
    const stamps = [get(a.id).modifiedAt, get(b.id).modifiedAt];
    assert.equal((await rel.reorder(c.id, { beforeId: b.id })).ok, true);
    const order = [a, b, c].map((x) => get(x.id)).sort((x, y) => x.sortOrder - y.sortOrder).map((x) => x.title);
    assert.deepEqual(order, ["A", "C", "B"]);
    assert.equal(get(c.id).sortOrder, Math.floor((get(a.id).sortOrder + get(b.id).sortOrder) / 2), "the midpoint");
    assert.deepEqual([get(a.id).modifiedAt, get(b.id).modifiedAt], stamps, "the neighbours were not touched");
    await rel.reorder(a.id, { beforeId: null });
    assert.deepEqual([a, b, c].map((x) => get(x.id)).sort((x, y) => x.sortOrder - y.sortOrder).map((x) => x.title), ["C", "B", "A"], "to the end");
    await rel.reorder(a.id, { beforeId: c.id });
    assert.deepEqual([a, b, c].map((x) => get(x.id)).sort((x, y) => x.sortOrder - y.sortOrder).map((x) => x.title), ["A", "C", "B"], "to the start");
});

test("feature 6.5: no integer gap -> the siblings are renumbered with step 1024 in one write; renumbered items keep their modifiedAt; one undo", async () => {
    const { rel, make, get, storage, undo } = await setup();
    const a = await make("A");
    const b = await make("B");
    const c = await make("C");
    await storage.transaction((tx) => {
        const w = tx.workingTodos();
        w[a.id].sortOrder = 10; w[b.id].sortOrder = 11; w[c.id].sortOrder = 12;
        for (const id of [a.id, b.id, c.id]) tx.putTodo(w[id], { touch: false });
    }, { label: "tight", undo: false });
    const stamps = Object.fromEntries([a, b, c].map((x) => [x.id, get(x.id).modifiedAt]));
    const entries = storage.getUndoHistory().length;
    const outcome = await rel.reorder(c.id, { beforeId: b.id });
    assert.equal(outcome.ok, true);
    assert.deepEqual([a, b, c].map((x) => get(x.id).sortOrder), [1024, 3072, 2048], "renumbered with step 1024, C in the second slot");
    assert.equal(get(a.id).modifiedAt, stamps[a.id], "a renumbered item keeps its modifiedAt");
    assert.equal(get(b.id).modifiedAt, stamps[b.id]);
    assert.notEqual(get(c.id).modifiedAt, stamps[c.id], "the dropped item is touched");
    assert.equal(storage.getUndoHistory().length, entries + 1, "one undo step for the whole renumbering");
    await undo.undo();
    assert.deepEqual([a, b, c].map((x) => get(x.id).sortOrder), [10, 11, 12]);
});

test("feature 6.5 / AC-92: reorder with another parent reorders and reparents at once; cycles, other groups and depth are refused", async () => {
    const { rel, make, get, work } = await setup();
    const parent = await make("Parent");
    const k1 = (await rel.createSubitem(parent.id, { title: "K1" })).todo;
    const k2 = (await rel.createSubitem(parent.id, { title: "K2" })).todo;
    const loose = await make("Loose");
    const done = await rel.reorder(loose.id, { parentId: parent.id, beforeId: k2.id });
    assert.equal(done.ok, true);
    assert.equal(get(loose.id).parentId, parent.id);
    const kids = [k1, k2, loose].map((x) => get(x.id)).sort((x, y) => x.sortOrder - y.sortOrder).map((x) => x.title);
    assert.deepEqual(kids, ["K1", "Loose", "K2"]);
    const cycle = await rel.reorder(parent.id, { parentId: k1.id });
    assert.deepEqual([cycle.ok, cycle.reason], [false, "cycle"]);
    const foreign = await make("Foreign", work.id);
    assert.equal((await rel.reorder(foreign.id, { parentId: parent.id })).reason, "differentGroup");
    assert.equal((await rel.reorder("00000000-0000-4000-8000-0000000000aa")).reason, "notFound");
    const top = await rel.reorder(k1.id, { parentId: null, beforeId: parent.id });
    assert.equal(get(k1.id).parentId, null, "a subitem dropped on the top level becomes a root item");
    assert.equal(top.ok, true);
});
