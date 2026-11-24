// UndoManager (AC-42 engine part) and the header undo controls (DOM part, Edge only).
import { assert, isBrowser, messages, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { addLink, deleteItem, setParent, setState } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { bindUndoControls, isTypingTarget } from "../../app/components/undo-controls.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("Undo");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SEED_TIME = "2026-11-24T09:00:00.000Z";
const CLOCK_START = Date.parse("2026-11-24T10:00:00.000Z");

async function openTab(adapter) {
    let tick = 0;
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events, now: () => new Date(CLOCK_START + 1000 * tick++).toISOString() });
    await storage.load();
    const undo = new UndoManager(storage, { events });
    const performed = [];
    events.on(EVENTS.UNDO_PERFORMED, (detail) => performed.push(detail));
    return { storage, undo, events, performed };
}

// Runs one user action as a transaction with a label.
const act = (storage, label, fn) => storage.transaction(fn, { label });
const edit = (storage, id, patch, label = `edit ${id.slice(0, 4)}`) => act(storage, label, (tx) => { tx.putTodo({ ...tx.getTodo(id), ...patch }); });
const snapshotOf = (storage) => structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() });

async function seed(storage, count = 3) {
    const group = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: SEED_TIME });
    const items = Array.from({ length: count }, (_, i) => createTodo({ groupId: group.id, title: `Item ${i + 1}`, sortOrder: (i + 1) * 1024 }, { now: SEED_TIME }));
    await storage.transaction((tx) => { tx.putGroup(group); for (const t of items) tx.putTodo(t); }, { label: "seed", undo: false });
    return { group, items };
}

test("AC-42: create, edit and delete are each undone exactly, one step at a time", async () => {
    const { storage, undo, performed } = await openTab(new MemoryStorageAdapter());
    const { group, items } = await seed(storage, 1);
    const baseline = snapshotOf(storage);
    assert.equal(undo.size(), 0);

    const created = createTodo({ groupId: group.id, title: "Created", sortOrder: 2048 });
    await act(storage, "create 'Created'", (tx) => tx.putTodo(created));
    assert.equal(undo.size(), 1);
    assert.deepEqual(undo.peek().label, "create 'Created'");
    assert.deepEqual(await undo.undo(), { ok: true, count: 1, labels: ["create 'Created'"], touched: { todos: [created.id], groups: [] } });
    assert.deepEqual(snapshotOf(storage), baseline, "creating is undone: the item is gone");
    assert.equal(undo.size(), 0);

    await edit(storage, items[0].id, { title: "Edited", comments: "new text" }, "edit 'Item 1'");
    assert.equal(storage.getTodo(items[0].id).title, "Edited");
    await undo.undo();
    assert.deepEqual(snapshotOf(storage), baseline, "editing is undone, including modifiedAt");

    await act(storage, "delete 'Item 1'", (tx) => tx.deleteTodo(items[0].id));
    assert.equal(storage.getTodo(items[0].id), null);
    await undo.undo();
    assert.deepEqual(snapshotOf(storage), baseline, "deleting is undone");
    assert.equal(performed.length, 3);
    assert.deepEqual(performed[2].labels, ["delete 'Item 1'"]);
    assert.deepEqual(performed[2].touched.todos, [items[0].id]);
});

test("one step per action; the history is in storage and has no redo", async () => {
    const adapter = new MemoryStorageAdapter();
    const { storage, undo } = await openTab(adapter);
    const { items } = await seed(storage);
    for (const [i, item] of items.entries()) await edit(storage, item.id, { comments: `c${i}` }, `step ${i + 1}`);
    assert.deepEqual(undo.list().map((e) => e.label), ["step 3", "step 2", "step 1"], "newest first");
    assert.deepEqual(adapter.snapshot().undoHistory.map((e) => e.label), ["step 1", "step 2", "step 3"], "stored oldest first");
    assert.equal(undo.stepsFor(undo.list()[0].id), 1);
    assert.equal(undo.stepsFor(undo.list()[2].id), 3);
    assert.equal(undo.stepsFor("nope"), 0);
    await undo.undo();
    assert.equal(undo.size(), 2);
    await edit(storage, items[0].id, { comments: "after undo" }, "new action");
    assert.deepEqual(undo.list().map((e) => e.label), ["new action", "step 2", "step 1"], "undone steps are gone for good");
    // a reopened application sees the same history
    const again = await openTab(adapter);
    assert.deepEqual(again.undo.list().map((e) => e.label), ["new action", "step 2", "step 1"]);
});

test("choosing an older step undoes every newer step first, never a middle step", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const { group, items } = await seed(storage, 2);
    const base = snapshotOf(storage);
    const extra = createTodo({ groupId: group.id, title: "Extra", sortOrder: 4096 });
    await act(storage, "A: create extra", (tx) => tx.putTodo(extra));
    const afterA = snapshotOf(storage);
    await edit(storage, items[0].id, { title: "B title" }, "B: rename");
    await edit(storage, items[0].id, { comments: "C text" }, "C: comment");
    await edit(storage, extra.id, { title: "D title" }, "D: rename extra");
    await act(storage, "E: delete item 2", (tx) => tx.deleteTodo(items[1].id));
    const [E, D, C, B, A] = undo.list();

    assert.equal(undo.stepsFor(C.id), 3, "C, D and E");
    const outcome = await undo.undo(C.id);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.count, 3);
    assert.deepEqual(outcome.labels, [E.label, D.label, C.label], "newest first");
    assert.deepEqual(undo.list().map((e) => e.id), [B.id, A.id]);
    assert.equal(storage.getTodo(items[0].id).title, "B title", "B was kept");
    assert.equal(storage.getTodo(items[0].id).comments, "", "C is undone");
    assert.equal(storage.getTodo(extra.id).title, "Extra", "D is undone");
    assert.ok(storage.getTodo(items[1].id), "E is undone: the deleted item is back");

    // all the way down: A undone with everything newer is the baseline again
    await undo.undo(A.id);
    assert.deepEqual(snapshotOf(storage), base);
    assert.equal(undo.size(), 0);
    assert.deepEqual(afterA.todos[extra.id].title, "Extra");
});

test("a record created in one step and changed in a later one disappears when the older step is undone", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const { group } = await seed(storage, 1);
    const base = snapshotOf(storage);
    const t = createTodo({ groupId: group.id, title: "Short-lived", sortOrder: 2048 });
    await act(storage, "create", (tx) => tx.putTodo(t));
    await edit(storage, t.id, { title: "Renamed" }, "rename");
    await act(storage, "delete", (tx) => tx.deleteTodo(t.id));
    await act(storage, "recreate", (tx) => tx.putTodo({ ...t, title: "Back again" }));
    await undo.undo(undo.list()[3].id);
    assert.deepEqual(snapshotOf(storage), base);
});

test("undo restores relationships: deleting an item with links and children is one step and comes back exactly", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const { items } = await seed(storage, 4);
    const [a, b, c, d] = items.map((t) => t.id);
    await act(storage, "build", (tx) => {
        const todos = tx.workingTodos();
        for (const r of [setParent(todos, b, a), setParent(todos, c, b), addLink(todos, a, d), addLink(todos, c, d)]) for (const id of r.changed) tx.putTodo(todos[id]);
    });
    const before = snapshotOf(storage);
    await act(storage, "delete 'Item 1'", (tx) => {
        const todos = tx.workingTodos();
        const r = deleteItem(todos, a, { children: "detach" });
        for (const id of r.removed) tx.deleteTodo(id);
        for (const id of r.changed) tx.putTodo(todos[id]);
    });
    assert.equal(storage.getTodo(a), null);
    assert.equal(storage.getTodo(b).parentId, null);
    assert.deepEqual(storage.getTodo(d).linkedItemIds, [c], "the link to the deleted item was scrubbed");
    assert.equal((await undo.undo()).ok, true);
    assert.deepEqual(snapshotOf(storage), before, "item, parent link of its child and the scrubbed links are all back");
    assert.deepEqual([...storage.getTodo(d).linkedItemIds].sort(), [a, c].sort());
});

test("a Done cascade and its revert are single undo steps", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const { items } = await seed(storage, 3);
    const [p, c1, c2] = items.map((t) => t.id);
    await act(storage, "build", (tx) => { const todos = tx.workingTodos(); for (const id of [...setParent(todos, c1, p).changed, ...setParent(todos, c2, p).changed]) tx.putTodo(todos[id]); });
    const open = snapshotOf(storage);
    const setTo = (state) => act(storage, `set ${state}`, (tx) => { const todos = tx.workingTodos(); for (const id of setState(todos, p, state, "2026-11-24T12:00:00.000Z").changed) tx.putTodo(todos[id]); });
    await setTo("done");
    const done = snapshotOf(storage);
    assert.deepEqual([p, c1, c2].map((id) => storage.getTodo(id).state), ["done", "done", "done"]);
    await setTo("opened");
    assert.equal(storage.getTodo(c1).state, "new");
    await undo.undo();                                                    // the revert
    assert.deepEqual(snapshotOf(storage), done);
    await undo.undo();                                                    // the cascade
    assert.deepEqual(snapshotOf(storage), open);
    assert.equal(storage.getTodo(c1).closedByParentId, null);
});

test("undoing a group deletion moves its items back and restores the group", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const { group, items } = await seed(storage, 2);
    const work = createGroup({ name: "Work", sortOrder: 2048 }, { now: SEED_TIME });
    await act(storage, "new group", (tx) => tx.putGroup(work));
    await act(storage, "move items", (tx) => { for (const t of items) tx.putTodo({ ...tx.getTodo(t.id), groupId: work.id, sortOrder: 1024 + t.sortOrder }); });
    const before = snapshotOf(storage);
    await act(storage, "delete group 'Work'", (tx) => {
        for (const t of items) tx.putTodo({ ...tx.getTodo(t.id), groupId: group.id });
        tx.deleteGroup(work.id);
    });
    assert.equal(storage.getGroup(work.id), null);
    assert.equal(storage.getTodo(items[0].id).groupId, group.id);
    const outcome = await undo.undo();
    assert.equal(outcome.ok, true);
    assert.deepEqual(outcome.touched.groups, [work.id]);
    assert.deepEqual(snapshotOf(storage), before);
    assert.equal(storage.getTodo(items[0].id).groupId, work.id);
});

test("settings changes are not in the history and undo leaves them alone", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const { items } = await seed(storage, 1);
    await edit(storage, items[0].id, { title: "Changed" }, "edit");
    await storage.transaction((tx) => tx.setSetting("theme", "dark"), { label: "settings" });
    assert.equal(undo.size(), 1);
    await undo.undo();
    assert.equal(storage.getSettings().theme, "dark");
    assert.equal(storage.getTodo(items[0].id).title, "Item 1");
});

test("undoLevels bounds the history", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const { items } = await seed(storage, 1);
    await storage.transaction((tx) => tx.setSetting("undoLevels", 2), { label: "settings" });
    for (const n of [1, 2, 3, 4]) await edit(storage, items[0].id, { comments: `v${n}` }, `v${n}`);
    assert.deepEqual(undo.list().map((e) => e.label), ["v4", "v3"]);
    await undo.undo(undo.list()[1].id);
    assert.equal(storage.getTodo(items[0].id).comments, "v2", "the oldest kept step restores the state before it");
    assert.equal((await undo.undo()).reason, "empty", "older steps were dropped");
});

test("refusals: empty history, unknown step, step that is not the newest (toast button), and nothing changes", async () => {
    const adapter = new MemoryStorageAdapter();
    const { storage, undo } = await openTab(adapter);
    assert.deepEqual(await undo.undo(), { ok: false, reason: "empty" });
    const { items } = await seed(storage, 1);
    await edit(storage, items[0].id, { comments: "1" }, "one");
    await edit(storage, items[0].id, { comments: "2" }, "two");
    const [two, one] = undo.list();
    const before = adapter.snapshot();
    assert.deepEqual(await undo.undo("no-such-step"), { ok: false, reason: "notFound" });
    assert.deepEqual(await undo.undo(one.id, { onlyIfNewest: true }), { ok: false, reason: "notNewest" });
    assert.deepEqual(adapter.snapshot(), before);
    assert.equal(undo.isNewest(two.id), true);
    assert.equal(undo.isNewest(one.id), false);
    assert.equal((await undo.undo(two.id, { onlyIfNewest: true })).ok, true);
    await undo.clear();
    assert.equal(undo.size(), 0);
});

test("a failed write changes nothing; a step whose restore would break the data is refused", async () => {
    const adapter = new MemoryStorageAdapter();
    const { storage, undo } = await openTab(adapter);
    const { items } = await seed(storage, 1);
    await edit(storage, items[0].id, { title: "Changed" }, "edit");
    const before = adapter.snapshot();
    adapter.failNextWrites(1);
    const failed = await undo.undo();
    assert.deepEqual({ ok: failed.ok, reason: failed.reason }, { ok: false, reason: "failed" });
    assert.deepEqual(adapter.snapshot(), before);
    assert.equal(undo.size(), 1, "the step is still there");
    assert.equal((await undo.undo()).ok, true, "and works on the next try");

    // a stored step that would bring back a TODO of a group that is gone
    const ghost = { ...storage.getTodo(items[0].id), groupId: crypto.randomUUID() };
    await storage.transaction((tx) => tx.setUndoHistory([{ id: "bad", label: "bad step", at: SEED_TIME, todos: { [ghost.id]: ghost }, groups: {} }]), { label: "inject", undo: false });
    const snapshot = adapter.snapshot();
    const refused = await undo.undo();
    assert.deepEqual({ ok: refused.ok, reason: refused.reason }, { ok: false, reason: "validation" });
    assert.deepEqual(adapter.snapshot(), snapshot, "nothing was changed");
});

test("the history is shared by two tabs: undo always follows the real order of changes", async () => {
    const adapter = new MemoryStorageAdapter();
    const tabA = await openTab(adapter);
    const tabB = await openTab(adapter);
    const { items } = await seed(tabA.storage, 2);
    await sleep(20);
    await edit(tabA.storage, items[0].id, { title: "A's change" }, "A edits");
    await sleep(20);
    await edit(tabB.storage, items[1].id, { title: "B's change" }, "B edits");
    await sleep(20);
    assert.deepEqual(tabA.undo.list().map((e) => e.label), ["B edits", "A edits"], "tab A sees B's step");
    const outcome = await tabA.undo.undo();                               // A presses Undo: the newest step is B's
    assert.deepEqual(outcome.labels, ["B edits"]);
    await sleep(20);
    assert.equal(tabB.storage.getTodo(items[1].id).title, "Item 2", "tab B follows without reload");
    assert.deepEqual(tabB.undo.list().map((e) => e.label), ["A edits"]);
    assert.equal(tabA.storage.getTodo(items[0].id).title, "A's change");
    assert.equal(tabB.performed.length, 0, "the event is local to the tab that undid");
});

test("a large step (200 of 1,000 items deleted) is one undo and comes back exactly", async () => {
    const { storage, undo } = await openTab(new MemoryStorageAdapter());
    const group = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: SEED_TIME });
    const items = Array.from({ length: 1000 }, (_, i) => createTodo({ groupId: group.id, title: `Item ${i}`, sortOrder: (i + 1) * 1024 }, { now: SEED_TIME }));
    await storage.transaction((tx) => { tx.putGroup(group); for (const t of items) tx.putTodo(t); }, { label: "seed", undo: false });
    const before = snapshotOf(storage);
    await act(storage, "delete 200", (tx) => { for (const t of items.slice(0, 200)) tx.deleteTodo(t.id); });
    assert.equal(Object.keys(storage.getAllTodos()).length, 800);
    const started = performance.now();
    assert.equal((await undo.undo()).ok, true);
    const ms = performance.now() - started;
    assert.deepEqual(snapshotOf(storage), before);
    assert.ok(ms < 2000, `undo of 200 items took ${Math.round(ms)} ms`);
});

test("undo texts exist in messages.json", () => {
    for (const key of ["undoTooltip", "undoNothing", "undoDone", "undoDoneMany", "undoFailed", "undoGone", "undoHistory", "undoUnnamed", "undoThisStep",
        "undoNewerStepsOne", "undoNewerStepsOther", "undoTrimConfirmOne", "undoTrimConfirmOther"]) assert.ok(messages[key], key);
});

// ---------------------------------------------------------------- the header controls (DOM)

if (!isBrowser) {
    test.skip("undo controls: button, tooltip, history menu, Ctrl+Z", "needs a DOM; runs on the test pages in Edge");
} else {
    function mountControls() {
        const root = document.createElement("div");
        const undoButton = Object.assign(document.createElement("button"), { type: "button", id: "u-undo" });
        const historyButton = Object.assign(document.createElement("button"), { type: "button", id: "u-history" });
        historyButton.setAttribute("aria-haspopup", "menu");
        historyButton.setAttribute("aria-expanded", "false");
        const menu = document.createElement("div");
        menu.setAttribute("role", "menu");
        menu.hidden = true;
        const field = document.createElement("input");
        root.append(undoButton, historyButton, menu, field);
        document.body.append(root);
        return { root, undoButton, historyButton, menu, field };
    }
    async function setup() {
        const ui = mountControls();
        const tab = await openTab(new MemoryStorageAdapter());
        const { items } = await seed(tab.storage, 2);
        const said = [];
        const state = { dialogOpen: false };
        const controls = bindUndoControls({ elements: ui, undo: tab.undo, storage: tab.storage, events: tab.events, announce: (text, o) => said.push({ text, ...o }), isDialogOpen: () => state.dialogOpen });
        const press = (target, init) => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
        return { ...ui, ...tab, items, said, state, controls, press, cleanup: () => { controls.destroy(); ui.root.remove(); } };
    }

    test("the Undo button follows the history, names the action, and undoes the newest step", async () => {
        const c = await setup();
        assert.equal(c.undoButton.disabled, true);
        assert.equal(c.historyButton.disabled, true);
        assert.equal(c.undoButton.title, messages.undoNothing.message);
        await edit(c.storage, c.items[0].id, { title: "X" }, "rename '<img src=x onerror=alert(1)>'");
        assert.equal(c.undoButton.disabled, false, "enabled after an action, without any manual refresh");
        assert.equal(c.undoButton.title, "Undo: rename '<img src=x onerror=alert(1)>'");
        assert.equal(c.undoButton.getAttribute("aria-label"), c.undoButton.title);
        c.undoButton.click();
        await sleep(20);
        assert.equal(c.storage.getTodo(c.items[0].id).title, "Item 1");
        assert.equal(c.undoButton.disabled, true);
        assert.deepEqual(c.said.map((s) => s.text), ["Undone: rename '<img src=x onerror=alert(1)>'"]);
        assert.equal(c.root.querySelectorAll("img").length, 0, "labels are text");
        c.cleanup();
    });

    test("the history menu lists steps newest first, says how many steps a choice undoes, and works from the keyboard", async () => {
        const c = await setup();
        for (const n of [1, 2, 3]) await edit(c.storage, c.items[0].id, { comments: `v${n}` }, `step ${n}`);
        c.historyButton.click();
        assert.equal(c.menu.hidden, false);
        assert.equal(c.historyButton.getAttribute("aria-expanded"), "true");
        const items = [...c.menu.querySelectorAll("[role=menuitem]")];
        assert.deepEqual(items.map((i) => i.firstChild.textContent), ["step 3", "step 2", "step 1"]);
        assert.deepEqual(items.map((i) => i.querySelector(".undo-more").textContent), ["Undoes this step", "Also undoes 1 newer step", "Also undoes 2 newer steps"]);
        assert.equal(document.activeElement, items[0], "focus goes to the first entry");
        c.press(items[0], { key: "ArrowDown" });
        assert.equal(document.activeElement, items[1]);
        c.press(items[1], { key: "End" });
        assert.equal(document.activeElement, items[2]);
        c.press(items[2], { key: "ArrowDown" });
        assert.equal(document.activeElement, items[0], "wraps around");
        c.press(items[0], { key: "Escape" });
        assert.equal(c.menu.hidden, true);
        assert.equal(document.activeElement, c.historyButton, "Esc closes and returns focus to the button");

        c.press(c.historyButton, { key: "ArrowDown" });
        assert.equal(c.menu.hidden, false, "Down opens the menu");
        [...c.menu.querySelectorAll("[role=menuitem]")][1].click();                // step 2 = also undoes step 3
        await sleep(20);
        assert.equal(c.storage.getTodo(c.items[0].id).comments, "v1");
        assert.equal(c.menu.hidden, true);
        assert.deepEqual(c.said.at(-1).text, "Undid 2 steps");
        assert.deepEqual(c.undo.list().map((e) => e.label), ["step 1"]);
        c.cleanup();
    });

    test("Ctrl+Z works outside text fields only, never in a dialog, never with Shift, and a click outside closes the menu", async () => {
        const c = await setup();
        await edit(c.storage, c.items[0].id, { title: "One" }, "one");
        await edit(c.storage, c.items[0].id, { title: "Two" }, "two");

        c.field.focus();
        assert.equal(isTypingTarget(document.activeElement), true);
        c.press(c.field, { key: "z", ctrlKey: true });
        await sleep(20);
        assert.equal(c.undo.size(), 2, "focus in a text field: the field keeps its own undo");

        document.activeElement.blur();
        c.state.dialogOpen = true;
        c.press(document.body, { key: "z", ctrlKey: true });
        await sleep(20);
        assert.equal(c.undo.size(), 2, "a dialog is open");
        c.state.dialogOpen = false;

        c.press(document.body, { key: "z", ctrlKey: true, shiftKey: true });
        c.press(document.body, { key: "y", ctrlKey: true });
        await sleep(20);
        assert.equal(c.undo.size(), 2, "redo shortcuts do nothing in 1.0");

        const event = new KeyboardEvent("keydown", { key: "Z", ctrlKey: true, bubbles: true, cancelable: true });
        document.body.dispatchEvent(event);
        await sleep(20);
        assert.equal(event.defaultPrevented, true);
        assert.equal(c.undo.size(), 1);
        c.press(document.body, { key: "z", metaKey: true });
        await sleep(20);
        assert.equal(c.undo.size(), 0);
        c.press(document.body, { key: "z", ctrlKey: true });                  // nothing left: no error
        await sleep(10);

        await edit(c.storage, c.items[1].id, { title: "Again" }, "again");
        c.historyButton.click();
        assert.equal(c.menu.hidden, false);
        document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        assert.equal(c.menu.hidden, true, "a click outside closes the menu");
        c.cleanup();
    });

    test("a step undone or added in another tab updates the button and menu", async () => {
        const adapter = new MemoryStorageAdapter();
        const ui = mountControls();
        const a = await openTab(adapter);
        const { items } = await seed(a.storage, 1);
        const controls = bindUndoControls({ elements: ui, undo: a.undo, storage: a.storage, events: a.events });
        const b = await openTab(adapter);
        await edit(b.storage, items[0].id, { title: "From B" }, "B edits");
        await sleep(30);
        assert.equal(ui.undoButton.disabled, false, "tab A learned about B's step");
        assert.equal(ui.undoButton.title, "Undo: B edits");
        await b.undo.undo();
        await sleep(30);
        assert.equal(ui.undoButton.disabled, true);
        controls.destroy();
        ui.root.remove();
    });

    test("destroy removes every listener", async () => {
        const c = await setup();
        await edit(c.storage, c.items[0].id, { title: "X" }, "x");
        c.controls.destroy();
        c.press(document.body, { key: "z", ctrlKey: true });
        c.undoButton.click();
        await sleep(20);
        assert.equal(c.undo.size(), 1, "nothing reacts any more");
        c.root.remove();
    });
}
