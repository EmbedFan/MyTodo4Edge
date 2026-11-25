// Dropping an item on a group of the sidebar (feature 6.2): AC-23 (items). Edge: real sidebar, table, move flow and managers.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("DropGroup");

if (!isBrowser) {
    test.skip("the drops on the sidebar", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { GroupManager } = await import("../../app/managers/group-manager.js");
    const { RelationshipManager } = await import("../../app/managers/relationship-manager.js");
    const { UndoManager } = await import("../../app/managers/undo-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createFindState } = await import("../../app/core/find-state.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createSidebar } = await import("../../app/components/sidebar.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const { createMoveFlow } = await import("../../app/components/move-flow.js");
    const { createDragDrop } = await import("../../app/components/drag-drop.js");
    const { createDropActions } = await import("../../app/components/drop-actions.js");
    const { itemsInView } = await import("../../app/core/views.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    class FakeTransfer {
        constructor() { this.data = {}; this.dropEffect = "none"; this.effectAllowed = "none"; }
        setData(type, value) { this.data[type] = value; }
        getData(type) { return this.data[type] ?? ""; }
    }
    const drag = (type, element, transfer, x = 10, y = 10) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: transfer, clientX: x, clientY: y, relatedTarget: null });
        element.dispatchEvent(event);
        return event;
    };

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const home = createGroup({ name: "Home", sortOrder: 1024 });
        const work = createGroup({ name: "Work", sortOrder: 2048 });
        await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(work); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const groups = new GroupManager(storage, { events });
        const rel = new RelationshipManager(storage, todos, { events });
        const undo = new UndoManager(storage, { events });
        const activeView = createActiveView({ storage, settings, events });
        activeView.set(`group:${home.id}`);
        const viewLayout = createViewLayout({ settings, activeView, events });
        const find = createFindState({ settings, events });
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-sidebar="expanded"><nav id="side" class="sidebar" aria-label="Groups"><h2>Groups</h2></nav><main id="ws"></main></div><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const spoken = [];
        const announce = (text, options) => { spoken.push(text); notifier.announce(text, options); };
        const dnd = createDragDrop({ announce });
        let moveFlow = null;
        const drops = createDropActions({ dnd, storage, viewLayout, find, flows: { get move() { return moveFlow; } }, announce });
        drops.stripTarget(q("#side"), () => q("#app-body").dataset.sidebar === "collapsed");
        const source = () => itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
        const table = createTodoTable({ host: q("#ws"), todos, storage, events, viewLayout, source, nested: true, dragSource: (el, id) => drops.source(el, id) });
        moveFlow = createMoveFlow({ todos, groups, storage, list: table, editor: { flushForOperation: async () => true }, notifier, undo, events, activeView });
        const sidebar = createSidebar({ dropHooks: { entry: (item, key) => drops.sidebarTarget(item, key) }, host: q("#side"), appBody: q("#app-body"), storage, settings, groups, activeView, events, undo, notifier });
        const make = async (title, groupId = home.id) => (await todos.create({ title, groupId })).todo;
        const entry = (key) => q(`.sidebar-item[data-key="${key}"]`);
        const row = (id) => q(`#ws .item-row[data-id="${id}"]`);
        return { events, storage, todos, rel, undo, home, work, activeView, root, q, dnd, spoken, make, entry, row, table, sidebar,
            cleanup: () => { sidebar.destroy(); dnd.cancel(); document.querySelectorAll("dialog, .context-menu").forEach((d) => d.remove()); root.remove(); } };
    }

    test("AC-23: the rows are drag sources; dropping an item on a group of the sidebar moves it with its subtree, with the toast Show in group and Undo", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = (await m.rel.createSubitem(parent.id, { title: "Kid" })).todo;
            m.viewLayoutExpand?.();
            const rowEl = m.row(parent.id);
            assert.equal(rowEl.draggable, true);
            const transfer = new FakeTransfer();
            drag("dragstart", rowEl, transfer);
            const target = m.entry(`group:${m.work.id}`);
            const over = drag("dragover", target, transfer, 40, 60);
            assert.equal(over.defaultPrevented, true);
            assert.equal(transfer.dropEffect, "move");
            assert.equal(target.classList.contains("drop-valid"), true);
            assert.equal(document.querySelector(".drop-hint").textContent, "Move “Parent” to “Work”");
            drag("drop", target, transfer);
            await sleep(80);
            assert.deepEqual([m.todos.get(parent.id).groupId, m.todos.get(kid.id).groupId], [m.work.id, m.work.id], "the subtree moved");
            assert.equal(m.todos.get(kid.id).parentId, parent.id, "and kept its shape");
            const toast = m.q(".toast");
            assert.equal(toast.querySelector(".toast-text").textContent, "Moved 2 items to “Work”");
            assert.deepEqual([...toast.querySelectorAll("button")].map((b) => b.textContent).filter((x) => x !== "×"), ["Show in group", "Undo"]);
            [...toast.querySelectorAll("button")].find((b) => b.textContent === "Undo").click();
            await sleep(80);
            assert.deepEqual([m.todos.get(parent.id).groupId, m.todos.get(kid.id).groupId], [m.home.id, m.home.id], "one undo step brings both back");
        } finally { m.cleanup(); }
    });

    test("AC-23: a lone subitem dropped on a group is refused with the 'detach it first' reason and nothing changes", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = (await m.rel.createSubitem(parent.id, { title: "Kid" })).todo;
            m.table.render();
            m.q("#ws .row-toggle")?.click();
            const rowEl = m.row(kid.id) ?? m.row(parent.id);
            assert.ok(rowEl);
            // drag the subitem through the drag source of its own row (it is shown after the parent is expanded)
            const transfer = new FakeTransfer();
            const subRow = m.row(kid.id);
            assert.ok(subRow, "the subitem row is shown");
            drag("dragstart", subRow, transfer);
            const target = m.entry(`group:${m.work.id}`);
            drag("dragover", target, transfer);
            assert.equal(transfer.dropEffect, "none");
            assert.equal(target.classList.contains("drop-invalid"), true);
            assert.equal(document.querySelector(".drop-hint").textContent, "A subitem cannot be moved to another group on its own. Detach it first.");
            drag("drop", target, transfer);
            await sleep(40);
            assert.equal(m.todos.get(kid.id).groupId, m.home.id);
            assert.deepEqual(m.spoken.slice(-1), ["A subitem cannot be moved to another group on its own. Detach it first."]);
        } finally { m.cleanup(); }
    });

    test("virtual views and the collapsed strip are not targets: the prohibited cursor with 'Drop on a group to move the item'; the item's own group is refused too", async () => {
        const m = await mount();
        try {
            const item = await m.make("Solo");
            const transfer = new FakeTransfer();
            drag("dragstart", m.row(item.id), transfer);
            for (const key of ["view:all", "view:done"]) {
                const target = m.entry(key);
                drag("dragover", target, transfer);
                assert.equal(transfer.dropEffect, "none", key);
                assert.equal(document.querySelector(".drop-hint").textContent, "Drop on a group to move the item", key);
                drag("drop", target, transfer);
            }
            assert.equal(m.todos.get(item.id).groupId, m.home.id);
            const own = m.entry(`group:${m.home.id}`);
            drag("dragover", own, transfer);
            assert.equal(document.querySelector(".drop-hint").textContent, "The item is already in this group");

            m.q("#app-body").dataset.sidebar = "collapsed";
            const strip = m.q("#side");
            drag("dragover", strip, transfer);
            assert.equal(transfer.dropEffect, "none");
            assert.equal(strip.classList.contains("drop-invalid"), true);
            assert.equal(document.querySelector(".drop-hint").textContent, "Drop on a group to move the item");
            m.q("#app-body").dataset.sidebar = "expanded";
            transfer.dropEffect = "move";
            drag("dragover", strip, transfer);
            assert.equal(strip.classList.contains("drop-invalid"), false, "an expanded sidebar is not the strip");
        } finally { m.cleanup(); }
    });

    test("a drop on a group saves nothing when the move flow refuses; no extra undo step appears", async () => {
        const m = await mount();
        try {
            const item = await m.make("Solo");
            const before = m.storage.getUndoHistory().length;
            const transfer = new FakeTransfer();
            drag("dragstart", m.row(item.id), transfer);
            drag("dragover", m.entry("view:new"), transfer);
            drag("drop", m.entry("view:new"), transfer);
            await sleep(30);
            assert.equal(m.storage.getUndoHistory().length, before);
        } finally { m.cleanup(); }
    });
}
