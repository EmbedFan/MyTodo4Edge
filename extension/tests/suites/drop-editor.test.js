// The editor's Subitems and Linked items sections as drop zones (feature 6.4): AC-25. Edge: real table, editor sections and managers.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("DropEditor");

if (!isBrowser) {
    test.skip("the editor drop zones", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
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
    const { createItemPicker } = await import("../../app/components/item-picker.js");
    const { createEditorRelations } = await import("../../app/components/editor-relations.js");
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
        root.innerHTML = `<main id="ws"></main><section id="editor"></section><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const spoken = [];
        const announce = (text, options) => { spoken.push(text); notifier.announce(text, options); };
        const dnd = createDragDrop({ announce });
        const drops = createDropActions({ dnd, storage, viewLayout, find, flows: { move: { run: async () => {} } }, rel, notifier, undo, events, announce });
        const source = () => itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
        const table = createTodoTable({ host: q("#ws"), todos, storage, events, viewLayout, source, nested: true, dragSource: (el, id) => drops.source(el, id) });
        const search = new SearchManager(storage, { events });
        const makePicker = (options) => createItemPicker({ storage, search, rel, announce: () => {}, ...options });
        const make = async (title, groupId = home.id) => (await todos.create({ title, groupId })).todo;
        const openEditor = (id) => {
            const view = createEditorRelations({ todo: todos.get(id), storage, rel, makePicker, events, announce, onOpen: () => {}, notifier, undo, dropZone: (el, itemId, kind) => drops.editorZone(el, itemId, kind) });
            q("#editor").replaceChildren(view);
            return view;
        };
        const row = (id) => q(`#ws .item-row[data-id="${id}"]`);
        const dropOnZone = async (fromId, zone) => {
            const transfer = new FakeTransfer();
            drag("dragstart", row(fromId), transfer);
            drag("dragover", zone, transfer);
            const hint = document.querySelector(".drop-hint")?.textContent ?? null;
            const effect = transfer.dropEffect;
            drag("drop", zone, transfer);
            await sleep(60);
            return { hint, effect };
        };
        return { events, storage, todos, rel, undo, home, work, activeView, viewLayout, root, q, dnd, spoken, make, row, table, openEditor, dropOnZone,
            cleanup: () => { dnd.cancel(); root.remove(); } };
    }
    const texts = (el, selector) => [...el.querySelectorAll(selector)].map((n) => n.textContent.replace(/\s+/g, " ").trim());

    test("AC-25: dropping an item on the Subitems zone makes it a subitem at once (no menu), shown in the section; one Undo", async () => {
        const m = await mount();
        try {
            const open = await m.make("Open item");
            const loose = await m.make("Loose");
            const view = m.openEditor(open.id);
            const zone = view.querySelector(".rel-subitems");
            const { hint, effect } = await m.dropOnZone(loose.id, zone);
            assert.equal(hint, "Make “Loose” a subitem of “Open item”");
            assert.equal(effect, "move");
            assert.equal(m.todos.get(loose.id).parentId, open.id);
            assert.equal(document.querySelector(".context-menu"), null, "no menu");
            assert.ok(texts(view, ".rel-subitems .rel-item").some((text) => text.includes("Loose")));
            assert.equal(m.storage.getUndoHistory().at(-1).label, "Attach “Loose” as subitem");
            assert.ok(m.spoken.includes("“Loose” is now a subitem"));
            [...m.q(".toast").querySelectorAll("button")].find((b) => b.textContent === "Undo").click();
            await sleep(60);
            assert.equal(m.todos.get(loose.id).parentId, null);
        } finally { m.cleanup(); }
    });

    test("dropping on the Linked items zone creates the link on both sides at once, also across groups", async () => {
        const m = await mount();
        try {
            const open = await m.make("Open item");
            const far = await m.make("Far away", m.work.id);
            m.viewLayout.patch({ sort: "manual" });
            const view = m.openEditor(open.id);
            // the item of the other group is dragged from the panel-like row: make it visible by switching the list
            m.activeView.set(`group:${m.work.id}`);
            const { hint } = await m.dropOnZone(far.id, view.querySelector(".rel-links"));
            assert.equal(hint, "Link “Far away” and “Open item”");
            assert.deepEqual([m.todos.get(open.id).linkedItemIds, m.todos.get(far.id).linkedItemIds], [[far.id], [open.id]]);
            assert.ok(texts(view, ".rel-links .rel-item")[0].includes("Far away · Work"));
        } finally { m.cleanup(); }
    });

    test("AC-25 / AC-12: refusals show the reason and change nothing: a cycle, the item itself, another group, already a subitem, already linked", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const kid = (await m.rel.createSubitem(parent.id, { title: "Kid" })).todo;
            const stranger = await m.make("Stranger", m.work.id);
            m.viewLayout.patch({ expanded: [parent.id] });
            const before = JSON.stringify(m.storage.getAllTodos());
            const viewKid = m.openEditor(kid.id);
            const cycle = await m.dropOnZone(parent.id, viewKid.querySelector(".rel-subitems"));
            assert.deepEqual([cycle.effect, cycle.hint], ["none", "An item cannot be placed under one of its own subitems."]);
            const own = await m.dropOnZone(kid.id, viewKid.querySelector(".rel-subitems"));
            assert.equal(own.hint, "An item cannot be its own parent.");
            const viewParent = m.openEditor(parent.id);
            const already = await m.dropOnZone(kid.id, viewParent.querySelector(".rel-subitems"));
            assert.equal(already.hint, "Already a subitem of this item");
            m.activeView.set(`group:${m.work.id}`);
            const other = await m.dropOnZone(stranger.id, viewParent.querySelector(".rel-subitems"));
            assert.equal(other.hint, "A parent and its subitems must be in the same group.");
            const selfLink = await m.dropOnZone(stranger.id, m.openEditor(stranger.id).querySelector(".rel-links"));
            assert.equal(selfLink.hint, "An item cannot be linked to itself.");
            assert.equal(JSON.stringify(m.storage.getAllTodos()), before, "no data changed");
            assert.ok(m.spoken.includes("An item cannot be placed under one of its own subitems."), "the refusal was announced");
            m.activeView.set(`group:${m.home.id}`);
            await m.rel.addLink(parent.id, kid.id);
            const linked = await m.dropOnZone(kid.id, m.openEditor(parent.id).querySelector(".rel-links"));
            assert.equal(linked.hint, "These items are already linked.");
        } finally { m.cleanup(); }
    });

    test("the 10-level limit is refused on the Subitems zone with its reason", async () => {
        const m = await mount();
        try {
            const chain = [await m.make("L1")];
            for (let level = 2; level <= 10; level++) chain.push((await m.rel.createSubitem(chain.at(-1).id, { title: `L${level}` })).todo);
            const lone = await m.make("Lone");
            const view = m.openEditor(chain[9].id);
            const result = await m.dropOnZone(lone.id, view.querySelector(".rel-subitems"));
            assert.deepEqual([result.effect, result.hint], ["none", "The hierarchy can be at most 10 levels deep."]);
            assert.equal(m.todos.get(lone.id).parentId, null);
        } finally { m.cleanup(); }
    });
}
