// The relationship sections of the editor (feature 5.3): AC-09 (both editors show the link), AC-11 (subitems, parent, links from the editor).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("EditorRelations");

if (!isBrowser) {
    test.skip("the editor sections", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { RelationshipManager } = await import("../../app/managers/relationship-manager.js");
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { UndoManager } = await import("../../app/managers/undo-manager.js");
    const { createItemPicker } = await import("../../app/components/item-picker.js");
    const { createEditorRelations } = await import("../../app/components/editor-relations.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const press = (el, key) => { const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }); el.dispatchEvent(event); return event; };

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
        const search = new SearchManager(storage, { events });
        const undo = new UndoManager(storage, { events });
        const host = document.createElement("div");
        document.body.append(host);
        const announced = [];
        const opened = [];
        const makePicker = (options) => createItemPicker({ storage, search, rel, announce: () => {}, ...options });
        const sections = (todo) => {
            const element = createEditorRelations({ todo, storage, rel, makePicker, events, announce: (text, options) => announced.push([text, options?.assertive === true]), onOpen: (id) => opened.push(id) });
            host.append(element);
            return element;
        };
        const make = async (title, groupId = home.id, extra = {}) => (await todos.create({ title, groupId, ...extra })).todo;
        return { events, storage, todos, rel, undo, home, work, host, announced, opened, sections, make, cleanup: () => { host.remove(); } };
    }
    const texts = (el, selector) => [...el.querySelectorAll(selector)].map((n) => n.textContent.replace(/\s+/g, " ").trim());

    test("AC-11: the sections show the subitems with state icons and '2 subitems, 1 done', the parent (or none) and the links with their group names", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const k1 = (await m.rel.createSubitem(parent.id, { title: "Kid done", state: "done" })).todo;
            await m.rel.createSubitem(parent.id, { title: "Kid new", state: "new" });
            const friend = await m.make("Friend", m.work.id);
            await m.rel.addLink(parent.id, friend.id);
            const view = m.sections(m.todos.get(parent.id));
            assert.deepEqual(texts(view, ".rel-subitems h3, .rel-parent h3, .rel-links h3"), ["Subitems", "Parent", "Linked items"]);
            assert.equal(view.querySelector(".rel-count").textContent, "2 subitems, 1 done");
            assert.deepEqual(texts(view, ".rel-subitems .rel-item .rel-open"), ["●Done: Kid done", "○New: Kid new"]);
            assert.equal(view.querySelector(".rel-parent-text").textContent, "No parent");
            assert.equal(view.querySelector(".rel-detach-parent").hidden, true);
            assert.ok(texts(view, ".rel-links .rel-item")[0].includes("Friend · Work"));

            const kidView = m.sections(m.todos.get(k1.id));
            assert.equal(kidView.querySelector(".rel-parent-text").textContent.includes("Parent"), true);
            assert.equal(kidView.querySelector(".rel-detach-parent").hidden, false);
            assert.equal(kidView.querySelector(".rel-count").textContent, "No subitems");
            assert.equal(kidView.querySelector(".rel-empty").textContent, "No linked items");
        } finally { m.cleanup(); }
    });

    test("AC-11: + Create Subitem: the form opens, a title creates the subitem in the same group, the list follows, it is announced; an empty title is refused", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent", m.work.id);
            const view = m.sections(m.todos.get(parent.id));
            const button = view.querySelector(".rel-create-button");
            const form = view.querySelector(".rel-create");
            assert.equal(form.hidden, true);
            button.click();
            assert.equal(form.hidden, false);
            assert.equal(button.getAttribute("aria-expanded"), "true");
            assert.equal(document.activeElement, form.querySelector("input"), "the focus goes into the form");
            form.querySelector("input").value = "  ";
            form.dispatchEvent(new Event("submit", { cancelable: true }));
            assert.equal(view.querySelector(".rel-error").hidden, false);
            assert.equal(view.querySelector(".rel-error").textContent, "The title cannot be empty.");
            form.querySelector("input").value = "New child";
            form.dispatchEvent(new Event("submit", { cancelable: true }));
            await sleep(40);
            assert.equal(texts(view, ".rel-subitems .rel-item .rel-open").length, 1);
            assert.ok(texts(view, ".rel-subitems .rel-item .rel-open")[0].endsWith("New child"));
            const child = Object.values(m.storage.getAllTodos()).find((x) => x.title === "New child");
            assert.deepEqual([child.parentId, child.groupId], [parent.id, m.work.id]);
            assert.ok(m.announced.some(([text]) => text === "Subitem “New child” created"));
            assert.equal(view.querySelector(".rel-error").hidden, true);
            press(form.querySelector("input"), "Escape");
            assert.equal(form.hidden, true, "Escape hides the form");
            assert.equal(document.activeElement, button);
        } finally { m.cleanup(); }
    });

    test("AC-12: a refused change shows the reason under the sections and is announced assertively (the 10-level limit from the editor)", async () => {
        const m = await mount();
        try {
            let deep = await m.make("L1");
            for (let level = 2; level <= 10; level++) deep = (await m.rel.createSubitem(deep.id, { title: `L${level}` })).todo;
            const view = m.sections(m.todos.get(deep.id));
            view.querySelector(".rel-create-button").click();
            view.querySelector(".rel-create input").value = "L11";
            view.querySelector(".rel-create").dispatchEvent(new Event("submit", { cancelable: true }));
            await sleep(40);
            assert.equal(view.querySelector(".rel-error").textContent, "The hierarchy can be at most 10 levels deep.");
            assert.equal(view.querySelector(".rel-error").getAttribute("role"), "alert");
            assert.deepEqual(m.announced.at(-1), ["The hierarchy can be at most 10 levels deep.", true]);
            assert.equal(Object.values(m.storage.getAllTodos()).length, 10, "nothing was created");
        } finally { m.cleanup(); }
    });

    test("AC-11: + Attach Existing TODO uses the picker; the item becomes a subitem; × detaches it again; both are announced", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            const loose = await m.make("Loose");
            const view = m.sections(m.todos.get(parent.id));
            const button = view.querySelector(".rel-attach-button");
            button.click();
            const input = view.querySelector(".rel-subitems .picker-input");
            assert.equal(document.activeElement, input);
            input.value = "loo";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            const option = view.querySelector(".rel-subitems [role=option]");
            assert.equal(option.dataset.id, loose.id);
            option.click();
            await sleep(40);
            assert.equal(m.todos.get(loose.id).parentId, parent.id);
            assert.equal(view.querySelector(".rel-count").textContent, "1 subitems, 0 done");
            assert.equal(view.querySelector(".rel-attach-button").getAttribute("aria-expanded"), "false", "the picker closes after a choice");
            assert.ok(m.announced.some(([text]) => text === "“Loose” is now a subitem"));
            view.querySelector(".rel-subitems .rel-remove").click();
            await sleep(40);
            assert.equal(m.todos.get(loose.id).parentId, null);
            assert.equal(view.querySelector(".rel-count").textContent, "No subitems");
            assert.ok(m.announced.some(([text]) => text === "“Loose” detached"));
        } finally { m.cleanup(); }
    });

    test("AC-11: the Parent section: set and change the parent with the picker, Detach, and a click on the parent opens it", async () => {
        const m = await mount();
        try {
            const p1 = await m.make("First parent");
            const p2 = await m.make("Second parent");
            const kid = await m.make("Kid");
            const view = m.sections(m.todos.get(kid.id));
            const button = view.querySelector(".rel-parent-button");
            assert.equal(button.textContent, "+ Set Parent");
            button.click();
            view.querySelector(".rel-parent .picker-input").value = "first";
            view.querySelector(".rel-parent .picker-input").dispatchEvent(new Event("input", { bubbles: true }));
            view.querySelector(".rel-parent [role=option]").click();
            await sleep(40);
            assert.equal(m.todos.get(kid.id).parentId, p1.id);
            assert.equal(button.textContent, "Change parent");
            assert.ok(view.querySelector(".rel-parent-text").textContent.includes("First parent"));
            view.querySelector(".rel-parent-text .rel-open").click();
            assert.deepEqual(m.opened, [p1.id], "the link opens the parent");
            button.click();
            view.querySelector(".rel-parent .picker-input").value = "second";
            view.querySelector(".rel-parent .picker-input").dispatchEvent(new Event("input", { bubbles: true }));
            view.querySelector(".rel-parent [role=option]").click();
            await sleep(40);
            assert.equal(m.todos.get(kid.id).parentId, p2.id, "reparented");
            view.querySelector(".rel-detach-parent").click();
            await sleep(40);
            assert.equal(m.todos.get(kid.id).parentId, null);
            assert.equal(view.querySelector(".rel-parent-text").textContent, "No parent");
        } finally { m.cleanup(); }
    });

    test("AC-09: Add Link / Remove: both editors show the link at once; clicking a link opens that item; disallowed items stay disabled in the picker", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta", m.work.id);
            const viewA = m.sections(m.todos.get(a.id));
            const viewB = m.sections(m.todos.get(b.id));
            viewA.querySelector(".rel-link-button").click();
            const input = viewA.querySelector(".rel-links .picker-input");
            input.value = "";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            const own = viewA.querySelector(`.rel-links [data-id="${a.id}"]`);
            assert.equal(own.getAttribute("aria-disabled"), "true", "itself is disabled");
            viewA.querySelector(`.rel-links [data-id="${b.id}"]`).click();
            await sleep(40);
            assert.ok(texts(viewA, ".rel-links .rel-item")[0].includes("Beta · Work"));
            assert.ok(texts(viewB, ".rel-links .rel-item")[0].includes("Alpha · Home"), "the other editor shows the link too");
            assert.ok(m.announced.some(([text]) => text === "Linked to “Beta”"));
            viewB.querySelector(".rel-links .rel-open").click();
            assert.deepEqual(m.opened, [a.id]);
            viewA.querySelector(".rel-link-button").click();
            viewA.querySelector(".rel-links .picker-input").dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(viewA.querySelector(`.rel-links [data-id="${b.id}"] .picker-reason`).textContent, "Already linked");
            press(viewA.querySelector(".rel-links .picker-input"), "Escape");
            press(viewA.querySelector(".rel-links .picker-input"), "Escape");
            viewB.querySelector(".rel-links .rel-remove").click();
            await sleep(40);
            assert.equal(viewA.querySelector(".rel-links .rel-empty").textContent, "No linked items");
            assert.equal(viewB.querySelector(".rel-links .rel-empty").textContent, "No linked items");
            assert.deepEqual([m.todos.get(a.id).linkedItemIds, m.todos.get(b.id).linkedItemIds], [[], []]);
        } finally { m.cleanup(); }
    });

    test("the sections follow undo: taking back a change redraws the lists", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const view = m.sections(m.todos.get(a.id));
            await m.rel.addLink(a.id, b.id);
            assert.ok(texts(view, ".rel-links .rel-item")[0].includes("Beta"));
            assert.equal((await m.undo.undo()).ok, true);
            await sleep(20);
            assert.equal(view.querySelector(".rel-links .rel-empty").textContent, "No linked items");
        } finally { m.cleanup(); }
    });
}
