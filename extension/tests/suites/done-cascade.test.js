// Done cascade (feature 2.8): AC-39 and AC-05 in TodoManager (Node and Edge) and the editor's disabled state selector (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { detach, findProblems, setParent } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Done cascade");

const START = Date.parse("2026-11-25T13:00:00.000Z");

async function openTab() {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const group = createGroup({ name: "Inbox", sortOrder: 1024 });
    await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events, now });
    const make = async (title, state, parentId = null) => {
        const { todo } = await todos.create({ title, state });
        if (parentId !== null) await rule((w) => setParent(w, todo.id, parentId));
        return todo.id;
    };
    const rule = (fn) => storage.transaction((tx) => { const w = tx.workingTodos(); const r = fn(w); if (!r.ok) throw new Error(r.reason); for (const id of r.changed) tx.putTodo(w[id]); }, { label: "rule" });
    return { storage, todos, events, make, rule, undo: new UndoManager(storage, { events }) };
}

const consistent = (storage) => assert.deepEqual(findProblems(storage.getAllTodos()), [], "the relationships are consistent");
const view = (storage, id) => { const { state, doneAt, closedByParentId, stateBeforeClose } = storage.getTodo(id); return { state, doneAt: doneAt !== null, closedByParentId, stateBeforeClose }; };

test("AC-39: Done on a parent closes every descendant that is not Done yet, with markers; already Done ones get none", async () => {
    const { storage, todos, make } = await openTab();
    const parent = await make("Parent", "opened");
    const a = await make("A new", "new", parent);
    const b = await make("B opened", "opened", parent);
    const c = await make("C done", "done", parent);
    const d = await make("D deep", "opened", a);
    const outsider = await make("Outsider", "opened");

    const result = await todos.update(parent, { state: "done" });
    assert.deepEqual(new Set(result.ids), new Set([parent, a, b, d]), "the parent and the descendants that changed");
    assert.deepEqual(view(storage, parent), { state: "done", doneAt: true, closedByParentId: null, stateBeforeClose: null });
    assert.deepEqual(view(storage, a), { state: "done", doneAt: true, closedByParentId: parent, stateBeforeClose: "new" });
    assert.deepEqual(view(storage, b), { state: "done", doneAt: true, closedByParentId: parent, stateBeforeClose: "opened" });
    assert.deepEqual(view(storage, d), { state: "done", doneAt: true, closedByParentId: parent, stateBeforeClose: "opened" });
    assert.deepEqual(view(storage, c), { state: "done", doneAt: true, closedByParentId: null, stateBeforeClose: null }, "already Done: no marker");
    assert.equal(storage.getTodo(outsider).state, "opened", "other items are untouched");
    consistent(storage);
});

test("AC-39 / AC-05: reopening the parent restores the cascaded items' earlier states and clears markers and doneAt", async () => {
    const { storage, todos, make } = await openTab();
    const parent = await make("Parent", "opened");
    const a = await make("A new", "new", parent);
    const b = await make("B opened", "opened", parent);
    const c = await make("C done", "done", parent);
    await todos.update(parent, { state: "done" });

    await todos.update(parent, { state: "new" });
    assert.deepEqual(view(storage, parent), { state: "new", doneAt: false, closedByParentId: null, stateBeforeClose: null });
    assert.deepEqual(view(storage, a), { state: "new", doneAt: false, closedByParentId: null, stateBeforeClose: null });
    assert.deepEqual(view(storage, b), { state: "opened", doneAt: false, closedByParentId: null, stateBeforeClose: null });
    assert.deepEqual(view(storage, c), { state: "done", doneAt: true, closedByParentId: null, stateBeforeClose: null }, "a child that was Done by itself stays Done");
    consistent(storage);
});

test("AC-39: the cascade and the revert are each one undo step, and undo restores everything exactly", async () => {
    const { storage, todos, make, undo } = await openTab();
    const parent = await make("Parent", "opened");
    const kid = await make("Kid", "new", parent);
    await make("Kid 2", "opened", parent);
    const start = structuredClone(storage.getAllTodos());
    const steps = undo.size();

    await todos.update(parent, { state: "done" });
    assert.equal(undo.size(), steps + 1);
    const cascaded = structuredClone(storage.getAllTodos());
    await todos.update(parent, { state: "opened" });
    assert.equal(undo.size(), steps + 2);

    await undo.undo();
    assert.deepEqual(structuredClone(storage.getAllTodos()), cascaded, "undoing the revert brings the cascade back");
    await undo.undo();
    assert.deepEqual(structuredClone(storage.getAllTodos()), start, "undoing the cascade restores every state and timestamp");
    assert.equal(storage.getTodo(kid).state, "new");
});

test("AC-39: a cascaded child cannot be reopened while its parent stays Done; it can after the parent is reopened", async () => {
    const { storage, todos, make } = await openTab();
    const parent = await make("Parent", "opened");
    const kid = await make("Kid", "opened", parent);
    const grandKid = await make("Grandkid", "new", kid);
    await todos.update(parent, { state: "done" });
    const writes = storage.stats.writes;

    for (const target of ["new", "opened"]) {
        assert.deepEqual(await todos.update(kid, { state: target }), { ok: false, reason: "closedByParent", parentId: parent });
        assert.deepEqual(await todos.update(grandKid, { state: target }), { ok: false, reason: "closedByParent", parentId: parent });
    }
    assert.equal(storage.stats.writes, writes, "nothing was written");
    assert.equal(todos.closedBy(kid).id, parent);
    assert.equal(todos.closedBy(parent), null);
    assert.equal((await todos.update(kid, { state: "done" })).ok, true, "staying Done is fine");

    await todos.update(parent, { state: "opened" });
    assert.equal(todos.closedBy(kid), null);
    assert.equal((await todos.update(kid, { state: "new" })).ok, true);
});

test("AC-39: a subitem attached under a Done parent keeps its own state; detaching a cascaded child keeps it Done and clears the markers", async () => {
    const { storage, todos, make, rule } = await openTab();
    const parent = await make("Parent", "opened");
    const kid = await make("Kid", "opened", parent);
    await todos.update(parent, { state: "done" });

    const late = await make("Late", "new");
    await rule((w) => setParent(w, late, parent));
    assert.deepEqual(view(storage, late), { state: "new", doneAt: false, closedByParentId: null, stateBeforeClose: null }, "attached under a Done parent: no cascade");

    await rule((w) => detach(w, kid));
    assert.deepEqual(view(storage, kid), { state: "done", doneAt: true, closedByParentId: null, stateBeforeClose: null });
    assert.equal((await todos.update(kid, { state: "opened" })).ok, true, "free to reopen once detached");
    consistent(storage);
});

test("AC-05: doneAt is set on every transition into Done, cascaded items included, and cleared on leaving", async () => {
    const { storage, todos, make } = await openTab();
    const parent = await make("Parent", "new");
    const kid = await make("Kid", "new", parent);
    await todos.update(parent, { state: "done" });
    const doneAt = storage.getTodo(parent).doneAt;
    assert.ok(doneAt && storage.getTodo(kid).doneAt === doneAt, "the same moment for the parent and the cascaded child");
    await todos.update(parent, { state: "opened" });
    assert.deepEqual([storage.getTodo(parent).doneAt, storage.getTodo(kid).doneAt], [null, null]);
});

test("a state change together with other fields is still one transaction; events list the cascaded items", async () => {
    const { storage, todos, make, events, undo } = await openTab();
    const parent = await make("Parent", "opened");
    const kid = await make("Kid", "opened", parent);
    const seen = [];
    events.on(EVENTS.TODO_UPDATED, (detail) => seen.push(detail));
    const steps = undo.size();

    const result = await todos.update(parent, { state: "done", comments: "finished", priority: 4 });
    assert.deepEqual([storage.getTodo(parent).comments, storage.getTodo(parent).priority, storage.getTodo(kid).state], ["finished", 4, "done"]);
    assert.equal(undo.size(), steps + 1);
    assert.deepEqual(seen, [{ id: parent, fields: ["state", "comments", "priority"], ids: [parent, kid] }]);
    assert.deepEqual(result.ids, [parent, kid]);
    assert.equal((await todos.update(parent, { state: "done" })).changed, false, "the same state again changes nothing");
});

if (!isBrowser) {
    test.skip("the editor's state selector for a cascaded child", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEditor } = await import("../../app/components/todo-editor.js");

    const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount() {
        const tab = await openTab();
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div>`;
        document.body.append(root);
        const announced = [];
        const editor = createEditor({ host: root.querySelector("#ed"), appBody: root.querySelector("#app-body"), todos: tab.todos, settings: new SettingsManager(tab.storage, { events: tab.events }), events: tab.events, announce: (text) => announced.push(text) });
        const open = async (id) => { tab.events.emit(EVENTS.TODO_SELECTED, { id }); await tick(); };
        return { ...tab, root, q: (selector) => root.querySelector(selector), editor, open, announced, cleanup: () => { editor.destroy(); root.remove(); } };
    }

    test("AC-39: a cascaded child's State selector is disabled with the tooltip and a link that selects the parent", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Big task", "opened");
            const kid = await m.make("Small task", "opened", parent);
            await m.todos.update(parent, { state: "done" });
            await m.open(kid);
            const select = m.q("#editor-state");
            assert.equal(select.disabled, true);
            assert.equal(select.title, "Closed by its parent — reopen “Big task” first");
            assert.equal(select.value, "done");
            assert.ok(m.q("#editor-state-hint").textContent.includes("Closed by its parent — reopen “Big task” first"));

            const selected = [];
            m.events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail.id));
            m.q(".editor-open-parent").click();
            await tick();
            assert.equal(selected[0], parent, "the link selects the parent");
            assert.equal(m.editor.currentId(), parent);
            assert.equal(m.q("#editor-state").disabled, false, "the parent itself can be reopened");

            m.q("#editor-state").value = "opened";
            m.q("#editor-state").dispatchEvent(new Event("change", { bubbles: true }));
            await m.editor.flush();
            assert.equal(m.storage.getTodo(kid).state, "opened", "reopening the parent from the editor reopens the child");
        } finally { m.cleanup(); }
    });

    test("AC-39: when the parent became Done elsewhere while a child is being edited, the other edits are saved and the state change is dropped", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent", "opened");
            const kid = await m.make("Kid", "opened", parent);
            await m.open(kid);
            m.q("#editor-comments").value = "important note";
            m.q("#editor-comments").dispatchEvent(new Event("input", { bubbles: true }));
            m.q("#editor-state").value = "new";
            m.q("#editor-state").dispatchEvent(new Event("change", { bubbles: true }));
            await m.todos.update(parent, { state: "done" });          // another tab marks the parent Done

            const result = await m.editor.flush();
            assert.equal(result.ok, true);
            assert.equal(m.storage.getTodo(kid).comments, "important note");
            assert.equal(m.storage.getTodo(kid).state, "done", "the state change was dropped");
            assert.equal(m.q("#editor-state").value, "done");
            assert.ok(m.announced.includes("Closed by its parent. Reopen the parent first."));
        } finally { m.cleanup(); }
    });
}
