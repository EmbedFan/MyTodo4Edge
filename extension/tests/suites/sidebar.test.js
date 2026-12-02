// Views and the sidebar (feature 3.2, with the view customization of 3.4): pure view logic and the active view (Node and Edge),
// the sidebar component (Edge). AC-13, AC-14, AC-15, AC-16, AC-43, AC-32 in the UI.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { countViews, groupViewKey, itemsInView, parseViewKey, viewExists, virtualViewKey } from "../../app/core/views.js";
import { createActiveView } from "../../app/core/active-view.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { setParent } from "../../app/core/relationship-rules.js";

suite("Sidebar");

const START = Date.parse("2026-11-26T10:00:00.000Z");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    const activeView = createActiveView({ storage, settings, events });
    return { storage, settings, groups, todos, events, inbox, activeView, adapter, undo: new UndoManager(storage, { events }) };
}

const link = (storage, childId, parentId) => storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, childId, parentId); tx.putTodo(w[childId]); }, { label: "parent" });

test("view keys: groups and the four virtual views; anything else is not a view", () => {
    assert.deepEqual(parseViewKey("group:abc"), { type: "group", id: "abc" });
    assert.deepEqual(parseViewKey("view:done"), { type: "virtual", name: "done" });
    for (const bad of ["view:other", "group:", "all", null, 5, "view:"]) assert.equal(parseViewKey(bad), null, String(bad));
    assert.equal(viewExists("group:x", { x: {} }), true);
    assert.equal(viewExists("group:y", { x: {} }), false);
    assert.equal(viewExists(virtualViewKey("new"), {}), true);
    assert.equal(groupViewKey("g1"), "group:g1");
});

test("the virtual views filter by state and sort newest first; a group shows its items in manual order; subitems are included", async () => {
    const { todos, groups, inbox, storage } = await openTab();
    const work = (await groups.create({ name: "Work" })).group;
    const a = (await todos.create({ title: "A", state: "new", groupId: inbox.id })).todo;
    const b = (await todos.create({ title: "B", state: "opened", groupId: inbox.id })).todo;
    const c = (await todos.create({ title: "C", state: "done", groupId: work.id })).todo;
    const d = (await todos.create({ title: "D", state: "opened", groupId: work.id })).todo;
    await link(storage, d.id, c.id);
    const all = storage.getAllTodos();
    const titles = (key) => itemsInView(all, key, storage.getGroups()).map((t) => t.title);
    assert.deepEqual(titles(groupViewKey(inbox.id)), ["A", "B"]);
    assert.deepEqual(titles(groupViewKey(work.id)), ["C", "D"], "a subitem is part of its group's list");
    assert.deepEqual(titles("view:opened").sort(), ["B", "D"]);
    assert.deepEqual(titles("view:new"), ["A"]);
    assert.deepEqual(titles("view:done"), ["C"]);
    assert.deepEqual(titles("view:all"), ["D", "C", "B", "A"].sort((x, y) => all[[a, b, c, d].find((t) => t.title === y).id].modifiedAt.localeCompare(all[[a, b, c, d].find((t) => t.title === x).id].modifiedAt)), "newest change first");
    assert.deepEqual(itemsInView(all, "nonsense"), []);
});

test("counts include subitems and the virtual views never overlap with a state they do not have", async () => {
    const { todos, storage, inbox } = await openTab();
    const p = (await todos.create({ title: "P", state: "opened", groupId: inbox.id })).todo;
    const k = (await todos.create({ title: "K", state: "done", groupId: inbox.id })).todo;
    await link(storage, k.id, p.id);
    const counts = countViews(storage.getAllTodos());
    assert.deepEqual(counts.all, { items: 2, subitems: 1 });
    assert.deepEqual([counts.opened, counts.new, counts.done], [{ items: 1, subitems: 0 }, { items: 0, subitems: 0 }, { items: 1, subitems: 1 }]);
    assert.deepEqual(counts.byGroup[inbox.id], { items: 2, subitems: 1 });
});

test("the active view starts at the default group, switches, is remembered, and falls back when its group is deleted", async () => {
    const adapter = new MemoryStorageAdapter();
    const { activeView, groups, settings, storage, events, inbox } = await openTab(adapter);
    assert.equal(activeView.key(), groupViewKey(inbox.id));
    assert.equal(activeView.groupId(), inbox.id);
    assert.equal(activeView.name(), "Inbox");
    const work = (await groups.create({ name: "Work" })).group;
    const changed = [];
    events.on(EVENTS.VIEW_CHANGED, (detail) => changed.push(detail.key));
    assert.equal(activeView.set(groupViewKey(work.id)), true);
    assert.equal(activeView.set("group:does-not-exist"), false);
    assert.equal(activeView.set(virtualViewKey("done")), true);
    assert.equal(activeView.groupId(), null, "no physical group in a virtual view");
    assert.equal(activeView.name(), "Done");
    assert.deepEqual(changed, [groupViewKey(work.id), "view:done"]);
    await settings.setVirtualView("done", { name: "Finished" });
    assert.equal(activeView.name(), "Finished", "the customized name");

    activeView.set(groupViewKey(work.id));
    await storage.flushUiState();
    const reopened = await openTab(adapter);
    assert.equal(reopened.activeView.key(), groupViewKey(work.id), "remembered across a reload");

    await groups.remove(work.id, inbox.id);
    assert.equal(activeView.key(), groupViewKey(inbox.id), "the deleted group's view falls back to a view that exists");
});

if (!isBrowser) {
    test.skip("the sidebar component", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createSidebar } = await import("../../app/components/sidebar.js");
    const { createNotifier } = await import("../../app/components/toast.js");

    async function mount({ chooseTarget, chooseColor } = {}) {
        const tab = await openTab();
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-sidebar="expanded"><nav id="host" class="sidebar"><h2>Groups</h2><p class="placeholder">x</p></nav></div>
            <div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const announced = [];
        const base = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const notifier = { ...base, announce: (text, options) => { announced.push(text); base.announce(text, options); } };
        const sidebar = createSidebar({ host: q("#host"), appBody: q("#app-body"), storage: tab.storage, settings: tab.settings, groups: tab.groups, activeView: tab.activeView, events: tab.events, undo: tab.undo, notifier, chooseTarget, chooseColor });
        const entries = () => [...root.querySelectorAll(".sidebar-item")];
        const byName = (name) => entries().find((e) => e.querySelector(".sidebar-name").textContent === name);
        return { ...tab, root, q, sidebar, entries, byName, announced, cleanup: () => { sidebar.destroy(); document.querySelectorAll("dialog, .context-menu").forEach((d) => d.remove()); root.remove(); } };
    }
    const press = (element, key, options = {}) => element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));

    test("ARIA and layout: a navigation with a tree; four virtual views above the groups; one Tab stop on the selected entry", async () => {
        const m = await mount();
        try {
            const tree = m.q('[role="tree"]');
            assert.ok(tree && m.q("#host").tagName === "NAV");
            assert.deepEqual(m.entries().map((e) => e.querySelector(".sidebar-name").textContent), ["All Items", "Opened", "New", "Done", "Inbox"]);
            assert.ok(m.entries().every((e) => e.getAttribute("role") === "treeitem"));
            assert.equal(m.byName("Inbox").getAttribute("aria-selected"), "true");
            assert.equal(m.entries().filter((e) => e.tabIndex === 0).length, 1);
            assert.equal(m.byName("Inbox").tabIndex, 0);
            assert.equal(m.q(".sidebar-add").textContent, "+ Add Group");
            assert.equal(m.q(".placeholder"), null, "the placeholder is gone");
        } finally { m.cleanup(); }
    });

    test("counts and tooltips include subitems; they follow changes of the items", async () => {
        const m = await mount();
        try {
            const p = (await m.todos.create({ title: "P", state: "opened" })).todo;
            const k = (await m.todos.create({ title: "K", state: "new" })).todo;
            await link(m.storage, k.id, p.id);
            m.events.emit(EVENTS.TODO_UPDATED, {});
            assert.equal(m.byName("Inbox").title, "2 items (1 subitem)");
            assert.equal(m.byName("Inbox").querySelector(".sidebar-count").textContent, "2");
            assert.equal(m.byName("All Items").title, "2 items (1 subitem)");
            assert.equal(m.byName("Opened").title, "1 item (0 subitems)");
            assert.equal(m.byName("Done").title, "0 items (0 subitems)");
            await m.todos.create({ title: "More" });
            assert.equal(m.byName("Inbox").querySelector(".sidebar-count").textContent, "3");
        } finally { m.cleanup(); }
    });

    test("AC-13: + Add Group creates a uniquely named group, selects it and offers the name for editing", async () => {
        const m = await mount();
        try {
            m.q(".sidebar-add").click();
            await sleep(40);
            assert.deepEqual(m.groups.list().map((g) => g.name), ["Inbox", "New group 1"]);
            assert.equal(m.activeView.key(), `group:${m.groups.list()[1].id}`, "the new group is selected");
            const input = m.q(".sidebar-rename");
            assert.ok(input, "rename mode");
            assert.equal(input.value, "New group 1");
            assert.equal(document.activeElement, input);
            input.value = "Projects";
            press(input, "Enter");
            await sleep(40);
            assert.ok(m.byName("Projects"));
            assert.equal(m.q(".sidebar-rename"), null);
            assert.equal(document.activeElement, m.byName("Projects"), "the focus is back on the entry");
        } finally { m.cleanup(); }
    });

    test("AC-14: rename in place with F2: Enter saves, Escape cancels, a duplicate name is refused inline and the field stays", async () => {
        const m = await mount();
        try {
            await m.groups.create({ name: "Work" });
            m.byName("Work").focus();
            press(m.byName("Work"), "F2");
            let input = m.q(".sidebar-rename");
            assert.equal(input.value, "Work");
            input.value = "inbox";
            press(input, "Enter");
            await sleep(40);
            const error = m.q(".sidebar .field-error, #host .field-error");
            assert.equal(error.hidden, false);
            assert.equal(error.textContent, "A group with this name already exists.");
            assert.equal(input.getAttribute("aria-invalid"), "true");
            assert.ok(m.q(".sidebar-rename"), "still editing");
            press(input, "Escape");
            await sleep(20);
            assert.ok(m.byName("Work"), "cancelled: the old name");

            press(m.byName("Work"), "F2");
            input = m.q(".sidebar-rename");
            input.value = "x".repeat(70);
            input.value = input.value.slice(0, 64);
            input.value = "";
            press(input, "Enter");
            await sleep(40);
            assert.equal(m.q("#host .field-error").textContent, "The group name cannot be empty.");
            input.value = "Renamed";
            press(input, "Enter");
            await sleep(40);
            assert.ok(m.byName("Renamed"));
            assert.equal(m.activeView.name(), "Inbox");
            assert.ok(m.announced.includes("Renamed to “Renamed”"));
        } finally { m.cleanup(); }
    });

    test("selecting: click and Enter/Space open the view; arrows, Home and End move the focus with one Tab stop", async () => {
        const m = await mount();
        try {
            const work = (await m.groups.create({ name: "Work" })).group;
            const kept = await m.todos.create({ title: "In inbox", groupId: m.inbox.id });
            await m.todos.create({ title: "In work", groupId: work.id });
            m.byName("Work").click();
            assert.equal(m.activeView.key(), `group:${work.id}`);
            assert.equal(m.byName("Work").getAttribute("aria-selected"), "true");
            assert.equal(m.byName("Inbox").getAttribute("aria-selected"), "false");

            m.byName("Done").focus();
            press(m.byName("Done"), "ArrowUp");
            assert.equal(document.activeElement, m.byName("New"));
            press(document.activeElement, "Home");
            assert.equal(document.activeElement, m.byName("All Items"));
            press(document.activeElement, "End");
            assert.equal(document.activeElement, m.byName("Work"));
            press(document.activeElement, "ArrowUp");
            press(document.activeElement, " ");
            assert.equal(m.activeView.key(), `group:${m.inbox.id}`, "Space opens the focused entry");
            press(m.byName("Done"), "Enter");
            assert.equal(m.activeView.key(), "view:done");
            assert.equal(m.entries().filter((e) => e.tabIndex === 0).length, 1);
            assert.ok(kept.ok);
        } finally { m.cleanup(); }
    });

    test("AC-16: the hamburger collapses the sidebar to a narrow strip and reopens it; the state is kept in uiState", async () => {
        const m = await mount();
        try {
            const toggle = m.q(".sidebar-toggle");
            assert.equal(toggle.getAttribute("aria-expanded"), "true");
            toggle.click();
            assert.equal(m.q("#app-body").dataset.sidebar, "collapsed");
            assert.equal(toggle.getAttribute("aria-expanded"), "false");
            assert.equal(toggle.getAttribute("aria-label"), "Expand the sidebar");
            assert.equal(m.settings.getUiState().sidebarCollapsed, true);
            await m.storage.flushUiState();
            const again = await openTab(m.adapter);
            assert.equal(again.settings.getUiState().sidebarCollapsed, true, "survives a reload");
            toggle.click();
            assert.equal(m.q("#app-body").dataset.sidebar, "expanded");
            assert.equal(m.settings.getUiState().sidebarCollapsed, false);
        } finally { m.cleanup(); }
    });

    test("the context menu of a group: the seven entries, the ends of the list disable Move, the last group cannot be deleted", async () => {
        const m = await mount();
        try {
            m.byName("Inbox").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }));
            await sleep(10);
            let menu = document.querySelector(".context-menu");
            assert.equal(menu.getAttribute("role"), "menu");
            const labels = () => [...menu.querySelectorAll("button")].map((b) => b.textContent);
            assert.deepEqual(labels(), ["Rename Group", "Change Color", "Group properties…", "Add Group", "Move Up", "Move Down", "Delete Group"]);
            const disabled = () => [...menu.querySelectorAll("button")].filter((b) => b.disabled).map((b) => b.textContent);
            assert.deepEqual(disabled(), ["Move Up", "Move Down", "Delete Group"], "one group: nothing to move to and nothing to delete");
            press(menu, "Escape");
            assert.equal(document.querySelector(".context-menu"), null);
            assert.equal(document.activeElement, m.byName("Inbox"), "the focus returns");

            await m.groups.create({ name: "Work" });
            press(m.byName("Work"), "F10", { shiftKey: true });
            menu = document.querySelector(".context-menu");
            assert.deepEqual(disabled(), ["Move Down"], "the last of two: it can move up and be deleted");
            [...menu.querySelectorAll("button")].find((b) => b.textContent === "Move Up").click();
            await sleep(40);
            assert.deepEqual(m.groups.list().map((g) => g.name), ["Work", "Inbox"]);
            assert.deepEqual(m.entries().slice(4).map((e) => e.querySelector(".sidebar-name").textContent), ["Work", "Inbox"]);
        } finally { m.cleanup(); }
    });

    test("AC-32: Delete Group asks for the target (cancel changes nothing); confirming moves the items, selects the target and offers Undo", async () => {
        const answers = [];
        const m = await mount({ chooseTarget: async (args) => { answers.push({ name: args.group.name, others: args.groups.map((g) => g.name), counts: args.counts }); return answers.length === 1 ? null : args.groups[0].id; } });
        try {
            const work = (await m.groups.create({ name: "Work" })).group;
            await m.todos.create({ title: "W1", groupId: work.id });
            m.activeView.set(`group:${work.id}`);
            const openDelete = () => {
                m.byName("Work").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
                [...document.querySelectorAll(".context-menu button")].find((b) => b.textContent === "Delete Group").click();
            };
            openDelete();
            await sleep(50);
            assert.ok(m.groups.get(work.id), "cancelled: the whole deletion is cancelled");
            assert.deepEqual(answers[0], { name: "Work", others: ["Inbox"], counts: { items: 1, subitems: 0 } });

            openDelete();
            await sleep(100);
            assert.equal(m.groups.get(work.id), null);
            assert.equal(m.storage.getAllTodos()[Object.keys(m.storage.getAllTodos())[0]].groupId, m.inbox.id);
            assert.equal(m.activeView.key(), `group:${m.inbox.id}`, "the target group is shown");
            assert.ok(m.root.querySelector(".toast-text").textContent.includes("Deleted group “Work”; its items moved to “Inbox”"));
            m.root.querySelector(".toast-action").click();
            await sleep(100);
            assert.ok(m.groups.get(work.id), "Undo brings the group back");
            assert.equal(m.storage.getAllTodos()[Object.keys(m.storage.getAllTodos())[0]].groupId, work.id);
        } finally { m.cleanup(); }
    });

    test("AC-15 / AC-43: a group's color and the four virtual views' names and colors can be changed and reset; the text stays readable", async () => {
        const picks = [];
        const m = await mount({ chooseColor: async (args) => { picks.push(args.title); args.onChange("#ffd700"); } });
        try {
            const menuFor = (name) => { m.byName(name).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })); return [...document.querySelectorAll(".context-menu button")]; };
            menuFor("Inbox").find((b) => b.textContent === "Change Color").click();
            await sleep(60);
            assert.equal(m.groups.get(m.inbox.id).color, "#ffd700");
            assert.equal(m.byName("Inbox").style.backgroundColor, "rgb(255, 215, 0)");
            assert.equal(m.byName("Inbox").style.color, "rgb(0, 0, 0)", "automatic dark text on a light color");

            for (const name of ["All Items", "Opened", "New", "Done"]) {
                const items = menuFor(name);
                assert.deepEqual(items.map((b) => b.textContent), ["Rename view", "Change Color", "Reset to default"], `${name}: only the view actions`);
                items.find((b) => b.textContent === "Change Color").click();
                await sleep(40);
            }
            assert.deepEqual(picks, ["Color of “Inbox”", "Color of “All Items”", "Color of “Opened”", "Color of “New”", "Color of “Done”"]);
            assert.equal(m.settings.getVirtualView("done").color, "#ffd700");

            menuFor("Done").find((b) => b.textContent === "Rename view").click();
            await sleep(30);
            const input = m.q(".sidebar-rename");
            input.value = "Finished";
            press(input, "Enter");
            await sleep(60);
            assert.ok(m.byName("Finished"));
            menuFor("Finished").find((b) => b.textContent === "Reset to default").click();
            await sleep(60);
            assert.ok(m.byName("Done"), "the default name is back");
            assert.equal(m.settings.getVirtualView("done").color, null, "and the default color");
            assert.equal(m.byName("Done").getAttribute("style"), null);
        } finally { m.cleanup(); }
    });
}
