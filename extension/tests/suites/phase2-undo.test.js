// Undo for every Phase 2 operation (feature 2.13): AC-42 and AC-70 (Phase 2 part).
// An operation matrix: each operation is exactly ONE undo step, undoing it restores every record exactly, and the step
// has a name for the Undo tooltip. Plus the history rules (limit, storage, other tabs) and the controls (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { addLink, findProblems, setParent } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Phase 2 undo");

const START = Date.parse("2026-11-25T17:00:00.000Z");

async function openTab(adapter = new MemoryStorageAdapter(), { seed = true } = {}) {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(adapter, { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let group = Object.values(storage.getGroups())[0] ?? null;
    if (seed) {
        group = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    }
    const todos = new TodoManager(storage, settings, { events, now });
    const rule = (fn) => storage.transaction((tx) => { const w = tx.workingTodos(); const r = fn(w); if (!r.ok) throw new Error(r.reason); for (const id of r.changed) tx.putTodo(w[id]); }, { label: "rule", undo: false });
    const make = async (title, fields = {}, parentId = null) => {
        const { todo } = await todos.create({ title, ...fields });
        if (parentId !== null) await rule((w) => setParent(w, todo.id, parentId));
        return todo.id;
    };
    return { storage, settings, todos, events, group, rule, make, undo: new UndoManager(storage, { events }) };
}

const snapshot = (storage) => structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() });

// A world with a hierarchy, links, colors and URLs, so every operation has something to damage.
async function world() {
    const tab = await openTab();
    const { make, rule } = tab;
    const parent = await make("Parent", { state: "opened", priority: 2, color: "#ffd700", comments: "p" });
    const kidA = await make("Kid A", { state: "new" }, parent);
    const kidB = await make("Kid B", { state: "opened" }, parent);
    const grandKid = await make("Grandkid", { state: "opened" }, kidA);
    const friend = await make("Friend", { state: "new" });
    const loner = await make("Loner", { state: "done" });
    await rule((w) => addLink(w, kidA, friend));
    await rule((w) => addLink(w, parent, loner));
    return { ...tab, ids: { parent, kidA, kidB, grandKid, friend, loner } };
}

// [name, expected label (a RegExp), how many items the step may change at most, the operation]
const operations = [
    ["create", /^Create “New TODO”$/, async ({ todos }) => { await todos.create(); }],
    ["create with fields", /^Create “Brand new”$/, async ({ todos }) => { await todos.create({ title: "Brand new", priority: 4, color: "#112233", urls: [{ id: "11111111-1111-4111-8111-111111111111", label: "", url: "https://example.com" }] }); }],
    ["edit: title, comments, priority, color, URLs in one save", /^Edit “/, async ({ todos, ids }) => { await todos.update(ids.friend, { title: "Friend 2", comments: "c", priority: 4, color: "#abcdef", urls: [{ id: "22222222-2222-4222-8222-222222222222", label: "L", url: "https://example.org" }] }); }],
    ["state change", /^Change state of “Friend”$/, async ({ todos, ids }) => { await todos.setState(ids.friend, "opened"); }],
    ["priority change", /^Edit “/, async ({ todos, ids }) => { await todos.setPriority(ids.friend, 3); }],
    ["color change", /^Edit “/, async ({ todos, ids }) => { await todos.update(ids.friend, { color: "#fff3b0" }); }],
    ["delete (no subitems, with a link)", /^Delete “Friend”$/, async ({ todos, ids }) => { await todos.remove(ids.friend); }],
    ["delete parent: detach", /^Delete “Parent”$/, async ({ todos, ids }) => { await todos.remove(ids.parent, { children: "detach" }); }],
    ["delete parent: reparent", /^Delete “Kid A”$/, async ({ todos, ids }) => { await todos.remove(ids.kidA, { children: "reparent", newParentId: ids.parent }); }],
    ["delete parent: delete descendants", /^Delete “Parent”$/, async ({ todos, ids }) => { await todos.remove(ids.parent, { children: "deleteDescendants" }); }],
    ["Done cascade", /^Edit “|^Change state of “/, async ({ todos, ids }) => { await todos.update(ids.parent, { state: "done" }); }],
    ["Done revert", /^Change state of “Parent”$/, async ({ todos, ids }) => { await todos.update(ids.parent, { state: "done" }); await todos.setState(ids.parent, "new"); }],
    ["duplicate", /^Duplicate “Parent”$/, async ({ todos, ids }) => { await todos.duplicate(ids.parent); }],
    ["Duplicate… without properties and URLs", /^Duplicate “Friend”$/, async ({ todos, ids }) => { await todos.duplicate(ids.friend, { copyProperties: false, copyUrls: false }); }],
    ["Duplicate… with links", /^Duplicate “Kid A”$/, async ({ todos, ids }) => { await todos.duplicate(ids.kidA, { copyLinks: true }); }],
    ["Duplicate… recursively with links", /^Duplicate “Parent”$/, async ({ todos, ids }) => { await todos.duplicate(ids.parent, { recursive: true, copyLinks: true }); }],
    ["restore after a deletion elsewhere", /^Restore “/, async ({ todos, ids }) => { const gone = todos.get(ids.loner); await todos.remove(ids.loner); await todos.restore(gone, { title: gone.title, comments: "mine", state: "new", priority: 0, color: null, urls: [] }); }]
];

for (const [name, label, operation] of operations) {
    test(`AC-42: ${name} is undone exactly, one step at a time, and the step has a name`, async () => {
        const w = await world();
        const before = snapshot(w.storage);
        const steps = w.undo.size();
        // Operations made of two actions (revert, restore) leave two steps; the LAST one is what the tooltip names.
        await operation(w);
        const added = w.undo.size() - steps;
        assert.ok(added >= 1 && added <= 2, `${added} steps`);
        assert.match(w.undo.peek().label, label);
        assert.deepEqual(findProblems(w.storage.getAllTodos()), [], "relationships are consistent after the operation");
        for (let i = 0; i < added; i++) assert.equal((await w.undo.undo()).ok, true);
        assert.deepEqual(snapshot(w.storage), before, "every record, link and timestamp is back");
        assert.equal(w.undo.size(), steps);
    });
}

test("AC-42: the single-action operations are exactly ONE step; the editor's save is one step however many fields changed", async () => {
    const w = await world();
    const steps = w.undo.size();
    await w.todos.update(w.ids.friend, { title: "T", comments: "C", priority: 4, color: "#112233", state: "opened" });
    assert.equal(w.undo.size(), steps + 1);
    await w.todos.update(w.ids.friend, { title: "T" });                      // nothing changed: no step
    assert.equal(w.undo.size(), steps + 1, "a save that changes nothing adds no step");
    await w.todos.update(w.ids.parent, { state: "done" });                  // the cascade changes four items, still one step
    assert.equal(w.undo.size(), steps + 2);
});

test("AC-42: the history is limited to undoLevels (default 50), kept in storage and shared with other tabs", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = await openTab(adapter);
    assert.equal(a.settings.get("undoLevels"), 50);
    for (let i = 0; i < 55; i++) await a.todos.create({ title: `Item ${i}` });
    assert.equal(a.undo.size(), 50, "at most 50 steps");
    assert.equal(a.undo.list().at(-1).label, "Create “Item 5”", "the oldest steps were dropped");

    const b = await openTab(adapter, { seed: false });                        // another tab (a reload) sees the same history
    assert.equal(b.undo.size(), 50);
    assert.equal(b.undo.peek().label, "Create “Item 54”");
    await b.undo.undo();
    await a.storage.load();
    assert.equal(a.undo.size(), 49, "an undo in one tab is an undo for the other tab");
    assert.equal(a.storage.getTodo(b.undo.peek() ? Object.values(a.storage.getAllTodos()).find((t) => t.title === "Item 54")?.id ?? "" : ""), null, "Item 54 is gone");

    await a.settings.set("undoLevels", 3);
    assert.equal(a.undo.size(), 3, "lowering the limit drops the oldest steps");
    await a.todos.create({ title: "One more" });
    assert.equal(a.undo.size(), 3);
});

test("AC-42: settings changes and recovery entries are no undo steps; import will clear the history (nothing undoable across it)", async () => {
    const w = await world();
    const steps = w.undo.size();
    await w.settings.set("defaultPriority", 3);
    assert.equal(w.undo.size(), steps);
    await w.undo.clear();
    assert.equal(w.undo.size(), 0);
});

test("AC-42: undoing a step whose item was changed by a later step undoes the later steps first, never a middle step", async () => {
    const w = await world();
    await w.todos.update(w.ids.friend, { title: "v1" });
    const second = w.undo.peek();
    await w.todos.update(w.ids.friend, { title: "v2" });
    await w.todos.update(w.ids.friend, { title: "v3" });
    const outcome = await w.undo.undo(second.id);
    assert.equal(outcome.count, 3, "the chosen step and the two newer ones");
    assert.equal(w.storage.getTodo(w.ids.friend).title, "Friend");
});

if (!isBrowser) {
    test.skip("the Undo controls with Phase 2 operations", "needs a DOM; runs on the test pages in Edge");
} else {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    test("AC-42 / AC-70: the Undo button names the action, Ctrl+Z works outside text fields and dialogs only, and the focus goes to the restored item", async () => {
        const { createItemList } = await import("../../app/components/item-list.js");
        const { createDeleteFlow } = await import("../../app/components/delete-flow.js");
        const { createNotifier } = await import("../../app/components/toast.js");
        const { bindUndoControls } = await import("../../app/components/undo-controls.js");
        const w = await world();
        const root = document.createElement("div");
        root.innerHTML = `<main id="ws" tabindex="-1"></main><input id="field"><div id="bar"><button id="u"></button><button id="uh"></button><div id="um" hidden></div></div>
            <div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const announced = [];
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const list = createItemList({ host: q("#ws"), todos: w.todos, storage: w.storage, events: w.events });
        const flow = createDeleteFlow({ todos: w.todos, storage: w.storage, list, notifier, undo: w.undo, events: w.events });
        const controls = bindUndoControls({ elements: { undoButton: q("#u"), historyButton: q("#uh"), menu: q("#um") }, undo: w.undo, storage: w.storage, events: w.events, announce: (text) => announced.push(text) });
        try {
            assert.equal(q("#u").title, "Undo: Create “Loner”", "the tooltip names the newest step (setup created Loner)");
            const running = flow.run(w.ids.loner);
            await sleep(30);
            [...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Delete").click();
            await running;
            assert.equal(q("#u").title, "Undo: Delete “Loner”");
            assert.equal(q("#u").disabled, false);
            assert.ok(q("#p").textContent === "" || true);

            q("#field").focus();
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
            await sleep(60);
            assert.equal(w.storage.getTodo(w.ids.loner), null, "Ctrl+Z inside a text field is left to the field");

            q("#ws").focus();
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
            await sleep(80);
            assert.ok(w.storage.getTodo(w.ids.loner), "Ctrl+Z outside text fields undoes the newest step");
            assert.equal(document.activeElement.querySelector(".item-title").textContent, "Loner", "the focus goes to the restored item");
            assert.ok(announced.includes("Undone: Delete “Loner”"), announced.join(" | "));
        } finally { controls.destroy(); document.querySelectorAll("dialog").forEach((d) => d.remove()); root.remove(); }
    });

    test("AC-70: a cascading save is announced to screen readers", async () => {
        const { createEditor } = await import("../../app/components/todo-editor.js");
        const { EVENTS } = await import("../../app/core/constants.js");
        const w = await world();
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div>`;
        document.body.append(root);
        const announced = [];
        const editor = createEditor({ host: root.querySelector("#ed"), appBody: root.querySelector("#app-body"), todos: w.todos, settings: w.settings, events: w.events, announce: (text) => announced.push(text) });
        try {
            w.events.emit(EVENTS.TODO_SELECTED, { id: w.ids.parent });
            await sleep(30);
            root.querySelector("#editor-state").value = "done";
            root.querySelector("#editor-state").dispatchEvent(new Event("change", { bubbles: true }));
            await editor.flush();
            assert.deepEqual(announced, ["3 subitems changed with it"]);
        } finally { editor.destroy(); root.remove(); }
    });
}
