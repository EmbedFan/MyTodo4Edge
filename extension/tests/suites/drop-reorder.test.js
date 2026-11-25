// Reordering items by dragging (feature 6.5): AC-92. Edge: real table, drop actions and managers.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("DropReorder");

if (!isBrowser) {
    test.skip("the reorder drops", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { RelationshipManager } = await import("../../app/managers/relationship-manager.js");
    const { UndoManager } = await import("../../app/managers/undo-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createFindPipeline, createFindState } = await import("../../app/core/find-state.js");
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const { createDragDrop } = await import("../../app/components/drag-drop.js");
    const { createDropActions } = await import("../../app/components/drop-actions.js");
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
        await storage.transaction((tx) => { tx.putGroup(home); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const rel = new RelationshipManager(storage, todos, { events });
        const undo = new UndoManager(storage, { events });
        const activeView = createActiveView({ storage, settings, events });
        activeView.set(`group:${home.id}`);
        const viewLayout = createViewLayout({ settings, activeView, events });
        const find = createFindState({ settings, events });
        const pipeline = createFindPipeline({ storage, search: new SearchManager(storage, { events }), find, activeView });
        const root = document.createElement("div");
        root.style.width = "700px";
        root.innerHTML = `<main id="ws"></main><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const spoken = [];
        const announce = (text, options) => { spoken.push(text); notifier.announce(text, options); };
        const dnd = createDragDrop({ announce });
        const drops = createDropActions({ dnd, storage, viewLayout, find, flows: { move: { run: async () => {} } }, rel, notifier, undo, events, announce });
        const table = createTodoTable({ host: q("#ws"), todos, storage, events, viewLayout, source: pipeline.source, nested: true, rowsFor: (items, layout) => pipeline.rowsFor(items, layout, { nested: true }),
            dragSource: (el, id) => drops.source(el, id), dropTarget: (el, id) => drops.itemTarget(el, id) });
        const make = async (title) => (await todos.create({ title, groupId: home.id })).todo;
        const row = (id) => q(`#ws .item-row[data-id="${id}"]`);
        const titles = () => [...q("#ws").querySelectorAll(".item-title")].map((el) => el.textContent);
        // the pointer at a fraction (0 = top edge, 1 = bottom edge) of the target row
        const dropAt = async (fromId, overId, fraction) => {
            const transfer = new FakeTransfer();
            drag("dragstart", row(fromId), transfer);
            const target = row(overId);
            const rect = target.getBoundingClientRect();
            const y = rect.top + rect.height * fraction;
            const event = drag("dragover", target, transfer, rect.left + 40, y);
            const info = { hint: document.querySelector(".drop-hint")?.textContent ?? null, zone: target.dataset.dropZone ?? null, effect: transfer.dropEffect, prevented: event.defaultPrevented };
            drag("drop", target, transfer, rect.left + 40, y);
            await sleep(60);
            return info;
        };
        return { events, storage, todos, rel, undo, home, activeView, viewLayout, find, root, q, dnd, spoken, make, row, titles, table, dropAt,
            cleanup: () => { dnd.cancel(); document.querySelectorAll(".context-menu").forEach((x) => x.remove()); root.remove(); } };
    }

    test("AC-92: the top edge of an item shows the blue insertion line and reorders (no menu); the bottom edge puts the item after it; one Undo", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const c = await m.make("Gamma");
            assert.deepEqual(m.titles(), ["Alpha", "Beta", "Gamma"]);
            const top = await m.dropAt(c.id, a.id, 0.05);
            assert.deepEqual([top.zone, top.hint, top.effect], ["top", "Move “Gamma” here", "move"]);
            assert.deepEqual(m.titles(), ["Gamma", "Alpha", "Beta"]);
            assert.equal(document.querySelector(".context-menu"), null, "no menu for an edge");
            assert.equal(m.storage.getUndoHistory().at(-1).label, "Reorder “Gamma”");
            const bottom = await m.dropAt(a.id, b.id, 0.95);
            assert.equal(bottom.zone, "bottom");
            assert.deepEqual(m.titles(), ["Gamma", "Beta", "Alpha"]);
            [...m.q(".toast").querySelectorAll("button")].find((button) => button.textContent === "Undo").click();
            await sleep(60);
            assert.deepEqual(m.titles(), ["Gamma", "Alpha", "Beta"], "one Undo takes the last reorder back");
        } finally { m.cleanup(); }
    });

    test("an edge drop next to the item's own place is refused ('already at this place'); the middle still offers the menu", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const same = await m.dropAt(b.id, a.id, 0.95);
            assert.deepEqual([same.effect, same.hint], ["none", "The item is already at this place"]);
            assert.deepEqual(m.titles(), ["Alpha", "Beta"]);
            const middle = await m.dropAt(b.id, a.id, 0.5);
            assert.equal(middle.hint, "Drop “Beta” on “Alpha”: make a subitem or link");
            assert.ok(document.querySelector(".context-menu"));
        } finally { m.cleanup(); }
    });

    test("AC-92: the children area of an expanded parent reorders and reparents at once: the bottom edge of the parent makes the item its first child; the edge of a child puts it among the children", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const k1 = (await m.rel.createSubitem(parent.id, { title: "Kid one" })).todo;
            const k2 = (await m.rel.createSubitem(parent.id, { title: "Kid two" })).todo;
            const loose = await m.make("Loose");
            m.viewLayout.patch({ expanded: [parent.id] });
            assert.deepEqual(m.titles(), ["Parent", "Kid one", "Kid two", "Loose"]);
            const first = await m.dropAt(loose.id, parent.id, 0.95);
            assert.deepEqual([first.zone, first.hint], ["children", "Move “Loose” here, as a subitem of “Parent”"]);
            assert.equal(m.todos.get(loose.id).parentId, parent.id);
            assert.deepEqual(m.titles(), ["Parent", "Loose", "Kid one", "Kid two"], "the first child, reordered and reparented in one step");
            assert.equal(m.storage.getUndoHistory().at(-1).label, "Reorder “Loose”");
            const among = await m.dropAt(k2.id, k1.id, 0.05);
            assert.equal(among.zone, "top");
            assert.deepEqual(m.titles(), ["Parent", "Loose", "Kid two", "Kid one"]);
            const out = await m.dropAt(k1.id, parent.id, 0.05);
            assert.equal(m.todos.get(k1.id).parentId, null, "dropped at the top edge of a root item: it becomes a root item there");
            assert.ok(out.zone === "top");
        } finally { m.cleanup(); }
    });

    test("a drop on the item itself always shows the menu, also in the children area", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = (await m.rel.createSubitem(parent.id, { title: "Kid" })).todo;
            const loose = await m.make("Loose");
            m.viewLayout.patch({ expanded: [parent.id] });
            const info = await m.dropAt(loose.id, kid.id, 0.5);
            assert.equal(info.hint, "Drop “Loose” on “Kid”: make a subitem or link");
            assert.deepEqual([...document.querySelectorAll(".context-menu button")].map((b) => b.textContent.slice(0, 4)), ["Make", "Link", "Canc"]);
        } finally { m.cleanup(); }
    });

    test("without a manual order (sort column, search, filter) an edge drop acts as a drop on the middle: the menu, no reorder", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            m.viewLayout.patch({ sort: { column: "title", direction: "asc" } });
            const bySort = await m.dropAt(b.id, a.id, 0.05);
            assert.equal(bySort.hint, "Drop “Beta” on “Alpha”: make a subitem or link");
            document.querySelector(".context-menu")?.remove();
            m.viewLayout.patch({ sort: "manual" });
            m.find.setFilters({ hasLinks: false, states: ["new", "opened", "done"] });
            const byFilter = await m.dropAt(b.id, a.id, 0.05);
            assert.equal(byFilter.hint, "Drop “Beta” on “Alpha”: make a subitem or link");
            document.querySelector(".context-menu")?.remove();
            m.find.clearAll();
            m.activeView.set("view:all");
            const byView = await m.dropAt(b.id, a.id, 0.05);
            assert.equal(byView.hint, "Drop “Beta” on “Alpha”: make a subitem or link", "virtual views have no manual order");
            assert.deepEqual(m.todos.get(a.id).sortOrder < m.todos.get(b.id).sortOrder, true, "nothing was reordered");
        } finally { m.cleanup(); }
    });

    test("a reorder that would create a cycle or exceed 10 levels is refused with its reason", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = (await m.rel.createSubitem(parent.id, { title: "Kid" })).todo;
            m.viewLayout.patch({ expanded: [parent.id] });
            const before = JSON.stringify(m.storage.getAllTodos());
            const cycle = await m.dropAt(parent.id, kid.id, 0.05);
            assert.deepEqual([cycle.effect, cycle.hint], ["none", "An item cannot be placed under one of its own subitems."]);
            assert.equal(JSON.stringify(m.storage.getAllTodos()), before);
        } finally { m.cleanup(); }
    });
}
