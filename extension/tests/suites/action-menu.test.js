// The action menu (feature 4.6): AC-45, AC-55, and the sibling reordering behind Move up / Move down (undoable).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { canMoveSibling, moveSibling, siblingsOf } from "../../app/core/sibling-order.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { setParent } from "../../app/core/relationship-rules.js";
import { createTodo } from "../../app/models/todo-model.js";
import { createGroup } from "../../app/models/group-model.js";

suite("ActionMenu");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mk = (n, fields = {}) => createTodo({ groupId: uuid(900), title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: `2026-11-0${n}T10:00:00.000Z` });
const map = (...items) => Object.fromEntries(items.map((x) => [x.id, x]));
const order = (todos, id) => siblingsOf(todos, id).map((x) => x.title);

test("siblings are the items of the same group and parent, in manual order", () => {
    const a = mk(1); const b = mk(2); const c = mk(3);
    const kid = mk(4, { parentId: a.id });
    const other = mk(5, { groupId: uuid(901) });
    const todos = map(c, a, kid, b, other);
    assert.deepEqual(order(todos, a.id), ["Item 1", "Item 2", "Item 3"]);
    assert.deepEqual(order(todos, kid.id), ["Item 4"], "children are their own list");
    assert.deepEqual(order(todos, other.id), ["Item 5"]);
    assert.deepEqual(siblingsOf(todos, uuid(99)), []);
});

test("AC-45: move up and move down swap with the neighbour and renumber, never past the ends", () => {
    const todos = map(mk(1), mk(2), mk(3));
    assert.deepEqual([canMoveSibling(todos, uuid(1), -1), canMoveSibling(todos, uuid(1), 1), canMoveSibling(todos, uuid(3), 1), canMoveSibling(todos, uuid(2), -1)], [false, true, false, true]);
    const down = moveSibling(todos, uuid(1), 1);
    assert.deepEqual([down.ok, [...down.changed].sort()], [true, [uuid(1), uuid(2)]], "only the two that changed place");
    assert.deepEqual(order(todos, uuid(1)), ["Item 2", "Item 1", "Item 3"]);
    moveSibling(todos, uuid(3), -1);
    assert.deepEqual(order(todos, uuid(1)), ["Item 2", "Item 3", "Item 1"]);
    assert.equal(moveSibling(todos, uuid(2), -1).changed.size, 0, "already first: nothing changes");
    assert.equal(moveSibling(todos, uuid(99), 1).ok, false);
    assert.deepEqual(Object.values(todos).map((x) => x.modifiedAt).sort(), ["2026-11-01T10:00:00.000Z", "2026-11-02T10:00:00.000Z", "2026-11-03T10:00:00.000Z"], "reordering is not an edit");
});

test("equal or crowded positions are resolved by the renumbering", () => {
    const todos = map(mk(1, { sortOrder: 5 }), mk(2, { sortOrder: 5 }), mk(3, { sortOrder: 5 }));
    moveSibling(todos, uuid(3), -1);
    assert.deepEqual(order(todos, uuid(1)), ["Item 1", "Item 3", "Item 2"]);
    assert.equal(new Set(Object.values(todos).map((x) => x.sortOrder)).size, 3, "all positions are different now");
});

async function setup() {
    const events = createEventBus();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const home = createGroup({ name: "Home", sortOrder: 1024 });
    const work = createGroup({ name: "Work", sortOrder: 2048 });
    await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(work); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events });
    return { events, storage, settings, todos, home, work };
}

test("TodoManager.moveSibling is one transaction, emits an update and can be undone", async () => {
    const { storage, todos, events, home } = await setup();
    const ids = [];
    for (const title of ["One", "Two", "Three"]) ids.push((await todos.create({ title, groupId: home.id })).todo.id);
    const titles = () => siblingsOf(storage.getAllTodos(), ids[0]).map((x) => x.title);
    const updates = [];
    events.on(EVENTS.TODO_UPDATED, (detail) => updates.push(detail.fields));
    assert.deepEqual(titles(), ["One", "Two", "Three"]);
    const outcome = await todos.moveSibling(ids[2], -1);
    assert.deepEqual([outcome.ok, outcome.moved], [true, true]);
    assert.deepEqual(titles(), ["One", "Three", "Two"]);
    assert.deepEqual(updates, [["sortOrder"]]);
    assert.deepEqual(await todos.moveSibling(ids[0], -1), { ok: true, moved: false, ids: [] }, "at the top: nothing happens");
    assert.equal(updates.length, 1);
    assert.equal((await todos.moveSibling(uuid(99), 1)).ok, false);

    const undo = new UndoManager(storage, { events });
    assert.equal((await undo.undo()).ok, true);
    assert.deepEqual(titles(), ["One", "Two", "Three"], "one undo step restores the order");
});

test("moving a subitem reorders only among its siblings", async () => {
    const { storage, todos, home } = await setup();
    const parent = (await todos.create({ title: "Parent", groupId: home.id })).todo;
    const k1 = (await todos.create({ title: "K1", groupId: home.id })).todo;
    const k2 = (await todos.create({ title: "K2", groupId: home.id })).todo;
    await storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, k1.id, parent.id); setParent(w, k2.id, parent.id); tx.putTodo(w[k1.id]); tx.putTodo(w[k2.id]); }, { label: "kids" });
    await todos.moveSibling(k2.id, -1);
    assert.deepEqual(siblingsOf(storage.getAllTodos(), k1.id).map((x) => x.title), ["K2", "K1"]);
    assert.deepEqual(siblingsOf(storage.getAllTodos(), parent.id).map((x) => x.title), ["Parent"]);
});

if (!isBrowser) {
    test.skip("the menu component", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createFindState } = await import("../../app/core/find-state.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createTodoTiles } = await import("../../app/components/todo-tiles.js");
    const { createItemMenu } = await import("../../app/components/item-menu.js");
    const { itemsInView } = await import("../../app/core/views.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount() {
        const base = await setup();
        const activeView = createActiveView({ storage: base.storage, settings: base.settings, events: base.events });
        const viewLayout = createViewLayout({ settings: base.settings, activeView, events: base.events });
        const find = createFindState({ settings: base.settings, events: base.events });
        const calls = [];
        const selected = [];
        base.events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail.id));
        const host = document.createElement("main");
        document.body.append(host);
        const source = () => itemsInView(base.storage.getAllTodos(), activeView.key(), base.storage.getGroups());
        let menu = null;
        const onActionMenu = (id, at, opener) => menu.open(id, at, opener);
        const table = createTodoTable({ host, todos: base.todos, storage: base.storage, events: base.events, viewLayout, source, nested: true, onActionMenu, onPreview: () => calls.push("preview") });
        const flows = {
            duplicate: { run: async (id, options) => { calls.push(["duplicate", id, options?.withOptions === true]); } },
            move: { run: async (id, groupId) => { calls.push(["move", id, groupId]); } },
            remove: { run: async (id) => { calls.push(["delete", id]); } }
        };
        const announced = [];
        menu = createItemMenu({ todos: base.todos, storage: base.storage, list: table, viewLayout, find, flows, announce: (text) => announced.push(text) });
        const labels = () => [...document.querySelectorAll(".context-menu button")].map((b) => b.textContent.trim());
        const button = (text) => [...document.querySelectorAll(".context-menu button")].find((b) => b.textContent.trim() === text);
        const rows = () => [...host.querySelectorAll(".item-row")];
        return { ...base, activeView, viewLayout, find, host, table, menu, calls, selected, announced, labels, button, rows, flows,
            cleanup: () => { document.querySelectorAll(".context-menu").forEach((x) => x.remove()); host.remove(); } };
    }
    const settle = () => sleep(20);

    test("AC-45 / AC-55: Shift+right-click, the ⋯ button and Menu / Shift+F10 open the same action menu; plain right-click opens the preview", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "One", groupId: m.home.id });
            await m.todos.create({ title: "Two", groupId: m.home.id });
            const row = m.rows()[0];
            const shiftEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, shiftKey: true, clientX: 60, clientY: 60 });
            row.dispatchEvent(shiftEvent);
            await settle();
            assert.equal(shiftEvent.defaultPrevented, true);
            const expected = ["Edit", "Duplicate", "Duplicate…", "Change state…", "Move to group…", "Move up", "Move down", "Delete"];
            assert.deepEqual(m.labels(), expected);
            assert.equal(document.querySelector(".context-menu").getAttribute("role"), "menu");
            assert.deepEqual(m.selected, [], "opening the menu does not select");
            document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            assert.equal(document.activeElement, row, "the focus returns to the item");

            const more = row.querySelector(".row-actions");
            assert.equal(more.getAttribute("aria-label"), "Actions for “One”");
            more.click();
            await settle();
            assert.deepEqual(m.labels(), expected);
            document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

            for (const init of [{ key: "ContextMenu" }, { key: "F10", shiftKey: true }]) {
                row.focus();
                row.dispatchEvent(new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }));
                await settle();
                assert.deepEqual(m.labels(), expected, JSON.stringify(init));
                document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            }
            row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }));
            assert.deepEqual(m.calls, ["preview"], "plain right-click: the preview, no menu");
            assert.equal(document.querySelector(".context-menu"), null);
        } finally { m.cleanup(); }
    });

    test("Edit, Duplicate, Duplicate… and Delete call the flows of the item", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "One", groupId: m.home.id });
            const act = async (label) => { m.rows()[0].querySelector(".row-actions").click(); await settle(); m.button(label).click(); await settle(); };
            await act("Edit");
            assert.deepEqual(m.selected, [todo.id]);
            await act("Duplicate");
            await act("Duplicate…");
            await act("Delete");
            assert.deepEqual(m.calls, [["duplicate", todo.id, false], ["duplicate", todo.id, true], ["delete", todo.id]]);
        } finally { m.cleanup(); }
    });

    test("Change state offers New, Opened and Done with the current one checked; choosing one changes the item and announces it", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "One", groupId: m.home.id, state: "new" });
            m.rows()[0].querySelector(".row-actions").click();
            await settle();
            m.button("Change state…").click();
            await settle();
            assert.deepEqual(m.labels(), ["✓ New", "Opened", "Done"]);
            assert.equal(document.querySelector(".context-menu").getAttribute("aria-label"), "Change state");
            m.button("Done").click();
            await sleep(60);
            assert.equal(m.todos.get(todo.id).state, "done");
            assert.ok(m.announced.includes("State: Done"));
        } finally { m.cleanup(); }
    });

    test("Move to group lists the groups with the current one checked and calls the move flow; a subitem's entry is disabled with the reason", async () => {
        const m = await mount();
        try {
            const { setParent: link } = await import("../../app/core/relationship-rules.js");
            const parent = (await m.todos.create({ title: "Parent", groupId: m.home.id })).todo;
            const kid = (await m.todos.create({ title: "Kid", groupId: m.home.id })).todo;
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); link(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "kid" });
            m.viewLayout.patch({ expanded: [parent.id] });
            m.rows()[0].querySelector(".row-actions").click();
            await settle();
            m.button("Move to group…").click();
            await settle();
            assert.deepEqual(m.labels(), ["✓ Home", "Work"]);
            m.button("Work").click();
            await settle();
            assert.deepEqual(m.calls, [["move", parent.id, m.work.id]]);

            m.rows()[1].querySelector(".row-actions").click();
            await settle();
            const entry = m.button("Move to group…");
            assert.equal(entry.getAttribute("aria-disabled"), "true");
            assert.equal(entry.title, "A subitem cannot be moved to another group. Detach it first.");
        } finally { m.cleanup(); }
    });

    test("AC-45: Move up and Move down reorder among the siblings in a group with manual order; the ends are disabled", async () => {
        const m = await mount();
        try {
            const ids = [];
            for (const title of ["One", "Two", "Three"]) ids.push((await m.todos.create({ title, groupId: m.home.id })).todo.id);
            const names = () => [...m.host.querySelectorAll(".item-title")].map((x) => x.textContent);
            m.rows()[0].querySelector(".row-actions").click();
            await settle();
            assert.equal(m.button("Move up").disabled, true, "first item: no Move up");
            assert.equal(m.button("Move down").disabled, false);
            m.button("Move down").click();
            await sleep(60);
            assert.deepEqual(names(), ["Two", "One", "Three"]);
            assert.ok(m.announced.includes("Moved down"));
            m.rows()[2].querySelector(".row-actions").click();
            await settle();
            assert.equal(m.button("Move down").disabled, true, "last item: no Move down");
            m.button("Move up").click();
            await sleep(60);
            assert.deepEqual(names(), ["Two", "Three", "One"]);
        } finally { m.cleanup(); }
    });

    test("with a sort column or a search the reorder entries are disabled with the reason and 'Use manual order' fixes it in one click; virtual views do not offer them", async () => {
        const m = await mount();
        try {
            for (const title of ["One", "Two"]) await m.todos.create({ title, groupId: m.home.id });
            m.viewLayout.patch({ sort: { column: "title", direction: "asc" } });
            m.rows()[0].querySelector(".row-actions").click();
            await settle();
            const up = m.button("Move up");
            assert.equal(up.getAttribute("aria-disabled"), "true");
            assert.equal(up.title, "Switch the sort to Manual order to reorder");
            assert.ok(m.button("Use manual order"));
            m.button("Use manual order").click();
            await settle();
            assert.equal(m.viewLayout.get().sort, "manual");

            m.find.setText("one");
            m.rows()[0].querySelector(".row-actions").click();
            await settle();
            assert.equal(m.button("Move down").title, "Reordering is not available in search results. Clear the search and use Manual order.");
            m.button("Use manual order").click();
            await settle();
            assert.equal(m.find.active(), false, "the search is cleared");

            m.activeView.set("view:all");
            m.rows()[0].querySelector(".row-actions").click();
            await settle();
            assert.deepEqual(m.labels(), ["Edit", "Duplicate", "Duplicate…", "Change state…", "Move to group…", "Delete"]);
        } finally { m.cleanup(); }
    });

    test("tiles have the ⋯ button, Shift+right-click and the Menu key too", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Tile one", groupId: m.home.id });
            const tileHost = document.createElement("div");
            m.host.append(tileHost);
            const source = () => itemsInView(m.storage.getAllTodos(), m.activeView.key(), m.storage.getGroups());
            createTodoTiles({ host: tileHost, todos: m.todos, storage: m.storage, events: m.events, viewLayout: m.viewLayout, settings: m.settings, activeView: m.activeView, source, onActionMenu: (id, at, opener) => m.menu.open(id, at, opener) });
            const tile = tileHost.querySelector(".tile");
            tile.querySelector(".row-actions").click();
            await settle();
            assert.equal(m.labels()[0], "Edit");
            document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            tile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, shiftKey: true, clientX: 30, clientY: 30 }));
            await settle();
            assert.equal(m.labels()[0], "Edit");
            document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            const grid = tileHost.querySelector(".todo-tiles");
            grid.focus();
            grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true }));
            await settle();
            assert.equal(m.labels()[0], "Edit");
        } finally { m.cleanup(); }
    });
}
