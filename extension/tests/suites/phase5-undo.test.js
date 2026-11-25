// Undo for the Phase 5 operations (feature 5.7): AC-42 (Phase 5 part) and AC-70. A matrix over every relationship operation (Node), the
// things a refusal must NOT leave in the history, and the toast / history of the editor sections (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { RelationshipManager } from "../../app/managers/relationship-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { findProblems } from "../../app/core/relationship-rules.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Phase 5 undo");

const START = Date.parse("2026-11-26T10:00:00.000Z");

async function openTab() {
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
    const undo = new UndoManager(storage, { events });
    const make = async (title, groupId = home.id) => (await todos.create({ title, groupId })).todo;
    return { events, storage, todos, rel, undo, home, work, make };
}
const snapshot = (storage) => JSON.stringify(Object.values(storage.getAllTodos()).map((x) => ({ ...x })).sort((a, b) => a.id.localeCompare(b.id)));
const labels = (storage) => storage.getUndoHistory().map((entry) => entry.label);

// Every Phase 5 operation: [name, prepare(tab) -> context, run(tab, context), expected history label].
const OPERATIONS = [
    ["create subitem", async (t) => ({ parent: await t.make("Parent") }), (t, c) => t.rel.createSubitem(c.parent.id, { title: "Child" }), "Create “Child”"],
    ["attach existing item as subitem", async (t) => ({ parent: await t.make("Parent"), kid: await t.make("Kid") }), (t, c) => t.rel.attach(c.kid.id, c.parent.id), "Attach “Kid” as subitem"],
    ["set parent", async (t) => ({ parent: await t.make("Parent"), kid: await t.make("Kid") }), (t, c) => t.rel.setParent(c.kid.id, c.parent.id), "Set parent of “Kid”"],
    ["reparent", async (t) => { const first = await t.make("First"); const second = await t.make("Second"); const kid = await t.make("Kid"); await t.rel.attach(kid.id, first.id); return { second, kid }; }, (t, c) => t.rel.reparent(c.kid.id, c.second.id), "Move “Kid” under another parent"],
    ["detach", async (t) => { const parent = await t.make("Parent"); const kid = await t.make("Kid"); await t.rel.attach(kid.id, parent.id); return { kid }; }, (t, c) => t.rel.detach(c.kid.id), "Detach “Kid”"],
    ["add link", async (t) => ({ a: await t.make("Alpha"), b: await t.make("Beta", t.work.id) }), (t, c) => t.rel.addLink(c.a.id, c.b.id), "Link “Alpha” and “Beta”"],
    ["remove link", async (t) => { const a = await t.make("Alpha"); const b = await t.make("Beta"); await t.rel.addLink(a.id, b.id); return { a, b }; }, (t, c) => t.rel.removeLink(c.a.id, c.b.id), "Unlink “Alpha” and “Beta”"],
    ["move up / down among siblings", async (t) => ({ one: await t.make("One"), two: await t.make("Two") }), (t, c) => t.todos.moveSibling(c.two.id, -1), "Reorder “Two”"],
    ["delete a parent and move its subitems under another item", async (t) => { const parent = await t.make("Doomed"); const kid = await t.make("Kid"); const target = await t.make("Target"); await t.rel.attach(kid.id, parent.id); return { parent, target }; }, (t, c) => t.todos.remove(c.parent.id, { children: "reparent", newParentId: c.target.id }), "Delete “Doomed”"]
];

for (const [name, prepare, run, expectedLabel] of OPERATIONS) {
    test(`AC-42: ${name}: one history entry with a readable label; one undo restores every item exactly, with valid relationships`, async () => {
        const tab = await openTab();
        const context = await prepare(tab);
        const before = snapshot(tab.storage);
        const entriesBefore = tab.storage.getUndoHistory().length;
        const outcome = await run(tab, context);
        assert.equal(outcome.ok, true, name);
        assert.notEqual(snapshot(tab.storage), before, "the operation changed something");
        assert.equal(tab.storage.getUndoHistory().length, entriesBefore + 1, "exactly one undo step");
        assert.ok(labels(tab.storage).includes(expectedLabel), `the history names it: ${expectedLabel} in ${JSON.stringify(labels(tab.storage))}`);
        assert.equal((await tab.undo.undo()).ok, true);
        assert.equal(snapshot(tab.storage), before, "everything is back as it was (parents, links, order, modifiedAt)");
        assert.deepEqual(findProblems(tab.storage.getAllTodos()), []);
    });
}

test("AC-42: several steps in a row are undone one by one in the reverse order", async () => {
    const tab = await openTab();
    const a = await tab.make("A");
    const b = await tab.make("B");
    const c = await tab.make("C");
    const states = [snapshot(tab.storage)];
    await tab.rel.addLink(a.id, b.id); states.push(snapshot(tab.storage));
    await tab.rel.attach(c.id, a.id); states.push(snapshot(tab.storage));
    await tab.rel.createSubitem(b.id, { title: "D" }); states.push(snapshot(tab.storage));
    for (let i = states.length - 2; i >= 0; i--) {
        assert.equal((await tab.undo.undo()).ok, true);
        assert.equal(snapshot(tab.storage), states[i], `back to step ${i}`);
    }
});

test("a refused operation leaves no history entry and no change (the user is not offered an Undo for nothing)", async () => {
    const tab = await openTab();
    const a = await tab.make("A");
    const b = await tab.make("B", tab.work.id);
    await tab.rel.addLink(a.id, b.id);
    const before = snapshot(tab.storage);
    const entries = tab.storage.getUndoHistory().length;
    for (const refused of [tab.rel.addLink(a.id, b.id), tab.rel.addLink(a.id, a.id), tab.rel.setParent(a.id, a.id), tab.rel.attach(a.id, b.id), tab.rel.removeLink(a.id, "00000000-0000-4000-8000-0000000000aa")]) {
        assert.equal((await refused).ok, false);
    }
    assert.equal(await tab.rel.attach(a.id, null) && (await tab.rel.detach(a.id)).changed, false, "detaching a root item changes nothing");
    assert.equal(tab.storage.getUndoHistory().length, entries);
    assert.equal(snapshot(tab.storage), before);
});

test("undo of a relationship change is refused when a newer step exists only through the toast rule (the toast closes), not by corrupting data", async () => {
    const tab = await openTab();
    const a = await tab.make("A");
    const b = await tab.make("B");
    await tab.rel.addLink(a.id, b.id);
    const linkStep = tab.undo.peek().id;
    await tab.rel.createSubitem(a.id, { title: "Later" });
    const outcome = await tab.undo.undo(linkStep, { onlyIfNewest: true });
    assert.equal(outcome.ok, false, "an older step cannot be undone through a stale toast");
    assert.equal(tab.storage.getTodo(a.id).linkedItemIds.length, 1);
});

if (!isBrowser) {
    test.skip("the toast and the history of the editor sections", "need a DOM; run on the test pages in Edge");
} else {
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { createItemPicker } = await import("../../app/components/item-picker.js");
    const { createEditorRelations } = await import("../../app/components/editor-relations.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    test("AC-70: each editor change announces itself, shows a toast with Undo, and Undo takes it back and says so", async () => {
        const tab = await openTab();
        const root = document.createElement("div");
        root.innerHTML = `<div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div><div id="host"></div>`;
        document.body.append(root);
        try {
            const q = (selector) => root.querySelector(selector);
            const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
            const spoken = [];
            const announce = (text, options) => { spoken.push(text); notifier.announce(text, options); };
            const search = new SearchManager(tab.storage, { events: tab.events });
            const makePicker = (options) => createItemPicker({ storage: tab.storage, search, rel: tab.rel, announce: () => {}, ...options });
            const a = await tab.make("Alpha");
            const b = await tab.make("Beta");
            const view = createEditorRelations({ todo: tab.todos.get(a.id), storage: tab.storage, rel: tab.rel, makePicker, events: tab.events, announce, onOpen: () => {}, notifier: { ...notifier, announce }, undo: tab.undo });
            q("#host").append(view);

            // link through the picker, then undo it from the toast
            const before = snapshot(tab.storage);
            view.querySelector(".rel-link-button").click();
            view.querySelector(".rel-links .picker-input").dispatchEvent(new Event("input", { bubbles: true }));
            view.querySelector(`.rel-links [data-id="${b.id}"]`).click();
            await sleep(60);
            assert.ok(spoken.includes("Linked to “Beta”"));
            const toast = q(".toast");
            assert.ok(toast.querySelector(".toast-text").textContent === "Linked to “Beta”");
            assert.deepEqual(tab.storage.getUndoHistory().map((e) => e.label).slice(-1), ["Link “Alpha” and “Beta”"]);
            [...toast.querySelectorAll("button")].find((button) => button.textContent === "Undo").click();
            await sleep(60);
            assert.equal(snapshot(tab.storage), before, "the link is gone on both sides");
            assert.equal(view.querySelector(".rel-links .rel-empty").textContent, "No linked items", "the section redraws");
            assert.ok(/Link .Alpha. and .Beta./.test(q("#p").textContent), "Undo is announced with the step name");

            // create a subitem; a newer change closes the older toast
            view.querySelector(".rel-create-button").click();
            view.querySelector(".rel-create input").value = "Child";
            view.querySelector(".rel-create").dispatchEvent(new Event("submit", { cancelable: true }));
            await sleep(60);
            assert.equal(q(".toast .toast-text").textContent, "Subitem “Child” created");
            await tab.rel.addLink(a.id, b.id);
            await sleep(30);
            assert.equal(q(".toast:not([data-key=rel-link])")?.querySelector(".toast-text")?.textContent === "Subitem “Child” created", false, "the stale Undo toast closed");
        } finally { root.remove(); }
    });
}
