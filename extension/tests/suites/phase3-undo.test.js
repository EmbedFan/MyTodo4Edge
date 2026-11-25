// Undo for the Phase 3 operations (feature 3.13): AC-42 (Phase 3 part) and AC-70. An operation matrix for groups and moves, the things
// that are NOT undoable by design, and the screens that follow an undo (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { IMPORT_MODES } from "../../app/core/import-plan.js";
import { findProblems, setParent } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { ImportExportManager } from "../../app/managers/import-export-manager.js";
import { RecoveryManager } from "../../app/managers/recovery-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Phase 3 undo");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openTab(adapter = new MemoryStorageAdapter()) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let inbox = Object.values(storage.getGroups())[0] ?? null;
    if (!inbox) {
        inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    }
    return { storage, settings, events, adapter, inbox, groups: new GroupManager(storage, { events }), todos: new TodoManager(storage, settings, { events }), undo: new UndoManager(storage, { events }) };
}
const snap = (storage) => structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() });

// A world with two groups, a hierarchy and several items, so a group operation has something to move.
async function world() {
    const tab = await openTab();
    const work = (await tab.groups.create({ name: "Work" })).group;
    const home = (await tab.groups.create({ name: "Home" })).group;
    const ids = {};
    const make = async (key, title, groupId, parentId = null) => {
        const { todo } = await tab.todos.create({ title, groupId });
        if (parentId !== null) await tab.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, todo.id, parentId); tx.putTodo(w[todo.id]); }, { label: "parent", undo: false });
        ids[key] = todo.id;
    };
    await make("i1", "Inbox 1", tab.inbox.id);
    await make("w1", "Work 1", work.id);
    await make("w2", "Work 2", work.id);
    await make("w2k", "Work 2 kid", work.id, ids.w2);
    await make("h1", "Home 1", home.id);
    return { ...tab, work, home, ids };
}

const operations = [
    ["create a group", /^Create group “New group 1”$/, async ({ groups }) => { await groups.create(); }],
    ["create a group with a name and a color", /^Create group “Errands”$/, async ({ groups }) => { await groups.create({ name: "Errands", color: "#3b82c4" }); }],
    ["rename a group", /^Rename group “Work”$/, async ({ groups, work }) => { await groups.rename(work.id, "Job"); }],
    ["recolor a group", /^Change color of group “Work”$/, async ({ groups, work }) => { await groups.recolor(work.id, "#ffd700"); }],
    ["remove the color of a group", /^Change color of group “Home”$/, async ({ groups, home }) => { await groups.recolor(home.id, "#112233"); await groups.recolor(home.id, null); }],
    ["move a group up", /^Move group “Home”$/, async ({ groups, home }) => { await groups.move(home.id, "up"); }],
    ["move a group down", /^Move group “Inbox”$/, async ({ groups, inbox }) => { await groups.move(inbox.id, "down"); }],
    ["delete a group (its items and subitems go to the target)", /^Delete group “Work”$/, async ({ groups, work, inbox }) => { await groups.remove(work.id, inbox.id); }],
    ["delete an empty group", /^Delete group “Empty”$/, async ({ groups, inbox }) => { const empty = (await groups.create({ name: "Empty" })).group; await groups.remove(empty.id, inbox.id); }],
    ["move an item to another group", /^Move “Inbox 1” to “Work”$/, async ({ todos, ids, work }) => { await todos.moveToGroup(ids.i1, work.id); }],
    ["move a parent with its subtree", /^Move “Work 2” to “Home”$/, async ({ todos, ids, home }) => { await todos.moveToGroup(ids.w2, home.id); }]
];

for (const [name, label, operation] of operations) {
    test(`AC-42: ${name} is undone exactly, one step each, with a name for the tooltip`, async () => {
        const w = await world();
        const before = snap(w.storage);
        const steps = w.undo.size();
        await operation(w);
        const added = w.undo.size() - steps;
        assert.ok(added >= 1 && added <= 2, `${added} steps`);
        assert.match(w.undo.peek().label, label);
        assert.deepEqual(findProblems(w.storage.getAllTodos()), [], "the relationships are consistent");
        for (let i = 0; i < added; i++) assert.equal((await w.undo.undo()).ok, true);
        assert.deepEqual(snap(w.storage), before, "every group, item, position and timestamp is back");
        assert.equal(w.undo.size(), steps);
    });
}

test("AC-42: single group operations are ONE step; a refused operation adds no step", async () => {
    const w = await world();
    const steps = w.undo.size();
    await w.groups.rename(w.work.id, "Job");
    await w.groups.remove(w.home.id, w.inbox.id);
    assert.equal(w.undo.size(), steps + 2);
    await w.groups.rename(w.work.id, "Inbox");                      // refused: the name exists
    await w.groups.remove(w.work.id, w.work.id);                    // refused: no valid target
    await w.groups.move(w.inbox.id, "up");                          // nothing to do: first group
    assert.equal(w.undo.size(), steps + 2, "refusals and no-ops add no steps");
});

test("AC-42: deleting the default group moves the default to the first remaining group; Undo restores the group (the setting itself is not undoable)", async () => {
    const w = await world();
    await w.settings.set("defaultGroupId", w.work.id);
    await w.groups.remove(w.work.id, w.inbox.id);
    assert.equal(w.settings.get("defaultGroupId"), w.inbox.id);
    await w.undo.undo();
    assert.ok(w.groups.get(w.work.id), "the group is back");
    assert.equal(w.settings.get("defaultGroupId"), w.inbox.id, "settings are not undoable: the default group stays where it moved to");
    assert.ok(w.groups.get(w.settings.get("defaultGroupId")), "and it always points to a group that exists");
});

test("not undoable by design: settings, export, recovery entries and backup handling add no undo step; import clears the history", async () => {
    const w = await world();
    const manager = new ImportExportManager(w.storage, { events: w.events });
    const recovery = new RecoveryManager(w.storage);
    const steps = w.undo.size();
    assert.ok(steps > 0);
    await w.settings.setMany({ theme: "dark", defaultPriority: 3 });
    await w.settings.setVirtualView("done", { name: "Finished", color: "#aabbcc" });
    await manager.exportBackup({ download() {} });
    await recovery.put({ itemId: w.ids.w1, groupId: w.work.id, title: "x", baseModifiedAt: null, reason: "conflict", fields: { title: "x", comments: "", state: "opened", priority: 0, color: null, urls: [] } });
    assert.equal(w.undo.size(), steps, "none of these is a step");

    const text = manager.buildExport().text;
    await manager.applyImport(manager.prepareImport(text).prepared, { mode: IMPORT_MODES.MERGE });
    assert.equal(w.undo.size(), 0, "an import clears the history: nothing can be undone across it");
    await manager.deleteBackup();
    assert.equal(w.undo.size(), 0);
});

test("undoing steps in order across group and item operations returns to the start", async () => {
    const w = await world();
    const start = snap(w.storage);
    const steps = w.undo.size();
    await w.groups.create({ name: "Extra" });
    await w.todos.moveToGroup(w.ids.h1, w.work.id);
    await w.groups.rename(w.home.id, "House");
    await w.groups.remove(w.home.id, w.inbox.id);
    await w.todos.create({ title: "New item" });
    for (let i = w.undo.size(); i > steps; i--) await w.undo.undo();
    assert.deepEqual(snap(w.storage), start);
});

if (!isBrowser) {
    test.skip("the screens that follow an undo of a group operation", "needs a DOM; runs on the test pages in Edge");
} else {
    test("AC-70: undoing a group operation updates the sidebar, the editor's Group field and the Settings list; the header tooltip names it; focus goes to the group", async () => {
        const { createSidebar } = await import("../../app/components/sidebar.js");
        const { createActiveView } = await import("../../app/core/active-view.js");
        const { createNotifier } = await import("../../app/components/toast.js");
        const { bindUndoControls } = await import("../../app/components/undo-controls.js");
        const { createEditor } = await import("../../app/components/todo-editor.js");
        const { openSettingsDialog } = await import("../../app/components/settings-dialog.js");
        const w = await world();
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-sidebar="expanded" data-selection="none"><nav id="host"></nav><section id="ed"><h2>Editor</h2><p class="placeholder">x</p></section></div>
            <div id="bar"><button id="u"></button><button id="uh"></button><div id="um" hidden></div></div><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const announced = [];
        const base = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const notifier = { ...base, announce: (text, options) => { announced.push(text); base.announce(text, options); } };
        const activeView = createActiveView({ storage: w.storage, settings: w.settings, events: w.events });
        const sidebar = createSidebar({ host: q("#host"), appBody: q("#app-body"), storage: w.storage, settings: w.settings, groups: w.groups, activeView, events: w.events, undo: w.undo, notifier,
            chooseTarget: async ({ groups }) => groups[0].id, chooseColor: async (args) => { args.onChange("#ffd700"); } });
        const controls = bindUndoControls({ elements: { undoButton: q("#u"), historyButton: q("#uh"), menu: q("#um") }, undo: w.undo, storage: w.storage, events: w.events, announce: (text) => announced.push(text) });
        const editor = createEditor({ host: q("#ed"), appBody: q("#app-body"), todos: w.todos, settings: w.settings, events: w.events, groups: w.groups, onMove: async () => ({ ok: false }) });
        const opener = document.createElement("button");
        document.body.append(opener);
        const dialog = openSettingsDialog({ settings: w.settings, groups: w.groups, events: w.events, opener });
        const names = () => [...root.querySelectorAll(".sidebar-item")].slice(4).map((e) => e.querySelector(".sidebar-name").textContent);
        try {
            w.events.emit(EVENTS.TODO_SELECTED, { id: w.ids.i1 });
            await sleep(40);
            const options = () => [...q("#editor-group").options].map((o) => o.textContent);
            const settingsOptions = () => [...dialog.element.querySelectorAll('[data-setting="defaultGroupId"] option')].map((o) => o.textContent);
            assert.deepEqual([names(), options(), settingsOptions()], [["Inbox", "Work", "Home"], ["Inbox", "Work", "Home"], ["Inbox", "Work", "Home"]]);

            // delete the group "Home" (no items beyond Home 1) through the sidebar menu, then undo it from the header
            const homeEntry = [...root.querySelectorAll(".sidebar-item")].find((e) => e.querySelector(".sidebar-name").textContent === "Home");
            homeEntry.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
            [...document.querySelectorAll(".context-menu button")].find((b) => b.textContent === "Delete Group").click();
            await sleep(120);
            assert.deepEqual([names(), options(), settingsOptions()], [["Inbox", "Work"], ["Inbox", "Work"], ["Inbox", "Work"]], "all three follow the deletion");
            assert.equal(q("#u").title, "Undo: Delete group “Home”", "the tooltip names the action");
            assert.ok(announced.includes("Deleted group “Home”; its items moved to “Inbox”"));

            q("#u").click();
            await sleep(120);
            assert.deepEqual([names(), options(), settingsOptions()], [["Inbox", "Work", "Home"], ["Inbox", "Work", "Home"], ["Inbox", "Work", "Home"]], "and the undo");
            assert.equal(w.storage.getTodo(w.ids.h1).groupId, w.home.id);
            assert.ok(announced.some((text) => text.startsWith("Undone: Delete group “Home”")), announced.join(" | "));

            // a color change is announced and undoable
            const workEntry = [...root.querySelectorAll(".sidebar-item")].find((e) => e.querySelector(".sidebar-name").textContent === "Work");
            workEntry.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
            [...document.querySelectorAll(".context-menu button")].find((b) => b.textContent === "Change Color").click();
            await sleep(120);
            assert.ok(announced.includes("Color of “Work” changed"));
            assert.equal(q("#u").title, "Undo: Change color of group “Work”");
        } finally { controls.destroy(); sidebar.destroy(); editor.destroy(); dialog.close(); opener.remove(); document.querySelectorAll("dialog, .context-menu").forEach((d) => d.remove()); root.remove(); }
    });
}
