// Deleting items (feature 2.6, AC-03): TodoManager.remove (Node and Edge) and the delete flow with its dialog, toast and focus (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { addLink, setParent } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Delete");

const START = Date.parse("2026-11-25T11:00:00.000Z");

async function openTab() {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const adapter = new MemoryStorageAdapter();
    const storage = new StorageManager(adapter, { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const group = createGroup({ name: "Inbox", sortOrder: 1024 });
    await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events, now });
    return { storage, todos, events, adapter, undo: new UndoManager(storage, { events }), group };
}

// Links two items through the relationship rules, in one transaction, like the later link operations will.
const link = (storage, a, b) => storage.transaction((tx) => {
    const working = tx.workingTodos();
    const result = addLink(working, a, b);
    if (!result.ok) throw new Error(result.reason);
    for (const id of result.changed) tx.putTodo(working[id]);
}, { label: "link" });

const makeChild = (storage, childId, parentId) => storage.transaction((tx) => {
    const working = tx.workingTodos();
    setParent(working, childId, parentId);
    tx.putTodo(working[childId]);
}, { label: "parent" });

test("AC-03: deleting removes the item and scrubs its id from the links of every other item, on both sides", async () => {
    const { storage, todos, events } = await openTab();
    const [a, b, c] = [(await todos.create({ title: "A" })).todo, (await todos.create({ title: "B" })).todo, (await todos.create({ title: "C" })).todo];
    await link(storage, a.id, b.id);
    await link(storage, a.id, c.id);
    await link(storage, b.id, c.id);
    const deleted = [];
    events.on(EVENTS.TODO_DELETED, (detail) => deleted.push(detail.ids));
    const bBefore = storage.getTodo(b.id);

    const outcome = await todos.remove(a.id);
    assert.deepEqual([outcome.ok, outcome.removed], [true, [a.id]]);
    assert.deepEqual(deleted, [[a.id]]);
    assert.equal(storage.getTodo(a.id), null);
    assert.deepEqual(storage.getTodo(b.id).linkedItemIds, [c.id], "b lost the link to a and keeps the one to c");
    assert.deepEqual(storage.getTodo(c.id).linkedItemIds, [b.id]);
    assert.ok(storage.getTodo(b.id).modifiedAt > bBefore.modifiedAt, "modifiedAt moved on the items that lost a link");
    for (const todo of Object.values(storage.getAllTodos())) assert.ok(!todo.linkedItemIds.includes(a.id), "no reference to the deleted item is left");
});

test("AC-03: one undo step restores the item and the links on both sides", async () => {
    const { storage, todos, undo } = await openTab();
    const [a, b] = [(await todos.create({ title: "A" })).todo, (await todos.create({ title: "B" })).todo];
    await link(storage, a.id, b.id);
    const before = structuredClone(storage.getAllTodos());
    const steps = undo.size();

    await todos.remove(a.id);
    assert.equal(undo.size(), steps + 1, "exactly one step");
    assert.equal(undo.peek().label, "Delete “A”");
    assert.equal((await undo.undo()).ok, true);
    assert.deepEqual(structuredClone(storage.getAllTodos()), before, "the item, both link sides and modifiedAt are back exactly");
});

test("AC-03: an unknown item is reported; an item with children is not deleted without a choice; nothing is written then", async () => {
    const { storage, todos } = await openTab();
    const parent = (await todos.create({ title: "Parent" })).todo;
    const child = (await todos.create({ title: "Child" })).todo;
    await makeChild(storage, child.id, parent.id);
    const writes = storage.stats.writes;

    assert.deepEqual(await todos.remove("00000000-0000-4000-8000-000000000000"), { ok: false, reason: "notFound" });
    assert.deepEqual(await todos.remove(parent.id), { ok: false, reason: "hasChildren", childCount: 1 });
    assert.equal(storage.stats.writes, writes);
    assert.ok(storage.getTodo(parent.id) && storage.getTodo(child.id));
    assert.equal(todos.childCount(parent.id), 1);
    await assert.rejects(() => todos.remove(parent.id, { children: "everything" }), TypeError);
});

if (!isBrowser) {
    test.skip("the delete flow: dialog, toast with Undo and focus", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createItemList } = await import("../../app/components/item-list.js");
    const { createDeleteFlow } = await import("../../app/components/delete-flow.js");
    const { createNotifier } = await import("../../app/components/toast.js");

    const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount() {
        const tab = await openTab();
        const root = document.createElement("div");
        root.innerHTML = `<main id="ws" tabindex="-1"></main><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="a"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#a") }, toastMs: 60000 });
        const list = createItemList({ host: q("#ws"), todos: tab.todos, storage: tab.storage, events: tab.events });
        const flow = createDeleteFlow({ todos: tab.todos, storage: tab.storage, list, notifier, undo: tab.undo, events: tab.events });
        return { ...tab, root, q, list, flow, notifier, cleanup: () => { document.querySelectorAll("dialog").forEach((d) => d.remove()); root.remove(); } };
    }
    const dialogButton = (label) => [...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === label);

    test("AC-03: a confirmation dialog appears first (Cancel has the focus); Cancel deletes nothing", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Keep me" });
            const running = m.flow.run(todo.id);
            await tick();
            const dialog = document.querySelector("dialog[open]");
            assert.ok(dialog, "a dialog is open");
            assert.ok(dialog.textContent.includes("“Keep me” will be deleted"));
            assert.equal(document.activeElement.textContent, "Cancel", "a destructive question starts on Cancel");
            dialogButton("Cancel").click();
            assert.deepEqual(await running, { ok: false, reason: "cancelled" });
            assert.ok(m.storage.getTodo(todo.id));
            assert.equal(m.root.querySelector(".toast"), null);
        } finally { m.cleanup(); }
    });

    test("AC-03: confirming deletes, shows a toast with Undo, and the focus moves to the next item", async () => {
        const m = await mount();
        try {
            const ids = [];
            for (const title of ["One", "Two", "Three"]) ids.push((await m.todos.create({ title })).todo.id);
            const running = m.flow.run(ids[1]);
            await tick();
            dialogButton("Delete").click();
            const outcome = await running;
            assert.equal(outcome.ok, true);
            assert.equal(m.storage.getTodo(ids[1]), null);
            assert.deepEqual([...m.root.querySelectorAll(".item-title")].map((e) => e.textContent), ["One", "Three"]);
            assert.equal(document.activeElement.querySelector(".item-title").textContent, "Three", "focus went to the item that moved into its place");
            assert.equal(m.q(".toast-text").textContent, "Deleted “Two”");
            assert.equal(m.q(".toast-action").textContent, "Undo");
            await tick(80);
            assert.equal(m.q("#p").textContent, "Deleted “Two”", "announced for screen readers");

            m.q(".toast-action").click();
            await tick(80);
            assert.ok(m.storage.getTodo(ids[1]), "Undo brought the item back");
            assert.equal(m.root.querySelectorAll(".item-row").length, 3);
            assert.equal(document.activeElement.querySelector(".item-title").textContent, "Two", "after an undo the restored item has the focus");
        } finally { m.cleanup(); }
    });

    test("focus after deleting the last item goes to the previous one, and to the list when it is empty", async () => {
        const m = await mount();
        try {
            const first = (await m.todos.create({ title: "First" })).todo;
            const last = (await m.todos.create({ title: "Last" })).todo;
            for (const [id, expected] of [[last.id, "First"], [first.id, null]]) {
                const running = m.flow.run(id);
                await tick();
                dialogButton("Delete").click();
                await running;
                if (expected) assert.equal(document.activeElement.querySelector(".item-title").textContent, expected);
                else assert.equal(document.activeElement, m.q("#ws"), "the empty list takes the focus");
            }
        } finally { m.cleanup(); }
    });

    test("an item with children and no way to choose is not deleted", async () => {
        const m = await mount();
        try {
            const parent = (await m.todos.create({ title: "Parent" })).todo;
            const child = (await m.todos.create({ title: "Child" })).todo;
            await makeChild(m.storage, child.id, parent.id);
            assert.deepEqual(await m.flow.run(parent.id), { ok: false, reason: "cancelled" });
            assert.ok(m.storage.getTodo(parent.id) && m.storage.getTodo(child.id));
        } finally { m.cleanup(); }
    });
}
