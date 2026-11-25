// The table view (features 4.1, 4.3): sorting and rows (pure), the layout store, and the table component. AC-18, AC-84, AC-78 (layout part).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { comparator, defaultSort, directChildStats, flatRows, hasDirectChildren, isValidSort, sortItems, subitemCount, treeRows } from "../../app/core/view-rows.js";
import { createViewLayout, MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from "../../app/core/view-layout.js";
import { createActiveView } from "../../app/core/active-view.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("Table");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mk = (n, fields = {}) => ({ ...createTodo({ groupId: uuid(900), title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: `2026-11-0${(n % 9) + 1}T10:00:00.000Z` }) });
const titles = (list) => list.map((x) => (x.todo ?? x).title);

test("sorting: title is accent- and case-insensitive and natural, priority/created/modified/state compare as expected, both directions", () => {
    const items = [mk(1, { title: "éclair" }), mk(2, { title: "Zebra" }), mk(3, { title: "apple 10" }), mk(4, { title: "Apple 2" })];
    assert.deepEqual(titles(sortItems(items, { column: "title", direction: "asc" })), ["Apple 2", "apple 10", "éclair", "Zebra"]);
    assert.deepEqual(titles(sortItems(items, { column: "title", direction: "desc" })), ["Zebra", "éclair", "apple 10", "Apple 2"]);
    const p = [mk(1, { priority: 2 }), mk(2, { priority: 4 }), mk(3, { priority: 0 })];
    assert.deepEqual(p.map((x) => x.priority), [2, 4, 0]);
    assert.deepEqual(sortItems(p, { column: "priority", direction: "desc" }).map((x) => x.priority), [4, 2, 0]);
    const s = [mk(1, { state: "done" }), mk(2, { state: "new" }), mk(3, { state: "opened" })];
    assert.deepEqual(sortItems(s, { column: "state", direction: "asc" }).map((x) => x.state), ["new", "opened", "done"], "New, Opened, Done");
    const d = [mk(5), mk(2), mk(7)];
    assert.deepEqual(sortItems(d, { column: "created", direction: "asc" }).map((x) => x.id), [uuid(2), uuid(5), uuid(7)]);
    assert.deepEqual(sortItems(d, { column: "modified", direction: "desc" }).map((x) => x.id), [uuid(7), uuid(5), uuid(2)]);
});

test("manual order is the stored position; ties fall back to the creation time and id; the input is never changed", () => {
    const a = mk(1, { sortOrder: 2048 });
    const b = mk(2, { sortOrder: 1024 });
    const c = mk(3, { sortOrder: 1024 });
    const input = [a, b, c];
    assert.deepEqual(sortItems(input, "manual").map((x) => x.id), [uuid(2), uuid(3), uuid(1)]);
    assert.deepEqual(input.map((x) => x.id), [uuid(1), uuid(2), uuid(3)], "not changed");
    const tie = [mk(1, { priority: 1 }), mk(2, { priority: 1 }), mk(3, { priority: 1 })];
    assert.deepEqual(sortItems(tie, { column: "priority", direction: "desc" }).map((x) => x.id), [uuid(1), uuid(2), uuid(3)], "stable: manual order breaks ties");
    assert.equal(typeof comparator("manual"), "function");
});

test("sort values: valid ones are recognized; the default is manual for a group and modified newest first for a virtual view", () => {
    for (const ok of ["manual", { column: "title", direction: "asc" }, { column: "state", direction: "desc" }]) assert.equal(isValidSort(ok), true);
    for (const bad of [null, "title", { column: "color", direction: "asc" }, { column: "title" }, { column: "title", direction: "up" }, 5]) assert.equal(isValidSort(bad), false);
    assert.equal(defaultSort(false), "manual");
    assert.deepEqual(defaultSort(true), { column: "modified", direction: "desc" });
});

test("flat rows list every item once; tree rows nest children under their parent and sort among siblings only", () => {
    const parent = mk(1, { title: "B parent", sortOrder: 1024 });
    const kidZ = mk(2, { title: "Z kid", parentId: parent.id, sortOrder: 1024 });
    const kidA = mk(3, { title: "A kid", parentId: parent.id, sortOrder: 2048 });
    const other = mk(4, { title: "A other", sortOrder: 2048 });
    const items = [kidZ, other, parent, kidA];
    assert.deepEqual(titles(flatRows(items, "manual")), ["B parent", "Z kid", "A kid", "A other"].sort((x, y) => items.find((i) => i.title === x).sortOrder - items.find((i) => i.title === y).sortOrder || 0));
    const sort = { column: "title", direction: "asc" };
    const rows = treeRows(items, sort, { expanded: new Set([parent.id]) });
    assert.deepEqual(titles(rows), ["A other", "B parent", "A kid", "Z kid"], "the children stay under their parent, sorted among themselves");
    assert.deepEqual(rows.map((r) => r.depth), [0, 0, 1, 1]);
    assert.deepEqual(rows.map((r) => r.hasChildren), [false, true, false, false]);
    assert.deepEqual([rows[1].childCount, rows[1].expanded], [2, true]);
});

test("tree rows: a collapsed parent hides its children and shows how many match inside; forceExpanded opens it for a search without being saved", () => {
    const parent = mk(1, { title: "P" });
    const k1 = mk(2, { title: "K1", parentId: parent.id });
    const k2 = mk(3, { title: "K2", parentId: parent.id });
    const gk = mk(4, { title: "GK", parentId: k1.id });
    const items = [parent, k1, k2, gk];
    const collapsed = treeRows(items, "manual", { matches: new Set([k2.id, gk.id]) });
    assert.deepEqual(titles(collapsed), ["P"]);
    assert.deepEqual([collapsed[0].expanded, collapsed[0].matchInside], [false, 2], "the badge counts matches at every level inside");
    const forced = treeRows(items, "manual", { forceExpanded: new Set([parent.id, k1.id]), matches: new Set([gk.id]) });
    assert.deepEqual(titles(forced), ["P", "K1", "GK", "K2"]);
    assert.ok(forced.every((r) => r.matchInside === 0), "open parents show no badge");
    const greyed = treeRows(items, "manual", { forceExpanded: new Set([parent.id]), greyedIds: new Set([parent.id]) });
    assert.equal(greyed[0].greyed, true);
});

test("tree rows: an item whose parent is not in the list becomes a top-level row; a damaged cycle never loops", () => {
    const orphan = mk(1, { title: "Orphan", parentId: uuid(999) });
    assert.deepEqual(treeRows([orphan], "manual").map((r) => r.depth), [0]);
    const a = mk(2, { parentId: uuid(3) });
    const b = mk(3, { parentId: uuid(2) });
    const rows = treeRows([a, b], "manual", { expanded: new Set([a.id, b.id]) });
    assert.ok(rows.length <= 2);
});

test("AC-84: counting rules: direct children with done count, every subitem at any level for the status bar, 'has subitems' means a direct child", () => {
    const root = mk(1);
    const k1 = mk(2, { parentId: root.id, state: "done" });
    const k2 = mk(3, { parentId: root.id, state: "opened" });
    const gk = mk(4, { parentId: k1.id });
    const solo = mk(5);
    const todos = Object.fromEntries([root, k1, k2, gk, solo].map((x) => [x.id, x]));
    assert.deepEqual(directChildStats(todos, root.id), { count: 2, done: 1 });
    assert.deepEqual(directChildStats(todos, k1.id), { count: 1, done: 0 }, "grandchildren are not counted at the root");
    assert.equal(subitemCount(Object.values(todos)), 3, "k1, k2 and gk are subitems at some level");
    assert.deepEqual([hasDirectChildren(todos, root.id), hasDirectChildren(todos, k1.id), hasDirectChildren(todos, solo.id), hasDirectChildren(todos, gk.id)], [true, true, false, false]);
});

async function openTab() {
    const events = createEventBus();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
    await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events });
    const activeView = createActiveView({ storage, settings, events });
    return { storage, settings, events, inbox, todos, activeView, groups: new GroupManager(storage, { events }), viewLayout: createViewLayout({ settings, activeView, events }) };
}

test("the view layout: defaults per kind of view, changes are kept per view, reset affects one view, invalid stored values fall back", async () => {
    const { viewLayout, activeView, settings, inbox, events } = await openTab();
    const changed = [];
    events.on(EVENTS.LAYOUT_CHANGED, (detail) => changed.push(detail.key));
    const group = viewLayout.get();
    assert.deepEqual([group.mode, group.sort, group.virtual, group.expanded.size], ["list", "manual", false, 0]);
    assert.deepEqual(viewLayout.get("view:all").sort, { column: "modified", direction: "desc" });

    viewLayout.patch({ sort: { column: "title", direction: "asc" }, mode: "tiles", expanded: ["a", "b"] });
    assert.deepEqual(viewLayout.get().sort, { column: "title", direction: "asc" });
    assert.equal(viewLayout.get().mode, "tiles");
    assert.deepEqual([...viewLayout.get().expanded], ["a", "b"]);
    assert.equal(viewLayout.get("view:all").mode, "list", "another view is untouched");
    viewLayout.patch({ sort: { column: "state", direction: "desc" } }, "view:all");
    viewLayout.reset();
    assert.deepEqual([viewLayout.get().sort, viewLayout.get().mode], ["manual", "list"], "reset: this view is back to its defaults");
    assert.deepEqual(viewLayout.get("view:all").sort, { column: "state", direction: "desc" }, "other views keep theirs");
    assert.deepEqual(changed, [`group:${inbox.id}`, "view:all", `group:${inbox.id}`]);

    settings.setUiState({ views: { [`group:${inbox.id}`]: { sort: "sideways", mode: "grid", expanded: "x", columns: { nonsense: { width: 1 }, state: { width: 99999, hidden: true }, title: { hidden: true }, links: { width: 3 } } } } });
    const damaged = viewLayout.get();
    assert.deepEqual([damaged.sort, damaged.mode, damaged.expanded.size], ["manual", "list", 0]);
    assert.deepEqual(damaged.columns, { state: { width: MAX_COLUMN_WIDTH, hidden: true }, title: { width: null, hidden: true }, links: { width: MIN_COLUMN_WIDTH, hidden: false } });
    assert.equal(viewLayout.columnsOf(damaged).find((c) => c.id === "title").hidden, false, "the title column cannot be hidden");
    assert.ok(activeView);
});

test("the Group column exists only in the virtual views; it is shown by default there and can be hidden", async () => {
    const { viewLayout } = await openTab();
    assert.deepEqual(viewLayout.columnsOf(viewLayout.get()).map((c) => c.id), ["color", "title", "priority", "state", "modified", "links"]);
    const virtual = viewLayout.get("view:done");
    assert.deepEqual(viewLayout.columnsOf(virtual).map((c) => c.id), ["color", "title", "priority", "state", "modified", "links", "group"]);
    assert.equal(viewLayout.columnsOf(virtual).find((c) => c.id === "group").hidden, false);
    viewLayout.patch({ columns: { group: { hidden: true } } }, "view:done");
    assert.equal(viewLayout.columnsOf(viewLayout.get("view:done")).find((c) => c.id === "group").hidden, true);
});

if (!isBrowser) {
    test.skip("the table component", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createViewToolbar } = await import("../../app/components/view-toolbar.js");
    const { itemsInView } = await import("../../app/core/views.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    // The test page has no application styles; layout measurements need them.
    async function withStyles(fn) {
        const links = ["theme.css", "main.css", "layout.css"].map((name) => Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL(`../../app/styles/${name}`, import.meta.url).href }));
        await Promise.all(links.map((link) => new Promise((resolve, reject) => { link.onload = resolve; link.onerror = reject; document.head.append(link); })));
        try { return await fn(); } finally { for (const link of links) link.remove(); }
    }

    async function mount({ nested = false } = {}) {
        const tab = await openTab();
        const host = document.createElement("main");
        document.body.append(host);
        const announced = [];
        const toolbar = createViewToolbar({ host, viewLayout: tab.viewLayout, events: tab.events, announce: (x) => announced.push(x) });
        const table = createTodoTable({ host, todos: tab.todos, storage: tab.storage, events: tab.events, viewLayout: tab.viewLayout, nested,
            source: () => itemsInView(tab.storage.getAllTodos(), tab.activeView.key(), tab.storage.getGroups()), onHeaderMenu: (event, anchor) => toolbar.openColumnsMenu(anchor, anchor) });
        const rows = () => [...host.querySelectorAll(".item-row")];
        const order = () => rows().map((r) => r.querySelector(".item-title").textContent);
        return { ...tab, host, table, toolbar, announced, rows, order, cleanup: () => { document.querySelectorAll(".context-menu").forEach((m) => m.remove()); host.remove(); } };
    }

    test("AC-18: the table is a treegrid with the columns color, title, priority, state, modified and links; each cell shows its value", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Pay <b>rent</b>", priority: 3, state: "new", color: "#ffd700", urls: [] });
            await m.todos.create({ title: "Plain" });
            const grid = m.host.querySelector('[role="treegrid"]');
            assert.ok(grid);
            assert.deepEqual([...grid.querySelectorAll('[role="columnheader"]')].map((c) => c.dataset.column), ["color", "title", "priority", "state", "modified", "links"]);
            const row = m.rows().find((r) => r.dataset.id === todo.id);
            assert.equal(row.getAttribute("role"), "row");
            assert.equal(row.getAttribute("aria-level"), "1");
            const cells = [...row.querySelectorAll('[role="gridcell"]')];
            assert.equal(cells.length, 6);
            assert.equal(cells[0].querySelector(".cell-swatch").style.backgroundColor, "rgb(255, 215, 0)");
            assert.equal(cells[0].querySelector(".cell-swatch").getAttribute("aria-label"), "Color #ffd700");
            assert.equal(cells[1].querySelector(".item-title").textContent, "Pay <b>rent</b>", "titles are text");
            assert.equal(cells[1].querySelector("b"), null);
            assert.equal(cells[1].querySelector(".item-title").title, "Pay <b>rent</b>", "the full title is the tooltip");
            assert.deepEqual([cells[2].textContent, cells[3].textContent], ["High", "New"]);
            assert.equal(cells[4].querySelector("time").getAttribute("datetime"), todo.modifiedAt);
            assert.ok(cells[4].textContent.length > 5);
            assert.equal(cells[5].getAttribute("aria-label"), "0 links");
            assert.equal(m.rows().find((r) => r.dataset.id !== todo.id).querySelector(".cell-swatch").classList.contains("is-default"), true);
        } finally { m.cleanup(); }
    });

    test("AC-18: header buttons sort by title, priority, state and modified (aria-sort, direction toggles); the choice is stored for this view only", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Banana", priority: 1, state: "done" });
            await m.todos.create({ title: "apple", priority: 4, state: "new" });
            await m.todos.create({ title: "Cherry", priority: 2, state: "opened" });
            const header = (column) => m.host.querySelector(`[data-column="${column}"]`);
            assert.deepEqual(m.order(), ["Banana", "apple", "Cherry"], "manual order: creation order");
            assert.equal(header("title").getAttribute("aria-sort"), "none");

            header("title").querySelector(".col-sort").click();
            assert.deepEqual(m.order(), ["apple", "Banana", "Cherry"]);
            assert.equal(header("title").getAttribute("aria-sort"), "ascending");
            header("title").querySelector(".col-sort").click();
            assert.deepEqual(m.order(), ["Cherry", "Banana", "apple"]);
            assert.equal(header("title").getAttribute("aria-sort"), "descending");
            header("priority").querySelector(".col-sort").click();
            assert.deepEqual(m.order(), ["Banana", "Cherry", "apple"], "priority ascending");
            assert.equal(header("title").getAttribute("aria-sort"), "none", "only one column is sorted");
            header("state").querySelector(".col-sort").click();
            assert.deepEqual(m.order(), ["apple", "Cherry", "Banana"], "New, Opened, Done");
            header("modified").querySelector(".col-sort").click();
            assert.equal(header("modified").getAttribute("aria-sort"), "ascending");
            assert.equal(header("color").getAttribute("aria-sort"), null, "color and links are not sortable");
            assert.equal(header("links").querySelector(".col-sort"), null);

            assert.deepEqual(m.viewLayout.get().sort, { column: "modified", direction: "asc" });
            assert.equal(m.viewLayout.get("view:all").sort.column, "modified", "another view has its own (default) sort");
            assert.equal(m.settings.getUiState().views[`group:${m.inbox.id}`].sort.column, "modified", "stored in uiState.views");
        } finally { m.cleanup(); }
    });

    test("the sort control offers manual order, title, priority, date created, date modified and state with a direction button", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "B" });
            await m.todos.create({ title: "A" });
            const select = m.host.querySelector("#sort-select");
            assert.deepEqual([...select.options].map((o) => o.textContent), ["Manual order", "Title", "Priority", "Date created", "Date modified", "State"]);
            assert.equal(select.value, "manual");
            const direction = m.host.querySelector(".toolbar-direction");
            assert.equal(direction.disabled, true, "manual order has no direction");
            select.value = "title";
            select.dispatchEvent(new Event("change", { bubbles: true }));
            assert.deepEqual(m.order(), ["A", "B"]);
            assert.equal(direction.disabled, false);
            direction.click();
            assert.deepEqual(m.order(), ["B", "A"]);
            assert.ok(m.announced.includes("Sorted by Title") && m.announced.includes("Descending"));
            select.value = "created";
            select.dispatchEvent(new Event("change", { bubbles: true }));
            assert.deepEqual(m.viewLayout.get().sort, { column: "created", direction: "desc" }, "dates start newest first");
            select.value = "manual";
            select.dispatchEvent(new Event("change", { bubbles: true }));
            assert.deepEqual(m.order(), ["B", "A"], "manual order again");
            assert.equal(m.viewLayout.get().sort, "manual");
        } finally { m.cleanup(); }
    });

    test("virtual views sort by modified date newest first and show the Group column", async () => {
        const m = await mount();
        try {
            const work = (await m.groups.create({ name: "Work" })).group;
            await m.todos.create({ title: "Old", groupId: m.inbox.id });
            await sleep(5);
            await m.todos.create({ title: "Newer", groupId: work.id });
            m.activeView.set("view:all");
            assert.deepEqual(m.order(), ["Newer", "Old"]);
            const headers = [...m.host.querySelectorAll('[role="columnheader"]')].map((c) => c.dataset.column);
            assert.equal(headers.at(-1), "group");
            assert.deepEqual([...m.host.querySelectorAll(".cell-group")].map((c) => c.textContent), ["Work", "Inbox"]);
            assert.equal(m.host.querySelector('[data-column="modified"]').getAttribute("aria-sort"), "descending");
        } finally { m.cleanup(); }
    });

    test("columns: resizing with the keyboard stores the width; the Columns menu hides and shows columns; Reset restores this view's layout", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "One" });
            const handle = m.host.querySelector('[data-column="modified"] .col-resize');
            assert.equal(handle.getAttribute("role"), "separator");
            handle.focus();
            const before = m.viewLayout.columnsOf(m.viewLayout.get()).find((c) => c.id === "modified").width;
            handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
            const grew = m.viewLayout.get().columns.modified.width;
            assert.ok(grew > before - 10, `${grew} vs ${before}`);
            assert.ok(m.host.querySelector(".todo-table").style.getPropertyValue("--cols").includes(`${grew}px`), "the grid follows");

            m.host.querySelector(".toolbar-columns").click();
            await sleep(20);
            const items = [...document.querySelectorAll(".context-menu button")];
            assert.deepEqual(items.map((b) => b.textContent.trim()), ["✓ Color", "✓ Priority", "✓ State", "✓ Modified", "✓ Links", "Reset this view's layout"]);
            assert.equal(items[0].getAttribute("role"), "menuitemcheckbox");
            items.find((b) => b.textContent.includes("Links")).click();
            await sleep(20);
            assert.deepEqual([...m.host.querySelectorAll('[role="columnheader"]')].map((c) => c.dataset.column), ["color", "title", "priority", "state", "modified"]);
            assert.equal(m.host.querySelectorAll(".item-row:first-child [role=gridcell]").length, 5);
            assert.ok(m.announced.includes("Column Links hidden"));

            m.host.querySelector(".toolbar-columns").click();
            await sleep(20);
            [...document.querySelectorAll(".context-menu button")].find((b) => b.textContent.includes("Reset")).click();
            await sleep(20);
            assert.equal(m.host.querySelectorAll('[role="columnheader"]').length, 6, "reset: all columns again");
            assert.deepEqual(m.viewLayout.get().columns, {});
            assert.ok(m.announced.includes("The layout of this view was reset."));
        } finally { m.cleanup(); }
    });

    test("the header's context menu (right-click, Shift+F10) opens the same column menu", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "One" });
            m.host.querySelector(".todo-head").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
            await sleep(20);
            assert.ok([...document.querySelectorAll(".context-menu button")].some((b) => b.textContent.includes("Reset this view's layout")));
            document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            const head = m.host.querySelector('[data-column="state"]');
            head.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
            await sleep(20);
            assert.ok(document.querySelector(".context-menu"));
        } finally { m.cleanup(); }
    });

    test("rows: a click selects and opens the editor, the keyboard moves with the arrows and Enter opens; one tab stop; deleted rows give the focus on", async () => {
        const m = await mount();
        try {
            const ids = [];
            for (const title of ["One", "Two", "Three"]) ids.push((await m.todos.create({ title })).todo.id);
            const selected = [];
            m.events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail.id));
            assert.equal(m.rows().filter((r) => r.tabIndex === 0).length, 1, "one tab stop");
            m.rows()[1].click();
            assert.deepEqual(selected, [ids[1]]);
            assert.equal(m.rows()[1].getAttribute("aria-selected"), "true");
            assert.equal(m.rows()[1].tabIndex, 0, "the selected row is the tab stop");

            m.rows()[0].focus();
            m.rows()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
            assert.equal(document.activeElement, m.rows()[1]);
            document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
            assert.equal(document.activeElement, m.rows()[2]);
            document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
            assert.equal(selected.at(-1), ids[2]);
            document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
            assert.equal(document.activeElement, m.rows()[0]);

            assert.deepEqual(m.table.ids(), ids);
            await m.todos.remove(ids[2]);
            m.table.focusAfterRemoval(2);
            assert.equal(document.activeElement, m.rows()[1], "the previous row gets the focus");
        } finally { m.cleanup(); }
    });

    test("an empty view shows the empty text instead of the table body", async () => {
        const m = await mount();
        try {
            assert.equal(m.host.querySelector(".placeholder").hidden, false);
            assert.equal(m.host.querySelector(".placeholder").textContent, "No items yet. Create your first TODO with the + New TODO button.");
            await m.todos.create({ title: "x" });
            assert.equal(m.host.querySelector(".placeholder").hidden, true);
        } finally { m.cleanup(); }
    });

    test("AC-85: a 1,024-character title is cut with an ellipsis and keeps the row height; the full text is the tooltip", () => withStyles(async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Short" });
            await m.todos.create({ title: "w".repeat(1024) });
            const heights = m.rows().map((r) => Math.round(r.getBoundingClientRect().height));
            assert.equal(heights[0], heights[1], "a long title does not change the row height");
            const long = m.host.querySelectorAll(".item-title")[1];
            assert.equal(long.title.length, 1024);
            assert.equal(getComputedStyle(long).textOverflow, "ellipsis");
            assert.equal(getComputedStyle(long).whiteSpace, "nowrap");
        } finally { m.cleanup(); }
    }));

    test("4.3: nested rows: subitems appear under their parent only when expanded; the toggle and aria-expanded follow; the expanded set is stored per view", async () => {
        const m = await mount({ nested: true });
        try {
            const { setParent } = await import("../../app/core/relationship-rules.js");
            const parent = (await m.todos.create({ title: "Parent" })).todo;
            const kid = (await m.todos.create({ title: "Kid" })).todo;
            await m.todos.create({ title: "Alone" });
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "parent" });
            m.events.emit(EVENTS.TODO_UPDATED, {});
            assert.deepEqual(m.order(), ["Parent", "Alone"], "collapsed by default");
            const parentRow = m.rows()[0];
            assert.equal(parentRow.getAttribute("aria-expanded"), "false");
            parentRow.querySelector(".row-toggle").click();
            assert.deepEqual(m.order(), ["Parent", "Kid", "Alone"]);
            assert.equal(m.rows()[0].getAttribute("aria-expanded"), "true");
            assert.equal(m.rows()[1].getAttribute("aria-level"), "2");
            assert.equal(m.rows()[2].getAttribute("aria-expanded"), null, "a leaf has no aria-expanded");
            assert.deepEqual([...m.viewLayout.get().expanded], [parent.id]);
            assert.deepEqual(m.settings.getUiState().views[`group:${m.inbox.id}`].expanded, [parent.id]);
            m.rows()[0].querySelector(".row-toggle").click();
            assert.deepEqual(m.order(), ["Parent", "Alone"]);
        } finally { m.cleanup(); }
    });

    test("4.3: Right expands, Right again enters the first child, Left on a child goes to its parent, Left on an open parent collapses; works in virtual views", async () => {
        const m = await mount({ nested: true });
        try {
            const { setParent } = await import("../../app/core/relationship-rules.js");
            const parent = (await m.todos.create({ title: "Parent" })).todo;
            const kid = (await m.todos.create({ title: "Kid" })).todo;
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "parent" });
            m.events.emit(EVENTS.TODO_UPDATED, {});
            const key = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
            m.rows()[0].focus();
            key("ArrowRight");
            assert.deepEqual(m.order(), ["Parent", "Kid"], "Right expands");
            assert.equal(document.activeElement.dataset.id, parent.id, "the focus stays on the parent");
            key("ArrowRight");
            assert.equal(document.activeElement.dataset.id, kid.id, "Right on an open parent enters the first child");
            key("ArrowLeft");
            assert.equal(document.activeElement.dataset.id, parent.id, "Left on a child goes to its parent");
            key("ArrowLeft");
            assert.deepEqual(m.order(), ["Parent"], "Left on an open parent collapses it");
            m.activeView.set("view:all");
            m.rows()[0].focus();
            key("ArrowRight");
            assert.equal(m.order().length, 2, "in a virtual view the children stay under their parent");
        } finally { m.cleanup(); }
    });
}
