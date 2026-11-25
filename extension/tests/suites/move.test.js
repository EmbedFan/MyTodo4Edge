// Move to group (feature 3.3): AC-17, AC-47, AC-77 in TodoManager (Node and Edge); the Group field and the toast (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { findProblems, setParent } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Move to group");

const START = Date.parse("2026-11-26T11:00:00.000Z");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openTab() {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const inbox = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: "2026-11-26T08:00:00.000Z" });
    await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); }, { label: "seed", undo: false });
    const groups = new GroupManager(storage, { events, now });
    const work = (await groups.create({ name: "Work" })).group;
    const todos = new TodoManager(storage, settings, { events, now });
    const make = async (title, groupId, parentId = null) => {
        const { todo } = await todos.create({ title, groupId });
        if (parentId !== null) await storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, todo.id, parentId); tx.putTodo(w[todo.id]); }, { label: "parent" });
        return todo.id;
    };
    return { storage, settings, todos, groups, events, inbox, work, make, undo: new UndoManager(storage, { events }) };
}

const rootsOf = (storage, groupId) => Object.values(storage.getAllTodos()).filter((t) => t.groupId === groupId && t.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder).map((t) => t.title);

test("AC-17: the item moves to the target group, to the end of its list, and modifiedAt is updated", async () => {
    const { storage, todos, make, inbox, work } = await openTab();
    const a = await make("A", inbox.id);
    await make("W1", work.id);
    await make("W2", work.id);
    const before = storage.getTodo(a);
    const outcome = await todos.moveToGroup(a, work.id);
    assert.deepEqual([outcome.ok, outcome.moved, outcome.groupId], [true, [a], work.id]);
    const moved = storage.getTodo(a);
    assert.equal(moved.groupId, work.id);
    assert.ok(moved.modifiedAt > before.modifiedAt);
    assert.deepEqual(rootsOf(storage, work.id), ["W1", "W2", "A"], "at the end of the target group");
    assert.deepEqual(rootsOf(storage, inbox.id), []);
    assert.deepEqual(findProblems(storage.getAllTodos()), []);
});

test("AC-17 / AC-47: a parent moves with its whole subtree; the subtree keeps its internal order and nothing else moves", async () => {
    const { storage, todos, make, inbox, work } = await openTab();
    const parent = await make("Parent", inbox.id);
    const k1 = await make("Kid 1", inbox.id, parent);
    const k2 = await make("Kid 2", inbox.id, parent);
    const g1 = await make("Grandkid", inbox.id, k1);
    await make("Stays", inbox.id);
    await make("Target 1", work.id);
    const orderBefore = [k1, k2].map((id) => storage.getTodo(id).sortOrder);

    const outcome = await todos.moveToGroup(parent, work.id);
    assert.deepEqual(new Set(outcome.moved), new Set([parent, k1, k2, g1]));
    for (const id of [parent, k1, k2, g1]) assert.equal(storage.getTodo(id).groupId, work.id);
    assert.deepEqual([k1, k2].map((id) => storage.getTodo(id).sortOrder), orderBefore, "the subtree keeps its order");
    assert.deepEqual(rootsOf(storage, work.id), ["Target 1", "Parent"]);
    assert.deepEqual(rootsOf(storage, inbox.id), ["Stays"]);
    assert.deepEqual(findProblems(storage.getAllTodos()), [], "parent and subitems are in the same group");
});

test("AC-47: a subitem alone cannot be moved to another group; nothing is written", async () => {
    const { storage, todos, make, inbox, work } = await openTab();
    const parent = await make("Parent", inbox.id);
    const kid = await make("Kid", inbox.id, parent);
    const writes = storage.stats.writes;
    assert.deepEqual(await todos.moveToGroup(kid, work.id), { ok: false, reason: "subitemMove" });
    assert.equal(storage.stats.writes, writes);
    assert.equal(storage.getTodo(kid).groupId, inbox.id);
});

test("AC-77: several moves append in their previous relative order regardless of the target's own order; one undo step restores everything", async () => {
    const { storage, todos, make, inbox, work, undo } = await openTab();
    const first = await make("First", inbox.id);
    const second = await make("Second", inbox.id);
    await make("Existing", work.id);
    const before = structuredClone(storage.getAllTodos());
    const steps = undo.size();
    await todos.moveToGroup(first, work.id);
    await todos.moveToGroup(second, work.id);
    assert.deepEqual(rootsOf(storage, work.id), ["Existing", "First", "Second"]);
    assert.equal(undo.size(), steps + 2, "one step per move");
    assert.equal(undo.peek().label, "Move “Second” to “Work”");
    await undo.undo();
    await undo.undo();
    assert.deepEqual(structuredClone(storage.getAllTodos()), before);
});

test("moving into the group the item is already in, to an unknown group, or an unknown item changes nothing", async () => {
    const { storage, todos, make, inbox } = await openTab();
    const a = await make("A", inbox.id);
    const writes = storage.stats.writes;
    assert.deepEqual(await todos.moveToGroup(a, inbox.id), { ok: true, moved: [], groupId: inbox.id });
    assert.deepEqual(await todos.moveToGroup(a, "00000000-0000-4000-8000-000000000000"), { ok: false, reason: "groupNotFound" });
    assert.deepEqual(await todos.moveToGroup("00000000-0000-4000-8000-000000000000", inbox.id), { ok: false, reason: "notFound" });
    assert.equal(storage.stats.writes, writes);
});

test("moving announces todo:moved with the moved ids", async () => {
    const { todos, make, inbox, work, events } = await openTab();
    const a = await make("A", inbox.id);
    const seen = [];
    events.on(EVENTS.TODO_MOVED, (detail) => seen.push(detail));
    await todos.moveToGroup(a, work.id);
    assert.deepEqual(seen, [{ ids: [a], groupId: work.id }]);
});

if (!isBrowser) {
    test.skip("the Group field and the move toast", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEditor } = await import("../../app/components/todo-editor.js");
    const { createMoveFlow } = await import("../../app/components/move-flow.js");
    const { createItemList } = await import("../../app/components/item-list.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createNotifier } = await import("../../app/components/toast.js");

    async function mount() {
        const tab = await openTab();
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><main id="ws"></main><section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const announced = [];
        const base = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const notifier = { ...base, announce: (text, options) => { announced.push(text); base.announce(text, options); } };
        const activeView = createActiveView({ storage: tab.storage, settings: tab.settings, events: tab.events });
        const list = createItemList({ host: q("#ws"), todos: tab.todos, storage: tab.storage, events: tab.events, source: () => tab.todos.list().filter((t) => activeView.groupId() === null || t.groupId === activeView.groupId()) });
        let moveFlow = null;
        const editor = createEditor({ host: q("#ed"), appBody: q("#app-body"), todos: tab.todos, settings: tab.settings, events: tab.events, groups: tab.groups, onMove: (id, groupId) => moveFlow.run(id, groupId) });
        moveFlow = createMoveFlow({ todos: tab.todos, groups: tab.groups, storage: tab.storage, list, editor, notifier, undo: tab.undo, events: tab.events, activeView });
        const open = async (id) => { tab.events.emit(EVENTS.TODO_SELECTED, { id }); await sleep(30); };
        return { ...tab, root, q, notifier, announced, activeView, list, editor, open, cleanup: () => { editor.destroy(); root.remove(); } };
    }

    test("AC-17: the Group field lists the groups, changes the group with the toast [Show in group] [Undo], and follows renames", async () => {
        const m = await mount();
        try {
            const a = await m.make("Movable", m.inbox.id);
            await m.open(a);
            const select = m.q("#editor-group");
            assert.deepEqual([...select.options].map((o) => o.textContent), ["Inbox", "Work"]);
            assert.equal(select.value, m.inbox.id);

            select.value = m.work.id;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            await sleep(100);
            assert.equal(m.storage.getTodo(a).groupId, m.work.id);
            assert.equal(m.q("#editor-group").value, m.work.id, "the editor shows the new group");
            assert.equal(document.activeElement.id, "editor-group", "the focus stays in the field");
            const toast = m.q(".toast");
            assert.equal(toast.querySelector(".toast-text").textContent, "Moved 1 item to “Work”");
            assert.deepEqual([...toast.querySelectorAll("button.toast-action")].map((b) => b.textContent), ["Show in group", "Undo"]);
            assert.ok(m.announced.includes("Moved 1 item to “Work”"));

            [...m.q(".toast").querySelectorAll("button.toast-action")].find((b) => b.textContent === "Undo").click();
            await sleep(100);
            assert.equal(m.storage.getTodo(a).groupId, m.inbox.id, "Undo moves it back");
            assert.equal(m.q("#editor-group").value, m.inbox.id, "and the editor follows");

            await m.groups.rename(m.work.id, "Projects");
            assert.deepEqual([...m.q("#editor-group").options].map((o) => o.textContent), ["Inbox", "Projects"], "the field follows renames");
        } finally { m.cleanup(); }
    });

    test("AC-77: [Show in group] switches to the target group and selects the moved item", async () => {
        const m = await mount();
        try {
            const a = await m.make("Movable", m.inbox.id);
            await m.open(a);
            m.q("#editor-group").value = m.work.id;
            m.q("#editor-group").dispatchEvent(new Event("change", { bubbles: true }));
            await sleep(100);
            assert.equal(m.activeView.groupId(), m.inbox.id);
            [...m.q(".toast").querySelectorAll("button.toast-action")].find((b) => b.textContent === "Show in group").click();
            await sleep(60);
            assert.equal(m.activeView.groupId(), m.work.id);
            assert.equal(m.root.querySelectorAll(".item-row").length, 1);
        } finally { m.cleanup(); }
    });

    test("AC-47: for a subitem the Group field is disabled with the reason; the parent's move is a normal move of the subtree", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent", m.inbox.id);
            const kid = await m.make("Kid", m.inbox.id, parent);
            await m.open(kid);
            assert.equal(m.q("#editor-group").disabled, true);
            assert.equal(m.q("#editor-group-hint").textContent, "A subitem cannot be moved to another group on its own. Detach it from its parent first.");
            await m.open(parent);
            assert.equal(m.q("#editor-group").disabled, false);
            m.q("#editor-group").value = m.work.id;
            m.q("#editor-group").dispatchEvent(new Event("change", { bubbles: true }));
            await sleep(100);
            assert.equal(m.q(".toast-text").textContent, "Moved 2 items to “Work”");
            assert.equal(m.storage.getTodo(kid).groupId, m.work.id);
        } finally { m.cleanup(); }
    });

    test("AC-69: an unsaved edit is saved before the move", async () => {
        const m = await mount();
        try {
            const a = await m.make("Edited", m.inbox.id);
            await m.open(a);
            m.q("#editor-title").value = "Edited title";
            m.q("#editor-title").dispatchEvent(new Event("input", { bubbles: true }));
            m.q("#editor-group").value = m.work.id;
            m.q("#editor-group").dispatchEvent(new Event("change", { bubbles: true }));
            await sleep(120);
            const stored = m.storage.getTodo(a);
            assert.deepEqual([stored.title, stored.groupId], ["Edited title", m.work.id]);
        } finally { m.cleanup(); }
    });
}
