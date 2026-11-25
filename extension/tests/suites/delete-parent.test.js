// Deleting an item that has subitems (feature 2.7, AC-31): the three choices in TodoManager.remove (Node and Edge)
// and the delete-parent dialog (Edge). Hierarchies are built through the relationship rules, like Phase 5 will.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { addLink, findProblems, setParent } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Delete parent");

const START = Date.parse("2026-11-25T12:00:00.000Z");

async function openTab() {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const group = createGroup({ name: "Inbox", sortOrder: 1024 });
    const other = createGroup({ name: "Work", sortOrder: 2048 });
    await storage.transaction((tx) => { tx.putGroup(group); tx.putGroup(other); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events, now });
    const make = async (title, parentId = null, groupId = null) => {
        const { todo } = await todos.create({ title, groupId });
        if (parentId !== null) await storage.transaction((tx) => { const w = tx.workingTodos(); const r = setParent(w, todo.id, parentId); if (!r.ok) throw new Error(r.reason); for (const id of r.changed) tx.putTodo(w[id]); }, { label: "parent" });
        return todo.id;
    };
    const link = (a, b) => storage.transaction((tx) => { const w = tx.workingTodos(); const r = addLink(w, a, b); for (const id of r.changed) tx.putTodo(w[id]); }, { label: "link" });
    return { storage, todos, events, group, other, make, link, undo: new UndoManager(storage, { events }) };
}

const noProblems = (storage) => assert.deepEqual(findProblems(storage.getAllTodos()), [], "the relationships are consistent");

test("AC-31: detach makes the subitems top-level items in the same group; one undo step restores everything", async () => {
    const { storage, todos, make, undo } = await openTab();
    const parent = await make("Parent");
    const kids = [await make("Kid 1", parent), await make("Kid 2", parent)];
    const grandKid = await make("Grandkid", kids[0]);
    const before = structuredClone(storage.getAllTodos());
    const steps = undo.size();

    const outcome = await todos.remove(parent, { children: "detach" });
    assert.deepEqual([outcome.ok, outcome.removed], [true, [parent]]);
    assert.equal(storage.getTodo(parent), null);
    for (const id of kids) assert.deepEqual([storage.getTodo(id).parentId, storage.getTodo(id).groupId], [null, before[id].groupId]);
    assert.equal(storage.getTodo(grandKid).parentId, kids[0], "deeper levels stay as they were");
    assert.ok(storage.getTodo(kids[0]).modifiedAt > before[kids[0]].modifiedAt);
    noProblems(storage);

    assert.equal(undo.size(), steps + 1);
    await undo.undo();
    assert.deepEqual(structuredClone(storage.getAllTodos()), before);
});

test("AC-31: reparent moves the subitems under the chosen item of the same group; the choice is checked first", async () => {
    const { storage, todos, make, other } = await openTab();
    const grand = await make("Grandparent");
    const parent = await make("Parent", grand);
    const kid = await make("Kid", parent);
    const target = await make("Target");
    const foreign = await make("Elsewhere", null, other.id);

    assert.deepEqual(todos.reparentCandidates(parent).map((c) => c.title), ["Grandparent", "Target"], "same group, outside the deleted subtree");
    assert.ok(!todos.reparentCandidates(parent).some((c) => [parent, kid, foreign].includes(c.id)));
    assert.deepEqual(todos.checkRemove(parent, { children: "reparent", newParentId: kid }), { ok: false, reason: "invalidParent" });
    assert.deepEqual(todos.checkRemove(parent, { children: "reparent", newParentId: foreign }), { ok: false, reason: "differentGroup" });
    const writes = storage.stats.writes;
    assert.equal((await todos.remove(parent, { children: "reparent", newParentId: foreign })).ok, false);
    assert.equal(storage.stats.writes, writes, "a refused choice writes nothing");

    assert.equal((await todos.remove(parent, { children: "reparent", newParentId: grand })).ok, true);
    assert.equal(storage.getTodo(kid).parentId, grand);
    assert.equal(storage.getTodo(target).parentId, null);
    noProblems(storage);
});

test("AC-31: the depth limit applies to reparenting and refuses without changing anything", async () => {
    const { storage, todos, make } = await openTab();
    let top = await make("Level 1");
    for (let level = 2; level <= 9; level++) top = await make(`Level ${level}`, top);        // a chain nine levels deep
    const doomed = await make("Doomed");
    const kid = await make("Kid", doomed);
    await make("Grandkid", kid);                                                              // the moved subtree is two levels high
    assert.deepEqual(todos.checkRemove(doomed, { children: "reparent", newParentId: top }), { ok: false, reason: "tooDeep" });
    assert.equal((await todos.remove(doomed, { children: "reparent", newParentId: top })).ok, false);
    assert.ok(storage.getTodo(doomed), "nothing was deleted");
    assert.equal(storage.getTodo(kid).parentId, doomed);
});

test("AC-31: deleting the subitems too removes the whole subtree and scrubs every link from other items", async () => {
    const { storage, todos, make, link, undo } = await openTab();
    const parent = await make("Parent");
    const kid = await make("Kid", parent);
    const grandKid = await make("Grandkid", kid);
    const outsider = await make("Outsider");
    const sibling = await make("Sibling");
    await link(outsider, kid);
    await link(outsider, grandKid);
    await link(sibling, parent);
    const before = structuredClone(storage.getAllTodos());
    const steps = undo.size();

    assert.equal(todos.descendantCount(parent), 2);
    const outcome = await todos.remove(parent, { children: "deleteDescendants" });
    assert.deepEqual(new Set(outcome.removed), new Set([parent, kid, grandKid]));
    assert.deepEqual(Object.keys(storage.getAllTodos()).sort(), [outsider, sibling].sort());
    assert.deepEqual([storage.getTodo(outsider).linkedItemIds, storage.getTodo(sibling).linkedItemIds], [[], []]);
    noProblems(storage);

    assert.equal(undo.size(), steps + 1, "one step");
    await undo.undo();
    assert.deepEqual(structuredClone(storage.getAllTodos()), before, "items and links are all back");
});

if (!isBrowser) {
    test.skip("the delete-parent dialog", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createItemList } = await import("../../app/components/item-list.js");
    const { createDeleteFlow } = await import("../../app/components/delete-flow.js");
    const { openDeleteParentDialog } = await import("../../app/components/delete-parent-dialog.js");
    const { createNotifier } = await import("../../app/components/toast.js");

    const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
    // The topmost dialog wins: the confirmation opens on top of the choice dialog and both have a Cancel button.
    const buttonIn = (label) => [...document.querySelectorAll("dialog[open] button")].filter((b) => b.textContent === label).pop();

    async function mount() {
        const tab = await openTab();
        const root = document.createElement("div");
        root.innerHTML = `<main id="ws" tabindex="-1"></main><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="a"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#a") }, toastMs: 60000 });
        const list = createItemList({ host: q("#ws"), todos: tab.todos, storage: tab.storage, events: tab.events });
        const flow = createDeleteFlow({
            todos: tab.todos, storage: tab.storage, list, notifier, undo: tab.undo, events: tab.events,
            chooseChildMode: (todo, counts, options) => openDeleteParentDialog({ todos: tab.todos, todo, counts, ...options })
        });
        return { ...tab, root, q, flow, cleanup: () => { document.querySelectorAll("dialog").forEach((d) => d.remove()); root.remove(); } };
    }

    test("AC-31: the dialog offers the three choices, Detach first; Cancel deletes nothing", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            await m.make("Kid", parent);
            const running = m.flow.run(parent);
            await tick();
            const dialog = document.querySelector("dialog[open]");
            assert.ok(dialog.textContent.includes("“Parent” has subitems"));
            const labels = [...dialog.querySelectorAll(".delete-parent-option label")].map((l) => l.textContent);
            assert.deepEqual(labels, ["Detach the subitems", "Delete the subitems too"], "no reparent option when there is no other item to move to");
            assert.equal(dialog.querySelector('input[type="radio"]:checked').value, "detach");
            assert.equal(document.activeElement.value, "detach");
            buttonIn("Cancel").click();
            assert.deepEqual(await running, { ok: false, reason: "cancelled" });
            assert.ok(m.storage.getTodo(parent));
        } finally { m.cleanup(); }
    });

    test("AC-31: Detach in the dialog deletes only the parent; the subitems stay as top-level items", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = await m.make("Kid", parent);
            const running = m.flow.run(parent);
            await tick();
            buttonIn("Continue").click();
            assert.equal((await running).ok, true);
            assert.equal(m.storage.getTodo(parent), null);
            assert.equal(m.storage.getTodo(kid).parentId, null);
            assert.equal(m.q(".toast-action").textContent, "Undo");
        } finally { m.cleanup(); }
    });

    test("AC-31: Move preselects the grandparent and moves the subitems under the chosen item", async () => {
        const m = await mount();
        try {
            const grand = await m.make("Grandparent");
            const parent = await m.make("Parent", grand);
            const kid = await m.make("Kid", parent);
            const target = await m.make("Target");
            const running = m.flow.run(parent);
            await tick();
            const dialog = document.querySelector("dialog[open]");
            const select = dialog.querySelector(".delete-parent-target");
            assert.equal(select.disabled, true, "the target is only active for the move choice");
            dialog.querySelector('input[value="reparent"]').click();
            assert.equal(select.disabled, false);
            assert.equal(select.value, grand, "the grandparent is preselected");
            assert.deepEqual([...select.options].map((o) => o.textContent), ["Grandparent", "Target"]);
            select.value = target;
            buttonIn("Continue").click();
            assert.equal((await running).ok, true);
            assert.equal(m.storage.getTodo(kid).parentId, target);
        } finally { m.cleanup(); }
    });

    test("AC-31: a move that breaks a rule explains why and the dialog stays open", async () => {
        const m = await mount();
        try {
            let top = await m.make("Level 1");
            for (let level = 2; level <= 9; level++) top = await m.make(`Level ${level}`, top);
            const doomed = await m.make("Doomed");
            const kid = await m.make("Kid", doomed);
            await m.make("Grandkid", kid);
            const running = m.flow.run(doomed);
            await tick();
            const dialog = document.querySelector("dialog[open]");
            dialog.querySelector('input[value="reparent"]').click();
            dialog.querySelector(".delete-parent-target").value = top;
            buttonIn("Continue").click();
            await tick();
            const error = dialog.querySelector(".field-error");
            assert.equal(error.hidden, false);
            assert.equal(error.textContent, "The hierarchy can be at most 10 levels deep.");
            assert.ok(document.querySelector("dialog[open]"), "still open");
            assert.ok(m.storage.getTodo(doomed));
            buttonIn("Cancel").click();
            assert.equal((await running).reason, "cancelled");
        } finally { m.cleanup(); }
    });

    test("AC-31: deleting the subitems asks a second question with the item count; No goes back, Yes deletes all", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = await m.make("Kid", parent);
            const grandKid = await m.make("Grandkid", kid);
            const outsider = await m.make("Outsider");
            await m.link(outsider, grandKid);
            const running = m.flow.run(parent);
            await tick();
            document.querySelector('dialog[open] input[value="deleteDescendants"]').click();
            buttonIn("Continue").click();
            await tick();
            const confirm = [...document.querySelectorAll("dialog[open]")].pop();
            assert.ok(confirm.textContent.includes("Delete 3 items?"), confirm.textContent);
            assert.ok(confirm.textContent.includes("“Parent” and the 2 items below it will be deleted, and every link from other items to them will be removed"));
            assert.equal(document.activeElement.textContent, "Cancel");
            buttonIn("Cancel").click();
            await tick();
            assert.equal(Object.keys(m.storage.getAllTodos()).length, 4, "nothing was deleted");
            assert.ok(document.querySelector("dialog[open] .delete-parent-options"), "back at the choice");

            buttonIn("Continue").click();
            await tick();
            buttonIn("Delete 3 items").click();
            assert.equal((await running).ok, true);
            assert.deepEqual(Object.keys(m.storage.getAllTodos()), [outsider]);
            assert.deepEqual(m.storage.getTodo(outsider).linkedItemIds, []);
            m.q(".toast-action").click();
            await tick(80);
            assert.equal(Object.keys(m.storage.getAllTodos()).length, 4, "Undo restores the subtree and the link");
            assert.deepEqual(m.storage.getTodo(outsider).linkedItemIds, [grandKid]);
        } finally { m.cleanup(); }
    });
}
