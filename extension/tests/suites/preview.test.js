// The preview (feature 4.5): AC-20 (left click, the part that exists without the related-items panel), AC-21, AC-80 (preview part), breadcrumb.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { breadcrumbOf, breadcrumbText } from "../../app/core/breadcrumb.js";
import { createTodo, createUrlEntry } from "../../app/models/todo-model.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Preview");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const group = { ...createGroup({ name: "Home", sortOrder: 1024 }), id: uuid(900) };
const mk = (n, fields = {}) => createTodo({ groupId: group.id, title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: "2026-11-01T10:00:00.000Z" });

test("AC-80: the breadcrumb is Group, then every ancestor from the top, then the item", () => {
    const root = mk(1, { title: "Root" });
    const mid = mk(2, { title: "Mid", parentId: root.id });
    const leaf = mk(3, { title: "Leaf", parentId: mid.id });
    const todos = Object.fromEntries([root, mid, leaf].map((x) => [x.id, x]));
    const crumbs = breadcrumbOf(leaf, todos, { [group.id]: group });
    assert.deepEqual(crumbs.map((c) => c.kind), ["group", "item", "item", "item"]);
    assert.equal(breadcrumbText(crumbs), "Home › Root › Mid › Leaf");
    assert.equal(breadcrumbText(breadcrumbOf(root, todos, { [group.id]: group })), "Home › Root");
});

test("the breadcrumb survives a missing parent, a cycle and a missing group", () => {
    const orphan = mk(1, { title: "Orphan", parentId: uuid(99) });
    assert.equal(breadcrumbText(breadcrumbOf(orphan, { [orphan.id]: orphan }, { [group.id]: group })), "Home › Orphan");
    const a = mk(2, { title: "A", parentId: uuid(3) });
    const b = mk(3, { title: "B", parentId: uuid(2) });
    const text = breadcrumbText(breadcrumbOf(a, { [a.id]: a, [b.id]: b }, { [group.id]: group }));
    assert.equal(text, "Home › B › A");
    assert.equal(breadcrumbText(breadcrumbOf(orphan, { [orphan.id]: orphan }, {})), " › Orphan");
});

if (!isBrowser) {
    test.skip("the preview component", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { createPreview } = await import("../../app/components/todo-preview.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createTodoTiles } = await import("../../app/components/todo-tiles.js");
    const { itemsInView } = await import("../../app/core/views.js");
    const { setParent } = await import("../../app/core/relationship-rules.js");
    async function withStyles(fn) {
        const links = ["theme.css", "main.css", "layout.css", "dialogs.css"].map((name) => Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL(`../../app/styles/${name}`, import.meta.url).href }));
        await Promise.all(links.map((link) => new Promise((resolve, reject) => { link.onload = resolve; link.onerror = reject; document.head.append(link); })));
        try { return await fn(); } finally { for (const link of links) link.remove(); }
    }
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const home = createGroup({ name: "Home", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(home); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const activeView = createActiveView({ storage, settings, events });
        const viewLayout = createViewLayout({ settings, activeView, events });
        const calls = [];
        const preview = createPreview({ storage, onEdit: (id) => calls.push(["edit", id]), onDuplicate: (id) => calls.push(["duplicate", id]), onOpenItem: (id) => calls.push(["open", id]) });
        const host = document.createElement("main");
        document.body.append(host);
        const opener = document.createElement("button");
        opener.textContent = "row";
        host.append(opener);
        const selected = [];
        events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail.id));
        const dialog = () => document.querySelector("dialog.todo-preview");
        return { events, storage, settings, todos, home, activeView, viewLayout, preview, calls, host, opener, selected, dialog, cleanup: () => { preview.close(); document.querySelectorAll(".context-menu").forEach((x) => x.remove()); host.remove(); } };
    }

    test("AC-21: the preview shows breadcrumb, group, state, priority, dates, comments as text, and 'Done' with its date only for Done items", async () => {
        const m = await mount();
        try {
            const parent = (await m.todos.create({ title: "Parent <b>x</b>" })).todo;
            const kid = (await m.todos.create({ title: "Kid", priority: 3, state: "opened", comments: "Line one\nLine <i>two</i>" })).todo;
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "parent" });
            m.preview.open(kid.id, { at: { x: 40, y: 40 }, opener: m.opener });
            const dialog = m.dialog();
            assert.ok(dialog);
            assert.equal(dialog.getAttribute("aria-modal"), "false", "non-modal: the page stays usable");
            assert.equal(dialog.querySelector("h2").textContent, "Kid");
            assert.equal(dialog.querySelector(".preview-breadcrumb").textContent, "Home › Parent <b>x</b> › Kid");
            assert.equal(dialog.querySelector(".preview-breadcrumb b"), null, "text, not markup");
            const facts = Object.fromEntries([...dialog.querySelectorAll(".preview-facts dt")].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]));
            assert.deepEqual([facts.Group, facts.State.trim(), facts.Priority], ["Home", "◐ Opened", "High"]);
            assert.ok(facts.Created && facts.Modified);
            assert.equal(facts.Done, undefined, "no Done line for an open item");
            assert.equal(dialog.querySelector(".preview-comments").textContent, "Line one\nLine <i>two</i>");
            assert.equal(dialog.querySelector(".preview-comments i"), null);
            m.preview.close();

            const finished = (await m.todos.create({ title: "Finished", state: "done" })).todo;
            m.preview.open(finished.id, { at: { x: 40, y: 40 }, opener: m.opener });
            const labels = [...m.dialog().querySelectorAll(".preview-facts dt")].map((dt) => dt.textContent);
            assert.ok(labels.includes("Done"));
            assert.equal(m.dialog().querySelector(".preview-comments"), null, "no empty comments section");
        } finally { m.cleanup(); }
    });

    test("AC-80: subitems show 'N subitems, M done' with state icons; linked items are listed; a click on one opens it", async () => {
        const m = await mount();
        try {
            const parent = (await m.todos.create({ title: "Parent" })).todo;
            const k1 = (await m.todos.create({ title: "Kid done", state: "done" })).todo;
            const k2 = (await m.todos.create({ title: "Kid new", state: "new" })).todo;
            const friend = (await m.todos.create({ title: "Friend", state: "opened" })).todo;
            await m.storage.transaction((tx) => {
                const w = tx.workingTodos();
                setParent(w, k1.id, parent.id); setParent(w, k2.id, parent.id);
                w[parent.id].linkedItemIds = [friend.id]; w[friend.id].linkedItemIds = [parent.id];
                for (const id of [k1.id, k2.id, parent.id, friend.id]) tx.putTodo(w[id]);
            }, { label: "relations" });
            m.preview.open(parent.id, { at: { x: 10, y: 10 }, opener: m.opener });
            const dialog = m.dialog();
            assert.ok([...dialog.querySelectorAll("h3")].some((h3) => h3.textContent === "2 subitems, 1 done"));
            const subs = dialog.querySelector('ul[aria-label="Subitems"]');
            assert.deepEqual([...subs.querySelectorAll(".preview-item")].map((b) => b.textContent.replace(/\s+/g, " ").trim()), ["●Done: Kid done", "○New: Kid new"]);
            const links = dialog.querySelector('ul[aria-label="Linked items"]');
            assert.equal(links.querySelectorAll(".preview-item").length, 1);
            links.querySelector(".preview-item").click();
            assert.deepEqual(m.calls, [["open", friend.id]]);
            assert.equal(m.dialog(), null, "the preview closes");
        } finally { m.cleanup(); }
    });

    test("URLs are links that open in a new tab safely; more than five show 'Show all (n)'", async () => {
        const m = await mount();
        try {
            const urls = Array.from({ length: 12 }, (_, i) => createUrlEntry({ url: `https://example.com/${i}`, label: i === 0 ? "" : `Link ${i}` }));
            const { todo } = await m.todos.create({ title: "Links", urls });
            m.preview.open(todo.id, { at: { x: 10, y: 10 }, opener: m.opener });
            const dialog = m.dialog();
            const anchors = [...dialog.querySelectorAll(".preview-urls a")];
            assert.equal(anchors.length, 12);
            assert.deepEqual([anchors[0].target, anchors[0].rel], ["_blank", "noopener noreferrer"]);
            assert.equal(anchors[0].textContent, "https://example.com/0", "no label: the address");
            assert.equal(anchors[1].textContent, "Link 1");
            const visible = () => anchors.filter((a) => !a.parentElement.hidden).length;
            assert.equal(visible(), 5);
            const more = dialog.querySelector(".preview-more");
            assert.equal(more.textContent, "Show all (12)");
            more.click();
            assert.equal(visible(), 12);
            assert.equal(more.textContent, "Show fewer");
            more.click();
            assert.equal(visible(), 5);
            m.preview.close();
            const { todo: few } = await m.todos.create({ title: "Few", urls: urls.slice(0, 3) });
            m.preview.open(few.id, { at: { x: 10, y: 10 }, opener: m.opener });
            assert.equal(m.dialog().querySelector(".preview-more"), null, "no button for five or fewer");
        } finally { m.cleanup(); }
    });

    test("AC-21: the preview does not change the selection; Escape, [X] and Close close it and the focus returns to the opener", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "One" });
            for (const how of ["escape", "x", "close"]) {
                m.opener.focus();
                m.preview.open(todo.id, { at: { x: 30, y: 30 }, opener: m.opener });
                assert.ok(m.dialog(), how);
                assert.equal(m.preview.isOpen(), true);
                if (how === "escape") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
                else if (how === "x") m.dialog().querySelector(".preview-x").click();
                else [...m.dialog().querySelectorAll(".dialog-actions button")].find((b) => b.textContent === "Close").click();
                assert.equal(m.dialog(), null, how);
                assert.equal(document.activeElement, m.opener, `${how}: focus returns`);
            }
            assert.deepEqual(m.selected, [], "the selection never changed");
            m.preview.open(todo.id, { at: { x: 30, y: 30 }, opener: m.opener });
            m.preview.open(todo.id, { at: { x: 60, y: 60 }, opener: m.opener });
            assert.equal(document.querySelectorAll("dialog.todo-preview").length, 1, "only one preview at a time");
            assert.equal(m.preview.open("00000000-0000-4000-8000-00000000dead", { at: { x: 1, y: 1 } }), null, "a missing item opens nothing");
        } finally { m.cleanup(); }
    });

    test("the preview opens near the item and stays inside the window; the buttons Edit and Duplicate act on the item", () => withStyles(async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Near the edge", comments: "x\n".repeat(80) });
            m.preview.open(todo.id, { at: { x: document.documentElement.clientWidth + 500, y: document.documentElement.clientHeight + 500 }, opener: m.opener });
            let box = m.dialog().getBoundingClientRect();
            assert.ok(box.right <= document.documentElement.clientWidth + 1 && box.bottom <= document.documentElement.clientHeight + 1, "inside the window at the far corner");
            assert.ok(box.left >= 0 && box.top >= 0);
            m.preview.close();
            m.preview.open(todo.id, { at: { x: 100, y: 60 }, opener: m.opener });
            box = m.dialog().getBoundingClientRect();
            assert.ok(Math.abs(box.left - 100) < 2 && Math.abs(box.top - 60) < 2, `placed at the pointer: ${box.left},${box.top}`);
            assert.equal(m.dialog().querySelector(".preview-hint").textContent, "Shift+right-click or ⋯ for actions");
            const buttons = [...m.dialog().querySelectorAll(".dialog-actions button")];
            assert.deepEqual(buttons.map((b) => b.textContent), ["Duplicate", "Edit", "Close"]);
            buttons[1].click();
            m.preview.open(todo.id, { at: { x: 100, y: 60 }, opener: m.opener });
            [...m.dialog().querySelectorAll(".dialog-actions button")][0].click();
            assert.deepEqual(m.calls, [["edit", todo.id], ["duplicate", todo.id]]);
            assert.equal(m.dialog(), null);
        } finally { m.cleanup(); }
    }));

    test("AC-20/21 in the table: left click selects and opens the editor, right-click opens the preview without selecting, Shift+right-click is left alone, Space opens it from the keyboard", async () => {
        const m = await mount();
        try {
            const a = (await m.todos.create({ title: "Alpha" })).todo;
            await m.todos.create({ title: "Beta" });
            const source = () => itemsInView(m.storage.getAllTodos(), m.activeView.key(), m.storage.getGroups());
            const table = createTodoTable({ host: m.host, todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, source, nested: true,
                onPreview: (id, at, opener) => m.preview.open(id, { at, opener }) });
            const rows = () => [...m.host.querySelectorAll(".item-row")];
            const right = (row, options = {}) => { const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 80, ...options }); row.dispatchEvent(event); return event; };

            const event = right(rows()[0]);
            assert.equal(event.defaultPrevented, true, "the browser menu is replaced");
            assert.equal(m.dialog().querySelector("h2").textContent, "Alpha");
            assert.deepEqual(m.selected, [], "right-click keeps the selection");
            assert.equal(rows().filter((r) => r.getAttribute("aria-selected") === "true").length, 0);
            m.preview.close();

            const shifted = right(rows()[0], { shiftKey: true });
            assert.equal(shifted.defaultPrevented, false, "Shift+right-click is for the action menu");
            assert.equal(m.dialog(), null);

            rows()[1].focus();
            rows()[1].dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
            assert.equal(m.dialog().querySelector("h2").textContent, "Beta");
            assert.deepEqual(m.selected, [], "Space only previews");
            m.preview.close();
            assert.equal(document.activeElement.dataset.id, rows()[1].dataset.id, "the focus is back on the row");

            rows()[0].click();
            assert.deepEqual(m.selected, [a.id], "left click opens the item in the editor (selection event)");
            assert.equal(table.selectedId(), a.id);
        } finally { m.cleanup(); }
    });

    test("in the tiles: right-click and Space open the preview too, without selecting", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Tile one" });
            const source = () => itemsInView(m.storage.getAllTodos(), m.activeView.key(), m.storage.getGroups());
            createTodoTiles({ host: m.host, todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, settings: m.settings, activeView: m.activeView, source,
                onPreview: (id, at, opener) => m.preview.open(id, { at, opener }) });
            const tile = m.host.querySelector(".tile");
            tile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
            assert.equal(m.dialog().querySelector("h2").textContent, "Tile one");
            m.preview.close();
            const grid = m.host.querySelector(".todo-tiles");
            grid.focus();
            grid.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
            assert.ok(m.dialog());
            assert.deepEqual(m.selected, []);
            await sleep(0);
        } finally { m.cleanup(); }
    });
}
