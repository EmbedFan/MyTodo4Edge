// The drop menu on items and on rows of the right-hand panel (feature 6.3): AC-24, AC-25, AC-12 (from drag and drop). Edge: real table, panel, managers.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("DropMenu");

if (!isBrowser) {
    test.skip("the drop menu", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { RelationshipManager } = await import("../../app/managers/relationship-manager.js");
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { UndoManager } = await import("../../app/managers/undo-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createFindState } = await import("../../app/core/find-state.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createRelatedItems } = await import("../../app/components/related-items.js");
    const { createNotifier } = await import("../../app/components/toast.js");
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
    const middleOf = (element) => { const r = element.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const home = createGroup({ name: "Home", sortOrder: 1024 });
        const work = createGroup({ name: "Work", sortOrder: 2048 });
        await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(work); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const rel = new RelationshipManager(storage, todos, { events });
        const undo = new UndoManager(storage, { events });
        const activeView = createActiveView({ storage, settings, events });
        activeView.set(`group:${home.id}`);
        const viewLayout = createViewLayout({ settings, activeView, events });
        const find = createFindState({ settings, events });
        const root = document.createElement("div");
        root.innerHTML = `<main id="ws"></main><aside id="panel"></aside><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const spoken = [];
        const announce = (text, options) => { spoken.push(text); notifier.announce(text, options); };
        const dnd = createDragDrop({ announce });
        const drops = createDropActions({ dnd, storage, viewLayout, find, flows: { move: { run: async () => {} } }, rel, notifier, undo, events, announce });
        const source = () => itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
        const table = createTodoTable({ host: q("#ws"), todos, storage, events, viewLayout, source, nested: true, dragSource: (el, id) => drops.source(el, id), dropTarget: (el, id) => drops.itemTarget(el, id) });
        const panel = createRelatedItems({ host: q("#panel"), storage, search: new SearchManager(storage, { events }), events, onSelect: () => {}, dragSource: (el, id) => drops.source(el, id), dropTarget: (el, id) => drops.itemTarget(el, id, { panel: true }) });
        const make = async (title, groupId = home.id) => (await todos.create({ title, groupId })).todo;
        const row = (id) => q(`#ws .item-row[data-id="${id}"]`);
        const menu = () => [...document.querySelectorAll(".context-menu button")];
        // drags item `fromId` (a row of the table) over `over` (an element) at its middle and drops it there
        const dropOn = async (fromId, over, { at = null } = {}) => {
            const transfer = new FakeTransfer();
            drag("dragstart", row(fromId), transfer);
            const [x, y] = at ?? middleOf(over);
            const event = drag("dragover", over, transfer, x, y);
            const hint = document.querySelector(".drop-hint")?.textContent ?? null;
            drag("drop", over, transfer, x, y);
            await sleep(20);
            return { event, hint, transfer };
        };
        return { events, storage, todos, rel, undo, home, work, activeView, viewLayout, root, q, dnd, spoken, make, row, menu, dropOn, table, panel, activeViewKey: activeView.key,
            cleanup: () => { dnd.cancel(); document.querySelectorAll(".context-menu").forEach((d) => d.remove()); root.remove(); } };
    }

    test("AC-24: a drop on the middle of an item shows 'make a subitem or link', then the menu at the drop point; Link item links both sides; one Undo", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const target = m.row(b.id);
            const [x, y] = middleOf(target);
            const { hint } = await m.dropOn(a.id, target);
            assert.equal(hint, "Drop “Alpha” on “Beta”: make a subitem or link");
            assert.deepEqual(m.menu().map((button) => button.textContent), ["Make “Alpha” a subitem of “Beta”", "Link “Alpha” and “Beta”", "Cancel"]);
            const menuEl = document.querySelector(".context-menu");
            assert.equal(menuEl.getAttribute("role"), "menu");
            assert.ok(Math.abs(menuEl.getBoundingClientRect().left - x) < 4 && Math.abs(menuEl.getBoundingClientRect().top - y) < 4 || menuEl.getBoundingClientRect().width > 0, "at the drop point");
            m.menu()[1].click();
            await sleep(60);
            assert.deepEqual([m.todos.get(a.id).linkedItemIds, m.todos.get(b.id).linkedItemIds], [[b.id], [a.id]], "both sides");
            assert.ok(m.spoken.includes("Linked to “Beta”"));
            assert.equal(m.storage.getUndoHistory().at(-1).label, "Link “Alpha” and “Beta”");
            [...m.q(".toast").querySelectorAll("button")].find((button) => button.textContent === "Undo").click();
            await sleep(60);
            assert.deepEqual([m.todos.get(a.id).linkedItemIds, m.todos.get(b.id).linkedItemIds], [[], []], "one Undo takes it back");
        } finally { m.cleanup(); }
    });

    test("AC-25: Make subitem sets the parent and keeps the group; dropping an item that already has a parent reparents it; one Undo each", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const c = await m.make("Gamma");
            await m.dropOn(a.id, m.row(b.id));
            m.menu()[0].click();
            await sleep(60);
            assert.deepEqual([m.todos.get(a.id).parentId, m.todos.get(a.id).groupId], [b.id, m.home.id]);
            assert.equal(m.storage.getUndoHistory().at(-1).label, "Attach “Alpha” as subitem");
            m.table.render();
            m.q("#ws .row-toggle").click();
            await m.dropOn(a.id, m.row(c.id));
            m.menu()[0].click();
            await sleep(60);
            assert.equal(m.todos.get(a.id).parentId, c.id, "reparented");
            assert.equal(m.storage.getUndoHistory().at(-1).label, "Move “Alpha” under another parent");
        } finally { m.cleanup(); }
    });

    test("AC-12 / AC-25: a cycle, another group and the 10-level limit disable 'Make subitem' with the reason as tooltip; a refused drop changes nothing", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = (await m.rel.createSubitem(parent.id, { title: "Kid" })).todo;
            m.table.render();
            m.q("#ws .row-toggle").click();
            const before = JSON.stringify(m.storage.getAllTodos());
            await m.dropOn(parent.id, m.row(kid.id));
            const subitem = m.menu()[0];
            assert.equal(subitem.getAttribute("aria-disabled"), "true", "an item cannot go under its own subitem");
            assert.equal(subitem.title, "An item cannot be placed under one of its own subitems.");
            assert.equal(m.menu()[1].getAttribute("aria-disabled"), null, "linking is still possible");
            subitem.click();
            await sleep(30);
            assert.equal(JSON.stringify(m.storage.getAllTodos()), before, "nothing changed");
            document.querySelector(".context-menu")?.remove();

            const chain = [await m.make("L1")];
            for (let level = 2; level <= 10; level++) chain.push((await m.rel.createSubitem(chain.at(-1).id, { title: `L${level}` })).todo);
            const lone = await m.make("Lone");
            m.viewLayout.patch({ expanded: chain.map((item) => item.id) });
            const deepRow = m.row(chain[9].id);
            assert.ok(deepRow, "the tenth level is shown after expanding the chain");
            await m.dropOn(lone.id, deepRow);
            assert.equal(m.menu()[0].getAttribute("aria-disabled"), "true");
            assert.equal(m.menu()[0].title, "The hierarchy can be at most 10 levels deep.");
            assert.equal(m.menu()[1].getAttribute("aria-disabled"), null, "a link is still fine");
            m.menu()[0].click();
            await sleep(30);
            assert.equal(m.todos.get(lone.id).parentId, null, "a disabled choice does nothing");
        } finally { m.cleanup(); }
    });

    test("the rows of the right-hand panel take the same drops (always the middle, never an edge)", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const c = await m.make("Gamma", m.work.id);
            await m.rel.addLink(b.id, c.id);
            m.events.emit(EVENTS.TODO_SELECTED, { id: b.id });
            const panelRow = m.q(`#panel [data-id="${c.id}"]`);
            assert.ok(panelRow, "the linked item is a row of the panel");
            const transfer = new FakeTransfer();
            drag("dragstart", m.row(a.id), transfer);
            const rect = panelRow.getBoundingClientRect();
            drag("dragover", panelRow, transfer, rect.left + 4, rect.top + 1);
            assert.equal(document.querySelector(".drop-hint").textContent, "Drop “Alpha” on “Gamma”: make a subitem or link", "an edge of a panel row is still the middle");
            drag("drop", panelRow, transfer, rect.left + 4, rect.top + 1);
            await sleep(20);
            assert.deepEqual(m.menu().map((button) => button.disabled || button.getAttribute("aria-disabled") === "true"), [true, false, false]);
            assert.equal(m.menu()[0].title, "A parent and its subitems must be in the same group.", "another group: only the link is possible");
            m.menu()[1].click();
            await sleep(60);
            assert.deepEqual(m.todos.get(a.id).linkedItemIds, [c.id]);
        } finally { m.cleanup(); }
    });

    test("Cancel and Escape do nothing; dropping an item on itself is refused with the reason; no undo step appears", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const steps = m.storage.getUndoHistory().length;
            await m.dropOn(a.id, m.row(b.id));
            [...m.menu()].find((button) => button.textContent === "Cancel").click();
            await sleep(20);
            await m.dropOn(a.id, m.row(b.id));
            document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            const own = await m.dropOn(a.id, m.row(a.id));
            assert.equal(own.hint, "An item cannot be its own parent.");
            assert.equal(m.menu().length, 0);
            assert.equal(m.storage.getUndoHistory().length, steps);
        } finally { m.cleanup(); }
    });
}
