// Empty states, minimum layout and status bar (feature 4.8): AC-54, and the counting rules for the status bar (AC-84).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { statusCounts } from "../../app/core/status-counts.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("EmptyStates");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mk = (n, fields = {}) => createTodo({ groupId: uuid(900), title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: "2026-11-01T10:00:00.000Z" });

test("AC-84: the status counts: all items, subitems at every level, and the numbers per state of what is shown", () => {
    const root = mk(1, { state: "opened" });
    const kid = mk(2, { parentId: root.id, state: "done" });
    const grandkid = mk(3, { parentId: kid.id, state: "new" });
    const solo = mk(4, { state: "new" });
    const items = [root, kid, grandkid, solo];
    assert.deepEqual(statusCounts(items), { total: 4, shown: 4, filtered: false, subitems: 2, byState: { opened: 1, new: 2, done: 1 } });
    const filtered = statusCounts(items, new Set([kid.id, solo.id]));
    assert.deepEqual([filtered.total, filtered.shown, filtered.filtered, filtered.byState], [4, 2, true, { opened: 0, new: 1, done: 1 }]);
    assert.deepEqual(statusCounts([], null), { total: 0, shown: 0, filtered: false, subitems: 0, byState: { opened: 0, new: 0, done: 0 } });
});

if (!isBrowser) {
    test.skip("the empty states, the status bar and the minimum layout", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createFindPipeline, createFindState } = await import("../../app/core/find-state.js");
    const { createEmptyState } = await import("../../app/components/empty-state.js");
    const { createStatusCounts } = await import("../../app/components/status-counts.js");
    const { setParent } = await import("../../app/core/relationship-rules.js");
    const { createGroup } = await import("../../app/models/group-model.js");

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const home = createGroup({ name: "Home", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(home); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const activeView = createActiveView({ storage, settings, events });
        activeView.set(`group:${home.id}`);
        const find = createFindState({ settings, events });
        const pipeline = createFindPipeline({ storage, search: new SearchManager(storage, { events }), find, activeView });
        const host = document.createElement("main");
        const status = document.createElement("span");
        document.body.append(host, status);
        const clicked = [];
        const search = document.createElement("input");
        host.append(search);
        const empty = createEmptyState({ host, find, pipeline, events, onNew: () => clicked.push("new"), focusSearch: () => search.focus() });
        const counts = createStatusCounts({ element: status, pipeline, settings, activeView, events });
        return { events, storage, settings, todos, home, activeView, find, pipeline, host, status, empty, counts, clicked, search, cleanup: () => { host.remove(); status.remove(); } };
    }

    test("AC-54: an empty view shows the friendly message with a '+ New TODO' button that starts a new item", async () => {
        const m = await mount();
        try {
            assert.equal(m.empty.element.hidden, false);
            assert.equal(m.empty.element.dataset.kind, "empty");
            assert.equal(m.empty.element.querySelector("p").textContent, "No items yet. Create your first TODO with the + New TODO button.");
            const button = m.empty.element.querySelector("button");
            assert.equal(button.textContent, "+ New TODO");
            button.click();
            assert.deepEqual(m.clicked, ["new"]);
            await m.todos.create({ title: "First", groupId: m.home.id });
            assert.equal(m.empty.element.hidden, true, "gone as soon as there is an item");
        } finally { m.cleanup(); }
    });

    test("AC-54: no search results: \"No results for '<text>'.\" with [Clear search], which empties the field's state and focuses the search", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Apple", groupId: m.home.id });
            m.find.setText("zzz");
            assert.equal(m.empty.element.dataset.kind, "search");
            assert.equal(m.empty.element.querySelector("p").textContent, "No results for “zzz”.");
            const buttons = [...m.empty.element.querySelectorAll("button")];
            assert.deepEqual(buttons.map((b) => b.textContent), ["Clear search"]);
            buttons[0].click();
            assert.equal(m.find.get().text, "");
            assert.equal(m.empty.element.hidden, true);
            assert.equal(document.activeElement, m.search);
        } finally { m.cleanup(); }
    });

    test("AC-54: nothing matches the filters: the message with [Clear filters]; with a search too both can be cleared", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Apple", groupId: m.home.id, state: "new" });
            m.find.setFilters({ states: ["done"] });
            assert.equal(m.empty.element.dataset.kind, "filters");
            assert.equal(m.empty.element.querySelector("p").textContent, "Nothing matches the filters.");
            m.empty.element.querySelector("button").click();
            assert.equal(m.find.active(), false);
            assert.equal(m.empty.element.hidden, true);
            m.find.setFilters({ states: ["done"] });
            m.find.setText("zzz");
            assert.deepEqual([...m.empty.element.querySelectorAll("button")].map((b) => b.textContent), ["Clear search", "Clear filters"]);
        } finally { m.cleanup(); }
    });

    test("the status bar: '42 items', with subitems '(8 subitems)', 'Showing 12 of 42 items' while a find is active; states in a group and All Items only", async () => {
        const m = await mount();
        try {
            assert.equal(m.status.textContent, "0 items · 0 Opened | 0 New | 0 Done");
            const parent = (await m.todos.create({ title: "Parent", groupId: m.home.id, state: "opened" })).todo;
            const kid = (await m.todos.create({ title: "Kid", groupId: m.home.id, state: "done" })).todo;
            await m.todos.create({ title: "Other", groupId: m.home.id, state: "new" });
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "kid" });
            m.events.emit(EVENTS.TODO_UPDATED, {});
            assert.equal(m.status.textContent, "3 items (1 subitem) · 1 Opened | 1 New | 1 Done");
            m.find.setText("other");
            assert.equal(m.status.textContent, "Showing 1 of 3 items · 0 Opened | 1 New | 0 Done");
            m.find.setText("");
            m.activeView.set("view:done");
            assert.equal(m.status.textContent, "1 item (1 subitem)", "a state view has no per-state numbers; the count is of that view");
            m.activeView.set("view:all");
            assert.equal(m.status.textContent, "3 items (1 subitem) · 1 Opened | 1 New | 1 Done");
        } finally { m.cleanup(); }
    });

    test("the per-state numbers use the renamed names of the virtual views", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "A", groupId: m.home.id, state: "opened" });
            await m.settings.setVirtualView("opened", { name: "In progress" });
            await m.settings.setVirtualView("done", { name: "Finished" });
            m.counts.render();
            assert.equal(m.status.textContent, "1 item · 1 In progress | 0 New | 0 Finished");
        } finally { m.cleanup(); }
    });

    // The layout rules are measured in an iframe of a given width with the real style sheets.
    async function framed(width, fn) {
        const frame = document.createElement("iframe");
        frame.style.cssText = `width:${width}px;height:500px;border:0;position:fixed;left:0;top:0;`;
        const css = ["theme.css", "main.css", "layout.css"].map((name) => `<link rel="stylesheet" href="${new URL(`../../app/styles/${name}`, import.meta.url).href}">`).join("");
        frame.srcdoc = `<!doctype html><html><head>${css}</head><body><div class="app"><header class="app-header"></header><div></div>
            <div class="app-body" id="app-body" data-selection="item"><nav class="area sidebar" id="area-sidebar"><h2>Groups</h2><ul class="sidebar-tree"><li>x</li></ul></nav>
            <button class="separator" data-target="sidebar"></button><main class="area workspace" id="area-workspace">w</main>
            <button class="separator" data-target="editor"></button><section class="area editor" id="area-editor">e</section>
            <button class="separator" data-target="related"></button><aside class="area related" id="area-related">r</aside></div><footer></footer></div></body></html>`;
        document.body.append(frame);
        await new Promise((resolve) => { frame.onload = resolve; });
        await new Promise((resolve) => setTimeout(resolve, 100));
        try { return await fn(frame.contentDocument, frame.contentWindow); } finally { frame.remove(); }
    }

    test("AC-54: wide window: all four areas; below 900 px the related-items panel collapses first; then the sidebar becomes the narrow strip", async () => {
        await framed(1200, (doc, win) => {
            assert.notEqual(win.getComputedStyle(doc.getElementById("area-related")).display, "none", "wide: the related panel is there");
            assert.equal(win.getComputedStyle(doc.querySelector(".sidebar-tree")).display !== "none", true);
        });
        await framed(850, (doc, win) => {
            assert.equal(win.getComputedStyle(doc.getElementById("area-related")).display, "none", "below 900 px the related panel is gone");
            assert.notEqual(win.getComputedStyle(doc.querySelector(".sidebar-tree")).display, "none", "the sidebar is still whole");
            assert.notEqual(win.getComputedStyle(doc.getElementById("area-editor")).display, "none");
        });
        await framed(700, (doc, win) => {
            assert.equal(win.getComputedStyle(doc.getElementById("area-related")).display, "none");
            assert.equal(win.getComputedStyle(doc.querySelector(".sidebar-tree")).display, "none", "then the sidebar is the narrow strip");
            assert.ok(doc.getElementById("area-sidebar").getBoundingClientRect().width <= 50);
            assert.ok(doc.getElementById("area-workspace").getBoundingClientRect().width > 100, "the workspace keeps room");
        });
    });
}
