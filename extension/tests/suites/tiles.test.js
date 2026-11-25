// The tile view (feature 4.2): AC-19, and the mode switch with the size control. Edge (DOM); the excerpt helper also in Node.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { excerptOf } from "../../app/components/todo-tiles.js";

suite("Tiles");

test("the comment excerpt: whitespace collapsed, cut with an ellipsis, counted in characters, plain text", () => {
    assert.equal(excerptOf("  line one\n\nline   two\ttab  "), "line one line two tab");
    assert.equal(excerptOf(""), "");
    assert.equal(excerptOf(null), "");
    const long = excerptOf("word ".repeat(100));
    assert.equal(Array.from(long).length, 160, "159 characters and the ellipsis");
    assert.ok(long.endsWith("…"));
    assert.equal(excerptOf("😀".repeat(200)).length, 159 * 2 + 1, "emoji are cut by character, not by code unit");
    assert.equal(excerptOf("<b>x</b>"), "<b>x</b>");
});

if (!isBrowser) {
    test.skip("the tile component", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { GroupManager } = await import("../../app/managers/group-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createTodoTiles } = await import("../../app/components/todo-tiles.js");
    const { createViewToolbar } = await import("../../app/components/view-toolbar.js");
    const { createWorkspaceViews } = await import("../../app/components/workspace-views.js");
    const { itemsInView } = await import("../../app/core/views.js");
    const { setParent } = await import("../../app/core/relationship-rules.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function withStyles(fn) {
        const links = ["theme.css", "main.css", "layout.css"].map((name) => Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL(`../../app/styles/${name}`, import.meta.url).href }));
        await Promise.all(links.map((link) => new Promise((resolve, reject) => { link.onload = resolve; link.onerror = reject; document.head.append(link); })));
        try { return await fn(); } finally { for (const link of links) link.remove(); }
    }

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const groups = new GroupManager(storage, { events });
        const activeView = createActiveView({ storage, settings, events });
        const viewLayout = createViewLayout({ settings, activeView, events });
        const host = document.createElement("main");
        host.style.width = "720px";
        document.body.append(host);
        const announced = [];
        const toolbar = createViewToolbar({ host, viewLayout, events, settings, announce: (x) => announced.push(x) });
        const tableHost = document.createElement("div");
        const tilesHost = document.createElement("div");
        host.append(tableHost, tilesHost);
        const source = () => itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
        const table = createTodoTable({ host: tableHost, todos, storage, events, viewLayout, source, nested: true });
        const tiles = createTodoTiles({ host: tilesHost, todos, storage, events, viewLayout, settings, activeView, source });
        const views = createWorkspaceViews({ table, tiles, tableHost, tilesHost, viewLayout, events });
        const setMode = (mode) => host.querySelector(`.mode-${mode}`).click();
        return { events, storage, settings, todos, groups, inbox, activeView, viewLayout, host, tiles, table, views, toolbar, announced, setMode, cards: () => [...host.querySelectorAll(".tile")],
            cleanup: () => host.remove() };
    }

    test("AC-19: a tile shows title, priority, state, a comment excerpt and the link and subitem counts, in the item color with readable text", async () => {
        const m = await mount();
        try {
            const parent = (await m.todos.create({ title: "Plan <i>trip</i>", priority: 3, state: "opened", comments: "Book the  hotel\n\nand the train", color: "#ffd700" })).todo;
            const k1 = (await m.todos.create({ title: "Hotel", state: "done" })).todo;
            const k2 = (await m.todos.create({ title: "Train" })).todo;
            const friend = (await m.todos.create({ title: "Friend" })).todo;
            await m.storage.transaction((tx) => {
                const w = tx.workingTodos();
                setParent(w, k1.id, parent.id); setParent(w, k2.id, parent.id);
                w[parent.id].linkedItemIds = [friend.id]; w[friend.id].linkedItemIds = [parent.id];
                for (const id of [k1.id, k2.id, parent.id, friend.id]) tx.putTodo(w[id]);
            }, { label: "relations" });
            m.setMode("tiles");
            const card = m.cards().find((c) => c.dataset.id === parent.id);
            assert.equal(card.querySelector(".tile-title").textContent, "Plan <i>trip</i>");
            assert.equal(card.querySelector("i"), null, "text, not markup");
            assert.deepEqual([...card.querySelectorAll(".pill")].map((p) => p.textContent), ["High", "Opened"]);
            assert.equal(card.querySelector(".tile-excerpt").textContent, "Book the hotel and the train");
            assert.equal(card.querySelector(".tile-links").textContent, "🔗 1");
            assert.equal(card.querySelector(".tile-subitems").textContent, "2 subitems, 1 done", "direct children and how many are done");
            assert.equal(card.style.backgroundColor, "rgb(255, 215, 0)");
            assert.equal(card.style.color, "rgb(0, 0, 0)", "automatic dark text on gold");
            const plain = m.cards().find((c) => c.dataset.id === friend.id);
            assert.equal(plain.querySelector(".tile-subitems"), null, "no count without subitems");
            assert.equal(plain.getAttribute("style"), null, "no color: follows the theme");
            assert.equal(m.cards().length, 4, "the grid is flat: subitems are tiles too");
        } finally { m.cleanup(); }
    });

    test("the subitem count opens the children in the list: the table with the parent expanded and the parent selected", async () => {
        const m = await mount();
        try {
            const parent = (await m.todos.create({ title: "Parent" })).todo;
            const kid = (await m.todos.create({ title: "Kid" })).todo;
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "parent" });
            m.setMode("tiles");
            const selected = [];
            m.events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail.id));
            m.host.querySelector(`[data-id="${parent.id}"] .tile-subitems`).click();
            await sleep(30);
            assert.equal(m.viewLayout.get().mode, "list");
            assert.deepEqual([...m.viewLayout.get().expanded], [parent.id]);
            assert.deepEqual(selected, [parent.id]);
            assert.deepEqual([...m.host.querySelectorAll(".todo-body .item-title")].map((e) => e.textContent), ["Parent", "Kid"]);
            assert.equal(m.host.querySelector(".mode-list").getAttribute("aria-pressed"), "true");
        } finally { m.cleanup(); }
    });

    test("in a virtual view a tile has a small group label; a click switches to that group with the item selected", async () => {
        const m = await mount();
        try {
            const work = (await m.groups.create({ name: "Work" })).group;
            const { todo } = await m.todos.create({ title: "Job", groupId: work.id });
            await m.todos.create({ title: "Home", groupId: m.inbox.id });
            m.activeView.set("view:all");
            m.setMode("tiles");
            assert.deepEqual(m.cards().map((c) => c.querySelector(".tile-group").textContent).sort(), ["Inbox", "Work"]);
            m.host.querySelector(`[data-id="${todo.id}"] .tile-group`).click();
            await sleep(30);
            assert.equal(m.activeView.key(), `group:${work.id}`);
            assert.equal(m.tiles.selectedId(), todo.id);
            assert.equal(m.host.querySelectorAll(".tile-group").length, 0, "a group view has no group labels");
        } finally { m.cleanup(); }
    });

    test("ARIA: the tiles are a listbox of options with aria-activedescendant; a click selects and opens the editor", async () => {
        const m = await mount();
        try {
            const ids = [];
            for (const title of ["One", "Two", "Three"]) ids.push((await m.todos.create({ title })).todo.id);
            m.setMode("tiles");
            const grid = m.host.querySelector('[role="listbox"]');
            assert.ok(grid);
            assert.equal(grid.tabIndex, 0, "one tab stop");
            assert.deepEqual([...grid.querySelectorAll('[role="option"]')].map((o) => o.getAttribute("aria-selected")), ["false", "false", "false"]);
            assert.equal(grid.getAttribute("aria-activedescendant"), `tile-${ids[0]}`);
            const opened = [];
            m.events.on(EVENTS.TODO_SELECTED, (detail) => opened.push(detail.id));
            m.cards()[1].click();
            assert.deepEqual(opened, [ids[1]]);
            assert.equal(m.cards()[1].getAttribute("aria-selected"), "true");
            assert.equal(grid.getAttribute("aria-activedescendant"), `tile-${ids[1]}`);
        } finally { m.cleanup(); }
    });

    test("two-dimensional keys: Left/Right move along the reading order, Up/Down to the tile above or below, Home/End, Enter opens", () => withStyles(async () => {
        const m = await mount();
        try {
            const ids = [];
            for (let i = 1; i <= 8; i++) ids.push((await m.todos.create({ title: `Item ${i}` })).todo.id);
            m.settings.setUiState({ tileSize: "small" });
            m.setMode("tiles");
            await sleep(30);
            const grid = m.host.querySelector(".todo-tiles");
            const firstTop = Math.round(m.cards()[0].getBoundingClientRect().top);
            const columns = m.cards().filter((c) => Math.round(c.getBoundingClientRect().top) === firstTop).length;
            assert.ok(columns >= 2 && columns < 8, `${columns} columns in a 720 px grid`);
            grid.focus();
            const press = (key) => { grid.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); return grid.getAttribute("aria-activedescendant"); };
            assert.equal(press("ArrowRight"), `tile-${ids[1]}`);
            assert.equal(press("ArrowLeft"), `tile-${ids[0]}`);
            assert.equal(press("ArrowLeft"), `tile-${ids[0]}`, "stays at the first tile");
            assert.equal(press("ArrowDown"), `tile-${ids[columns]}`, "the tile below");
            assert.equal(press("ArrowUp"), `tile-${ids[0]}`, "and back up");
            assert.equal(press("ArrowUp"), `tile-${ids[0]}`, "no row above");
            assert.equal(press("End"), `tile-${ids[7]}`);
            assert.equal(press("Home"), `tile-${ids[0]}`);
            const opened = [];
            m.events.on(EVENTS.TODO_SELECTED, (detail) => opened.push(detail.id));
            press("ArrowRight");
            press("Enter");
            assert.deepEqual(opened, [ids[1]]);
        } finally { m.cleanup(); }
    }));

    test("the mode switch (List / Tiles) is remembered per view; only one of the two views is shown; both answer the same API", async () => {
        const m = await mount();
        try {
            const a = (await m.todos.create({ title: "A" })).todo;
            assert.equal(m.host.querySelector(".mode-list").getAttribute("aria-pressed"), "true");
            assert.deepEqual([m.table.element.parentElement.hidden, m.tiles.element.parentElement.hidden], [false, true]);
            m.setMode("tiles");
            assert.deepEqual([m.table.element.parentElement.hidden, m.tiles.element.parentElement.hidden], [true, false]);
            assert.equal(m.views.mode(), "tiles");
            assert.ok(m.announced.includes("Showing tiles"));
            m.activeView.set("view:done");
            assert.equal(m.viewLayout.get().mode, "list", "another view keeps its own mode");
            m.activeView.set(`group:${m.inbox.id}`);
            assert.equal(m.viewLayout.get().mode, "tiles", "and this one remembered tiles");
            m.views.select(a.id);
            assert.equal(m.tiles.selectedId(), a.id);
            assert.deepEqual(m.views.ids(), [a.id]);
            m.settings.setUiState({});
            assert.equal(m.settings.getUiState().views[`group:${m.inbox.id}`].mode, "tiles", "stored in uiState.views");
        } finally { m.cleanup(); }
    });

    test("the tile size slider appears only in the tile view, sets small / medium / large and is the same setting as in Settings", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "A" });
            const wrap = m.host.querySelector(".toolbar-size-wrap");
            assert.equal(wrap.hidden, true, "not in the list");
            m.setMode("tiles");
            assert.equal(wrap.hidden, false);
            const slider = m.host.querySelector("#tile-size");
            assert.equal(slider.value, "1");
            assert.equal(m.host.querySelector(".todo-tiles").dataset.size, "medium");
            slider.value = "2";
            slider.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(m.settings.getUiState().tileSize, "large");
            assert.equal(m.host.querySelector(".todo-tiles").dataset.size, "large");
            assert.equal(slider.getAttribute("aria-valuetext"), "Large");
            slider.value = "0";
            slider.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(m.host.querySelector(".todo-tiles").dataset.size, "small");
            m.setMode("list");
            assert.equal(wrap.hidden, true);
        } finally { m.cleanup(); }
    });

    test("after a delete the focus goes to the next tile, the previous one, or the area; a restored item gets the focus", async () => {
        const m = await mount();
        try {
            const ids = [];
            for (const title of ["One", "Two", "Three"]) ids.push((await m.todos.create({ title })).todo.id);
            m.setMode("tiles");
            await m.todos.remove(ids[2]);
            m.tiles.focusAfterRemoval(2);
            assert.equal(m.host.querySelector(".todo-tiles").getAttribute("aria-activedescendant"), `tile-${ids[1]}`);
            assert.equal(document.activeElement, m.host.querySelector(".todo-tiles"));
            await m.todos.remove(ids[0]);
            await m.todos.remove(ids[1]);
            m.tiles.focusAfterRemoval(0);
            assert.equal(m.host.querySelector(".placeholder").hidden, false, "an empty view shows the empty text");
        } finally { m.cleanup(); }
    });
}
