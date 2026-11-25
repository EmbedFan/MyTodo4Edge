// Link following and view revalidation (feature 5.6): AC-79 (following), and the screen after changes of another tab (storage tests).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("Revalidation");

if (!isBrowser) {
    test.skip("link following and revalidation", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { GroupManager } = await import("../../app/managers/group-manager.js");
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createFindPipeline, createFindState } = await import("../../app/core/find-state.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createLocationSync } = await import("../../app/components/location-sync.js");
    const { createRevalidation } = await import("../../app/components/revalidation.js");
    const { itemsInView } = await import("../../app/core/views.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    const fakeWindow = () => {
        const state = { href: "chrome-extension://abc/app/index.html" };
        return { location: { get href() { return state.href; }, get hash() { return new URL(state.href).hash; } },
            history: { pushState(_a, _b, url) { state.href = String(url); }, replaceState(_a, _b, url) { state.href = String(url); } }, addEventListener() {}, removeEventListener() {} };
    };

    async function openTab(adapter, { seed = false } = {}) {
        const events = createEventBus();
        const storage = new StorageManager(adapter, { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        let home, work;
        if (seed) {
            home = createGroup({ name: "Home", sortOrder: 1024 });
            work = createGroup({ name: "Work", sortOrder: 2048 });
            await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(work); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        } else { [home, work] = Object.values(storage.getGroups()).sort((a, b) => a.sortOrder - b.sortOrder); }
        const todos = new TodoManager(storage, settings, { events });
        const groups = new GroupManager(storage, { events });
        const activeView = createActiveView({ storage, settings, events });
        activeView.set(`group:${home.id}`);
        const viewLayout = createViewLayout({ settings, activeView, events });
        const find = createFindState({ settings, events });
        const pipeline = createFindPipeline({ storage, search: new SearchManager(storage, { events }), find, activeView });
        const host = document.createElement("main");
        document.body.append(host);
        const table = createTodoTable({ host, todos, storage, events, viewLayout, source: pipeline.source, nested: true, rowsFor: (items, layout) => pipeline.rowsFor(items, layout, { nested: true }) });
        const toasts = [];
        const announced = [];
        const notifier = { toast: (options) => toasts.push(options.message), announce: (text) => announced.push(text) };
        const sync = createLocationSync({ activeView, settings, storage, list: table, events, win: fakeWindow(), notifier,
            isHidden: (id) => { const visible = pipeline.visible(pipeline.source()); return visible !== null && !visible.has(id); }, clearFind: () => find.clearAll() });
        createRevalidation({ activeView, storage, find, events, notifier });
        return { events, storage, settings, todos, groups, home, work, activeView, find, host, table, sync, toasts, announced,
            cleanup: () => { sync.destroy(); host.remove(); } };
    }

    test("AC-79: following a link to an item in another group opens it and switches to its group with the toast 'Showing <group>'", async () => {
        const m = await openTab(new MemoryStorageAdapter(), { seed: true });
        try {
            const a = (await m.todos.create({ title: "Alpha", groupId: m.home.id })).todo;
            const b = (await m.todos.create({ title: "Beta", groupId: m.work.id })).todo;
            m.sync.restore();
            m.sync.follow(b.id);
            assert.equal(m.activeView.key(), `group:${m.work.id}`);
            assert.equal(m.sync.selectedId(), b.id);
            assert.deepEqual(m.toasts, ["Showing “Work”"]);
            assert.deepEqual(m.announced, ["Showing “Work”"]);
            m.toasts.length = 0;
            m.sync.follow(b.id);
            assert.deepEqual(m.toasts, [], "the same group: no toast");
            assert.ok(a);
        } finally { m.cleanup(); }
    });

    test("AC-79: following to an item that the filter or search hides clears it with a note; a virtual view that shows the item stays", async () => {
        const m = await openTab(new MemoryStorageAdapter(), { seed: true });
        try {
            await m.todos.create({ title: "Visible", groupId: m.home.id, state: "new" });
            const hidden = (await m.todos.create({ title: "Hidden", groupId: m.home.id, state: "done" })).todo;
            m.sync.restore();
            m.find.setFilters({ states: ["new"] });
            m.sync.follow(hidden.id);
            assert.equal(m.find.active(), false, "the filter was cleared");
            assert.deepEqual(m.toasts, ["The filter was cleared to show “Hidden”"]);
            assert.equal(m.sync.selectedId(), hidden.id);
            m.toasts.length = 0;
            m.activeView.set("view:done");
            m.sync.follow(hidden.id);
            assert.equal(m.activeView.key(), "view:done", "a view that already shows the item is kept");
            assert.deepEqual(m.toasts, []);
        } finally { m.cleanup(); }
    });

    test("AC-79: deleted items are skipped by Back and Forward after following links", async () => {
        const m = await openTab(new MemoryStorageAdapter(), { seed: true });
        try {
            const ids = [];
            for (const title of ["A", "B", "C"]) ids.push((await m.todos.create({ title, groupId: m.home.id })).todo.id);
            m.sync.restore();
            for (const id of ids) m.sync.follow(id);
            await m.todos.remove(ids[1]);
            assert.equal(m.sync.walk(-1), true);
            assert.equal(m.sync.selectedId(), ids[0], "B is gone: back goes to A");
            assert.equal(m.sync.walk(1), true);
            assert.equal(m.sync.selectedId(), ids[2]);
        } finally { m.cleanup(); }
    });

    test("storage: another tab deletes the active group: this tab switches to the default group and says \"'<group>' was deleted in another tab\"; the open item (moved) stays selected", async () => {
        const adapter = new MemoryStorageAdapter();
        const a = await openTab(adapter, { seed: true });
        const b = await openTab(adapter);
        try {
            const item = (await a.todos.create({ title: "Job", groupId: a.work.id })).todo;
            await sleep(40);
            a.activeView.set(`group:${a.work.id}`);
            a.sync.restore();
            a.table.select(item.id);
            a.find.setFilters({ groupIds: [a.work.id] });
            const outcome = await b.groups.remove(a.work.id, a.home.id);
            assert.equal(outcome.ok, true);
            await sleep(60);
            assert.equal(a.activeView.key(), `group:${a.home.id}`, "the default group");
            assert.deepEqual(a.toasts.filter((x) => x.includes("another tab")), ["“Work” was deleted in another tab"]);
            assert.equal(a.sync.selectedId(), item.id, "an item that was moved stays selected");
            assert.equal(a.storage.getTodo(item.id).groupId, a.home.id);
            assert.deepEqual(a.find.get().filters.groupIds, [], "the deleted group left the filter");
            assert.ok(a.toasts.includes("A deleted group was removed from the filter"));
        } finally { a.cleanup(); b.cleanup(); }
    });

    test("storage: another tab deletes the selected item: the selection is cleared and the list drops it", async () => {
        const adapter = new MemoryStorageAdapter();
        const a = await openTab(adapter, { seed: true });
        const b = await openTab(adapter);
        try {
            const item = (await a.todos.create({ title: "Gone soon", groupId: a.home.id })).todo;
            await a.todos.create({ title: "Stays", groupId: a.home.id });
            await sleep(40);
            a.sync.restore();
            a.table.select(item.id);
            assert.equal(a.sync.selectedId(), item.id);
            assert.equal((await b.todos.remove(item.id)).ok, true);
            await sleep(60);
            assert.equal(a.sync.selectedId(), null, "nothing is selected any more");
            assert.deepEqual([...a.host.querySelectorAll(".item-title")].map((el) => el.textContent), ["Stays"]);
            assert.equal(a.activeView.key(), `group:${a.home.id}`, "the view stays");
        } finally { a.cleanup(); b.cleanup(); }
    });

    test("a group deleted in THIS tab does not say 'in another tab'", async () => {
        const m = await openTab(new MemoryStorageAdapter(), { seed: true });
        try {
            m.activeView.set(`group:${m.work.id}`);
            await m.groups.remove(m.work.id, m.home.id);
            await sleep(30);
            assert.equal(m.activeView.key(), `group:${m.home.id}`);
            assert.deepEqual(m.toasts.filter((x) => x.includes("another tab")), []);
        } finally { m.cleanup(); }
    });
}
