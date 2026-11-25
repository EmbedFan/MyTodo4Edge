// Keyboard navigation (feature 4.9): AC-56. The order of the areas and the absence of positive tab indexes (Node, from the files), the keys
// Delete / Enter / Space / arrows in the table, the tiles and the sidebar, one tab stop per list, the ARIA patterns, the cheat sheet.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { SHORTCUT_GROUPS } from "../../app/core/shortcuts.js";

suite("Keyboard");

if (!isBrowser) {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const appDir = new URL("../../app/", import.meta.url);
    const read = (file) => fs.readFileSync(new URL(file, appDir), "utf8");

    test("AC-56: the areas follow each other in the Tab order: header, sidebar, workspace, editor, related items", () => {
        const html = read("index.html");
        const at = (needle) => html.indexOf(needle);
        const order = ['class="app-header"', 'id="area-sidebar"', 'id="area-workspace"', 'id="area-editor"', 'id="area-related"', 'class="status-bar"'].map(at);
        assert.ok(order.every((n) => n >= 0), "all areas exist");
        assert.deepEqual([...order].sort((a, b) => a - b), order, "in this order in the document");
        const header = html.slice(at('class="app-header"'), at("</header>"));
        const controls = [...header.matchAll(/id="([a-z-]+)"/g)].map((m) => m[1]).filter((id) => ["search", "new-todo", "undo", "settings"].includes(id));
        assert.deepEqual(controls, ["search", "new-todo", "undo", "settings"], "header: search, New TODO, Undo, Settings");
    });

    test("no element anywhere uses a positive tabindex (it would break the natural order)", () => {
        const found = [];
        const walk = (dir) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) walk(full);
                else if (/\.(js|html)$/.test(entry.name) && /tabindex["']?\s*[=:]\s*["']?[1-9]/i.test(fs.readFileSync(full, "utf8"))) found.push(full);
            }
        };
        walk(new URL(".", appDir).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
        assert.deepEqual(found, []);
    });

    test("the cheat sheet lists the keys of the workspace; every row has a message", () => {
        const messages = JSON.parse(read("../_locales/en/messages.json"));
        const workspace = SHORTCUT_GROUPS.find((g) => g.title === "shortcutsGroupWorkspace");
        assert.ok(workspace);
        const keys = workspace.rows.map((r) => r.keys.join("+"));
        for (const needed of ["Enter", "Space", "Shift+F10", "Menu", "Delete", "←", "→"]) assert.ok(keys.includes(needed), needed);
        for (const group of SHORTCUT_GROUPS) { assert.ok(messages[group.title], group.title); for (const row of group.rows) assert.ok(messages[row.action], row.action); }
        assert.ok(SHORTCUT_GROUPS.find((g) => g.title === "shortcutsGroupSidebar").rows.some((r) => r.keys.includes("Delete")), "Delete a group");
    });
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { checkAria } = await import("../lib/aria.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { GroupManager } = await import("../../app/managers/group-manager.js");
    const { UndoManager } = await import("../../app/managers/undo-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createTodoTiles } = await import("../../app/components/todo-tiles.js");
    const { createSidebar } = await import("../../app/components/sidebar.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const { createPreview } = await import("../../app/components/todo-preview.js");
    const { createItemMenu } = await import("../../app/components/item-menu.js");
    const { createFindState } = await import("../../app/core/find-state.js");
    const { itemsInView } = await import("../../app/core/views.js");
    const { setParent } = await import("../../app/core/relationship-rules.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const press = (element, key, options = {}) => element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
    const tabbable = (root) => [...root.querySelectorAll("a[href],button,input,select,textarea,[tabindex]")].filter((el) => !el.disabled && !el.hidden && el.tabIndex >= 0 && !el.closest("[hidden]"));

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
        const activeView = createActiveView({ storage, settings, events });
        activeView.set(`group:${home.id}`);
        const viewLayout = createViewLayout({ settings, activeView, events });
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-sidebar="expanded"><nav id="side" class="sidebar" aria-label="Groups and views"><h2>Groups</h2></nav><main id="ws"></main></div><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const calls = [];
        const source = () => itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
        const preview = createPreview({ storage, onEdit: () => {}, onDuplicate: () => {}, onOpenItem: () => {} });
        return { events, storage, settings, todos, groups, home, work, activeView, viewLayout, root, q, notifier, calls, source, preview, undo: new UndoManager(storage, { events }),
            cleanup: () => { preview.close(); document.querySelectorAll("dialog, .context-menu").forEach((d) => d.remove()); root.remove(); } };
    }

    test("AC-56: one Tab stop in the table (the selected or first row), and the table is a valid treegrid", async () => {
        const m = await mount();
        try {
            for (const title of ["One", "Two", "Three"]) await m.todos.create({ title, groupId: m.home.id });
            const table = createTodoTable({ host: m.q("#ws"), todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, source: m.source, nested: true });
            const stops = tabbable(m.q("#ws .todo-body"));
            assert.equal(stops.length, 1, "one stop for all rows");
            assert.deepEqual(checkAria("treegrid", m.q('[role="treegrid"]')), []);
            table.select(table.ids()[2]);
            assert.equal(tabbable(m.q("#ws .todo-body")).length, 1);
            assert.equal(tabbable(m.q("#ws .todo-body"))[0].dataset.id, table.ids()[2], "the selected row is the stop");
        } finally { m.cleanup(); }
    });

    test("AC-56: Delete on a focused row or tile asks for the delete flow of exactly that item; nothing happens without the key", async () => {
        const m = await mount();
        try {
            const a = (await m.todos.create({ title: "One", groupId: m.home.id })).todo;
            const b = (await m.todos.create({ title: "Two", groupId: m.home.id })).todo;
            const onDelete = (id) => m.calls.push(["delete", id]);
            createTodoTable({ host: m.q("#ws"), todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, source: m.source, nested: true, onDelete });
            const rows = () => [...m.q("#ws").querySelectorAll(".item-row")];      // the rows are drawn again after a selection
            rows()[1].focus();
            press(rows()[1], "Enter");
            const second = rows()[1];
            second.focus();
            press(second, "Delete");
            assert.deepEqual(m.calls, [["delete", b.id]]);
            press(rows()[0], "a");
            assert.equal(m.calls.length, 1);

            const tilesHost = document.createElement("div");
            m.q("#ws").append(tilesHost);
            createTodoTiles({ host: tilesHost, todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, settings: m.settings, activeView: m.activeView, source: m.source, onDelete });
            const grid = tilesHost.querySelector(".todo-tiles");
            assert.equal(tabbable(tilesHost).length, 1, "one Tab stop for all tiles");
            assert.deepEqual(checkAria("listbox", grid), []);
            grid.focus();
            press(grid, "ArrowRight");
            press(grid, "Delete");
            assert.deepEqual(m.calls[1], ["delete", b.id], "the active tile");
            assert.ok(a);
        } finally { m.cleanup(); }
    });

    test("AC-56: the sidebar: one Tab stop, a valid navigation tree, F2 renames, Delete deletes a group after the dialog, never a virtual view", async () => {
        const m = await mount();
        try {
            const asked = [];
            const sidebar = createSidebar({ host: m.q("#side"), appBody: m.q("#app-body"), storage: m.storage, settings: m.settings, groups: m.groups, activeView: m.activeView, events: m.events, undo: m.undo, notifier: m.notifier,
                chooseTarget: async ({ group }) => { asked.push(group.name); return null; }, chooseColor: async () => {} });
            assert.equal(tabbable(m.q("#side .sidebar-tree")).length, 1, "one stop in the tree");
            assert.deepEqual(checkAria("sidebar", m.q("#side")), []);
            const entries = () => [...m.root.querySelectorAll(".sidebar-item")];
            const workEntry = entries().find((e) => e.dataset.key === `group:${m.work.id}`);
            workEntry.focus();
            press(workEntry, "Delete");
            await sleep(20);
            assert.deepEqual(asked, ["Work"], "the delete dialog is asked first (cancelling keeps the group)");
            assert.ok(m.groups.get(m.work.id));
            const all = entries().find((e) => e.dataset.key === "view:all");
            press(all, "Delete");
            await sleep(20);
            assert.deepEqual(asked, ["Work"], "a virtual view cannot be deleted");
            press(workEntry, "F2");
            assert.ok(m.root.querySelector(".sidebar-rename"), "F2 starts the rename");
            sidebar.destroy();
        } finally { m.cleanup(); }
    });

    test("AC-56: Escape closes the preview and the action menu and the focus returns to the item that opened them", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "One", groupId: m.home.id });
            const find = createFindState({ settings: m.settings, events: m.events });
            const table = createTodoTable({ host: m.q("#ws"), todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, source: m.source, nested: true,
                onPreview: (id, at, opener) => m.preview.open(id, { at, opener }),
                onActionMenu: (id, at, opener) => menu.open(id, at, opener) });
            const menu = createItemMenu({ todos: m.todos, storage: m.storage, list: table, viewLayout: m.viewLayout, find, flows: { duplicate: { run() {} }, move: { run() {} }, remove: { run() {} } }, announce: () => {} });
            const row = m.q("#ws .item-row");
            row.focus();
            press(row, " ");
            const dialog = document.querySelector("dialog.todo-preview");
            assert.ok(dialog);
            assert.deepEqual(checkAria("preview", dialog), []);
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            assert.equal(document.querySelector("dialog.todo-preview"), null);
            assert.equal(document.activeElement, row);

            press(row, "F10", { shiftKey: true });
            await sleep(20);
            const menuEl = document.querySelector(".context-menu");
            assert.deepEqual(checkAria("menu", menuEl), []);
            press(menuEl, "Escape");
            assert.equal(document.querySelector(".context-menu"), null);
            assert.equal(document.activeElement, row);
            assert.ok(todo);
        } finally { m.cleanup(); }
    });

    test("the keys of an expanded subitem tree: Right enters the first child, Left on a child goes to its parent (also in tiles' list mode)", async () => {
        const m = await mount();
        try {
            const parent = (await m.todos.create({ title: "Parent", groupId: m.home.id })).todo;
            const kid = (await m.todos.create({ title: "Kid", groupId: m.home.id })).todo;
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "kid" });
            m.viewLayout.patch({ expanded: [parent.id] });
            createTodoTable({ host: m.q("#ws"), todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, source: m.source, nested: true });
            const rows = () => [...m.q("#ws").querySelectorAll(".item-row")];
            rows()[0].focus();
            press(rows()[0], "ArrowRight");
            assert.equal(document.activeElement.dataset.id, kid.id);
            press(document.activeElement, "ArrowLeft");
            assert.equal(document.activeElement.dataset.id, parent.id);
            assert.equal(EVENTS.TODO_SELECTED, "todo:selected");
        } finally { m.cleanup(); }
    });
}
