// Filters and search (feature 4.4): the search manager, the filters, the pipeline (filters first, then search) and the find controls.
// AC-46 (search), plus the performance target of 200 ms for 1,000 items.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { SearchManager } from "../../app/managers/search-manager.js";
import { DEFAULT_COLOR, applyFilters, emptyFilters, hasActiveFilters } from "../../app/core/filters.js";
import { SCOPE_ALL, SCOPE_VIEW, createFindPipeline, createFindState } from "../../app/core/find-state.js";
import { createTodo, createUrlEntry } from "../../app/models/todo-model.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Search");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const inbox = { ...createGroup({ name: "Inbox", sortOrder: 1024 }), id: uuid(900) };
const work = { ...createGroup({ name: "Ärbeit", sortOrder: 2048 }), id: uuid(901) };
const mk = (n, fields = {}) => createTodo({ groupId: inbox.id, title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: `2026-11-0${(n % 9) + 1}T10:00:00.000Z` });

function fakeStorage(items, groups = [inbox, work]) {
    const todos = Object.fromEntries(items.map((x) => [x.id, x]));
    const map = Object.fromEntries(groups.map((g) => [g.id, g]));
    return { getAllTodos: () => todos, getGroups: () => map, getGroup: (id) => map[id], todos };
}
const ids = (set) => [...set].sort();
const searchOf = (items, query, options) => ids(new SearchManager(fakeStorage(items), { events: createEventBus() }).search(query, options));

test("AC-46: search ignores accents and case in both directions", () => {
    const items = [mk(1, { title: "Café Müller" }), mk(2, { title: "élève" }), mk(3, { title: "Plain" })];
    assert.deepEqual(searchOf(items, "cafe"), [uuid(1)]);
    assert.deepEqual(searchOf(items, "CAFÉ muller"), [uuid(1)]);
    assert.deepEqual(searchOf(items, "eleve"), [uuid(2)]);
    assert.deepEqual(searchOf(items, "ÉLÈVE"), [uuid(2)]);
    assert.deepEqual(searchOf(items, ""), [uuid(1), uuid(2), uuid(3)], "an empty query matches everything");
    assert.deepEqual(searchOf(items, "zzz"), []);
});

test("AC-46: the prefix choice: start of any word (default) or start of the whole field", () => {
    const items = [mk(1, { title: "Buy milk" }), mk(2, { title: "Milkshake day" }), mk(3, { title: "Silk" })];
    assert.deepEqual(searchOf(items, "milk"), [uuid(1), uuid(2)], "any word");
    assert.deepEqual(searchOf(items, "milk", { wordStart: false }), [uuid(2)], "start of the field only");
    assert.deepEqual(searchOf(items, "buy m", { wordStart: false }), [uuid(1)]);
    assert.deepEqual(searchOf(items, "ilk"), [], "never a match in the middle of a word");
});

test("search covers title, comments, URL labels, URL addresses and the group name", () => {
    const items = [
        mk(1, { title: "A", comments: "remember the zebra" }),
        mk(2, { title: "B", urls: [createUrlEntry({ url: "https://www.example.com/path", label: "Quokka docs" })] }),
        mk(3, { title: "C", groupId: work.id })
    ];
    assert.deepEqual(searchOf(items, "zebra"), [uuid(1)]);
    assert.deepEqual(searchOf(items, "quokka"), [uuid(2)], "URL label");
    assert.deepEqual(searchOf(items, "example"), [uuid(2)], "a word of the address");
    assert.deepEqual(searchOf(items, "https://www"), [uuid(2)], "the address from its start");
    assert.deepEqual(searchOf(items, "arbeit"), [uuid(3)], "group name, accent-insensitive");
    assert.deepEqual(searchOf(items, "inbox"), [uuid(1), uuid(2)], "the other items are in Inbox");
});

test("AC-46: a search restricted to candidates (a panel) only looks at them", () => {
    const items = [mk(1, { title: "Report one" }), mk(2, { title: "Report two" }), mk(3, { title: "Report three" })];
    const search = new SearchManager(fakeStorage(items), { events: createEventBus() });
    assert.deepEqual(ids(search.search("report", { candidates: [items[0], items[2]] })), [uuid(1), uuid(3)], "item objects");
    assert.deepEqual(ids(search.search("report", { candidates: [uuid(2)] })), [uuid(2)], "ids");
    assert.deepEqual(ids(search.search("two", { candidates: [uuid(1)] })), [], "an item outside the panel is never found");
});

test("the index follows changes through the events; nothing stale is returned", () => {
    const items = [mk(1, { title: "Old name" })];
    const storage = fakeStorage(items);
    const events = createEventBus();
    const search = new SearchManager(storage, { events });
    assert.deepEqual(ids(search.search("old")), [uuid(1)]);
    storage.todos[uuid(1)] = { ...items[0], title: "New name" };
    assert.deepEqual(ids(search.search("old")), [uuid(1)], "cached until told");
    events.emit(EVENTS.TODO_UPDATED, {});
    assert.deepEqual(ids(search.search("old")), []);
    assert.deepEqual(ids(search.search("new")), [uuid(1)]);
    storage.getGroups()[inbox.id] = { ...inbox, name: "Renamed" };
    events.emit(EVENTS.GROUP_UPDATED, {});
    assert.deepEqual(ids(search.search("renamed")), [uuid(1)]);
});

test("performance: building the index and searching 1,000 items stays under 200 ms", () => {
    const items = Array.from({ length: 1000 }, (_, i) => mk(i + 1, { title: `Task number ${i} about invoices`, comments: "lorem ipsum dolor sit amet ".repeat(8), urls: [createUrlEntry({ url: `https://example.com/p/${i}`, label: `link ${i}` })] }));
    const search = new SearchManager(fakeStorage(items), { events: createEventBus() });
    const start = performance.now();
    const found = search.search("invoices");
    search.search("task number 99");
    const elapsed = performance.now() - start;
    assert.equal(found.size, 1000);
    assert.ok(elapsed < 200, `${elapsed.toFixed(1)} ms`);
});

test("filters: values of one filter are alternatives, different filters combine, empty filters are off", () => {
    const a = mk(1, { state: "new", priority: 4, color: "#FF0000" });
    const b = mk(2, { state: "done", priority: 4, color: null });
    const c = mk(3, { state: "opened", priority: 1, color: "#ff0000", groupId: work.id });
    const d = mk(4, { state: "done", priority: 0, color: "#00ff00" });
    const todos = Object.fromEntries([a, b, c, d].map((x) => [x.id, x]));
    const all = [a, b, c, d];
    const names = (list) => list.map((x) => x.id);
    assert.equal(hasActiveFilters(emptyFilters()), false);
    assert.deepEqual(names(applyFilters(all, emptyFilters(), todos)), names(all), "no filter: the same list");
    assert.deepEqual(names(applyFilters(all, { ...emptyFilters(), states: ["new", "done"] }, todos)), [a.id, b.id, d.id]);
    assert.deepEqual(names(applyFilters(all, { ...emptyFilters(), states: ["done"], priorities: [4] }, todos)), [b.id], "state AND priority");
    assert.deepEqual(names(applyFilters(all, { ...emptyFilters(), groupIds: [work.id] }, todos)), [c.id]);
    assert.deepEqual(names(applyFilters(all, { ...emptyFilters(), colors: ["#FF0000"] }, todos)), [a.id, c.id], "colors compare ignoring case");
    assert.deepEqual(names(applyFilters(all, { ...emptyFilters(), colors: [DEFAULT_COLOR] }, todos)), [b.id], "Default (no color)");
    assert.deepEqual(names(applyFilters(all, { ...emptyFilters(), colors: [DEFAULT_COLOR, "#00ff00"] }, todos)), [b.id, d.id]);
});

test("AC-84: the 'Has links' filter needs a link, 'Has subitems' needs a direct child", () => {
    const root = mk(1);
    const kid = mk(2, { parentId: root.id });
    const grandkid = mk(3, { parentId: kid.id });
    const linked = { ...mk(4), linkedItemIds: [uuid(1)] };
    const todos = Object.fromEntries([root, kid, grandkid, linked].map((x) => [x.id, x]));
    const all = Object.values(todos);
    assert.deepEqual(applyFilters(all, { ...emptyFilters(), hasLinks: true }, todos).map((x) => x.id), [linked.id]);
    assert.deepEqual(applyFilters(all, { ...emptyFilters(), hasSubitems: true }, todos).map((x) => x.id), [root.id, kid.id], "the grandchild does not make the root special; each parent counts its own children");
});

function pipelineOf(items, { key = `group:${inbox.id}` } = {}) {
    const storage = fakeStorage(items);
    const events = createEventBus();
    const settings = { ui: {}, getUiState() { return this.ui; }, setUiState(patch) { Object.assign(this.ui, patch); } };
    const find = createFindState({ settings, events });
    const activeView = { key: () => key, groupId: () => (key.startsWith("group:") ? key.slice(6) : null) };
    const pipeline = createFindPipeline({ storage, search: new SearchManager(storage, { events }), find, activeView });
    const layout = { sort: "manual", expanded: new Set() };
    return { find, pipeline, layout, events, settings };
}
const titlesOf = (rows) => rows.map((r) => r.todo.title);

test("pipeline: without a find the rows are the plain list; the count is null", () => {
    const { pipeline, layout } = pipelineOf([mk(1), mk(2)]);
    assert.deepEqual(titlesOf(pipeline.rowsFor(pipeline.source(), layout, { nested: false })), ["Item 1", "Item 2"]);
    assert.equal(pipeline.count(), null);
});

test("pipeline: filters first, then the search runs on the filtered result; the count follows", () => {
    const items = [mk(1, { title: "Pay rent", state: "done" }), mk(2, { title: "Pay taxes", state: "new" }), mk(3, { title: "Walk dog", state: "new" })];
    const { find, pipeline, layout } = pipelineOf(items);
    find.setText("pay");
    assert.deepEqual(titlesOf(pipeline.rowsFor(pipeline.source(), layout, { nested: false })), ["Pay rent", "Pay taxes"]);
    assert.equal(pipeline.count(), 2);
    find.setFilters({ states: ["new"] });
    assert.deepEqual(titlesOf(pipeline.rowsFor(pipeline.source(), layout, { nested: false })), ["Pay taxes"], "the done item is filtered out before the search");
    find.setText("");
    assert.deepEqual(titlesOf(pipeline.rowsFor(pipeline.source(), layout, { nested: false })), ["Pay taxes", "Walk dog"], "filters alone");
    find.clearFilters();
    assert.equal(find.active(), false);
});

test("pipeline: the scope 'All groups' searches every group while a group is selected, but only with text", () => {
    const items = [mk(1, { title: "Report here" }), mk(2, { title: "Report there", groupId: work.id }), mk(3, { title: "Other", groupId: work.id })];
    const { find, pipeline, layout } = pipelineOf(items);
    find.setScope(SCOPE_ALL);
    assert.equal(pipeline.source().length, 1, "no text: the selected group only");
    find.setText("report");
    assert.equal(pipeline.source().length, 3, "with text: every group");
    assert.deepEqual(titlesOf(pipeline.rowsFor(pipeline.source(), layout, { nested: false })).sort(), ["Report here", "Report there"]);
    find.setScope(SCOPE_VIEW);
    assert.deepEqual(titlesOf(pipeline.rowsFor(pipeline.source(), layout, { nested: false })), ["Report here"]);
});

test("pipeline (tree): a matching child appears under its greyed parent, which a search opens without saving; filters alone keep it closed with a badge", () => {
    const parent = mk(1, { title: "Project" });
    const kid = mk(2, { title: "Write report", parentId: parent.id });
    const other = mk(3, { title: "Unrelated" });
    const { find, pipeline, layout } = pipelineOf([parent, kid, other]);
    find.setText("report");
    const rows = pipeline.rowsFor(pipeline.source(), layout, { nested: true });
    assert.deepEqual(titlesOf(rows), ["Project", "Write report"]);
    assert.deepEqual(rows.map((r) => r.greyed), [true, false], "the parent is greyed, the match is not");
    assert.equal(rows[0].expanded, true, "opened by the search");
    assert.equal(layout.expanded.size, 0, "and nothing was saved");
    const filterOnly = pipelineOf([parent, { ...kid, state: "done" }, other]);
    filterOnly.find.setFilters({ states: ["done"] });
    const closed = filterOnly.pipeline.rowsFor(filterOnly.pipeline.source(), filterOnly.layout, { nested: true });
    assert.deepEqual(titlesOf(closed), ["Project"]);
    assert.deepEqual([closed[0].expanded, closed[0].matchInside, closed[0].greyed], [false, 1, true], "closed parent: '1 match inside'");
});

test("the find state: the field-start choice is remembered in uiState, the rest is per tab", () => {
    const { find, settings, events } = pipelineOf([mk(1)]);
    let changes = 0;
    events.on(EVENTS.FIND_CHANGED, () => changes++);
    assert.equal(find.get().wordStart, true, "default: start of any word");
    find.setWordStart(false);
    assert.equal(find.get().wordStart, false);
    assert.equal(settings.ui.findFieldStart, true, "stored");
    find.setText("x");
    find.setScope(SCOPE_ALL);
    find.clearAll();
    assert.deepEqual([find.get().text, find.get().scope], ["", SCOPE_VIEW]);
    assert.equal(find.get().wordStart, false, "clearing does not forget the choice");
    assert.equal(changes, 4);
});

if (!isBrowser) {
    test.skip("the find controls", "need a DOM; run on the test pages in Edge");
} else {
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createFindBar } = await import("../../app/components/find-bar.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const home = createGroup({ name: "Inbox", sortOrder: 1024 });
        const other = createGroup({ name: "Work", sortOrder: 2048 });
        await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(other); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const activeView = createActiveView({ storage, settings, events });
        const find = createFindState({ settings, events });
        const pipeline = createFindPipeline({ storage, search: new SearchManager(storage, { events }), find, activeView });
        const root = document.createElement("div");
        root.innerHTML = `<header><input type="search" id="search" disabled></header><main><h2>Workspace</h2></main><div id="banners"></div><div id="live-polite" aria-live="polite"></div><div id="live-assertive"></div><div id="toasts"></div>`;
        document.body.append(root);
        const notifier = createNotifier({ doc: document });
        const bar = createFindBar({ input: root.querySelector("#search"), filterHost: root.querySelector("main"), find, pipeline, storage, activeView, notifier, events });
        const announced = [];
        const polite = root.querySelector("#live-polite");
        return { events, storage, settings, todos, home, other, activeView, find, pipeline, bar, root, announced, polite, notifier, cleanup: () => { document.querySelectorAll(".context-menu").forEach((x) => x.remove()); root.remove(); } };
    }

    test("the search field is enabled, drives the find state, and Escape clears it", async () => {
        const m = await mount();
        try {
            const input = m.root.querySelector("#search");
            assert.equal(input.disabled, false);
            input.value = "milk";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(m.find.get().text, "milk");
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
            assert.deepEqual([input.value, m.find.get().text], ["", ""]);
        } finally { m.cleanup(); }
    });

    test("AC-46: the scope selector offers 'Active view' (default) and 'All groups'; the 'Start of field' checkbox is remembered", async () => {
        const m = await mount();
        try {
            const scope = m.root.querySelector("#search-scope");
            assert.deepEqual([...scope.options].map((o) => o.textContent), ["Active view", "All groups"]);
            assert.equal(scope.value, SCOPE_VIEW);
            const box = m.root.querySelector("#search-field-start");
            assert.equal(box.checked, false, "default: start of any word");
            box.checked = true;
            box.dispatchEvent(new Event("change", { bubbles: true }));
            assert.equal(m.find.get().wordStart, false);
            assert.equal(m.settings.getUiState().findFieldStart, true);
        } finally { m.cleanup(); }
    });

    test("searching all groups from a group shows the banner with a way back; going back restores the scope and removes the banner", async () => {
        const m = await mount();
        try {
            m.activeView.set(`group:${m.home.id}`);
            const input = m.root.querySelector("#search");
            input.value = "report";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(m.root.querySelector(".banner"), null, "the scope is still 'Active view'");
            const scope = m.root.querySelector("#search-scope");
            scope.value = SCOPE_ALL;
            scope.dispatchEvent(new Event("change", { bubbles: true }));
            const banner = m.root.querySelector(".banner");
            assert.ok(banner);
            assert.equal(banner.querySelector(".banner-text").textContent, "Showing results from all groups for “report”.");
            assert.equal(m.activeView.key(), `group:${m.home.id}`, "the selected group did not change");
            [...banner.querySelectorAll("button")].find((b) => b.textContent === "Back to Inbox").click();
            assert.equal(m.find.get().scope, SCOPE_VIEW);
            assert.equal(m.root.querySelector(".banner"), null);
            scope.value = SCOPE_ALL;
            scope.dispatchEvent(new Event("change", { bubbles: true }));
            m.activeView.set("view:all");
            assert.equal(m.root.querySelector(".banner"), null, "in a virtual view there is no group to go back to");
        } finally { m.cleanup(); }
    });

    test("the filter bar: State, Priority, Group and Color menus with checkable entries, two switches, a count on the button and Clear filters", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Red", color: "#FF0000", groupId: m.home.id });
            const bar = m.root.querySelector(".filter-bar");
            assert.deepEqual([...bar.querySelectorAll("button")].map((b) => b.textContent), ["State", "Priority", "Group", "Color", "Has links", "Has subitems", "Clear filters"]);
            assert.equal(bar.querySelector(".filter-clear").hidden, true);
            bar.querySelector('[data-filter="states"]').click();
            await sleep(10);
            const items = [...document.querySelectorAll(".context-menu button")];
            assert.deepEqual(items.map((b) => b.textContent.trim()), ["New", "Opened", "Done"]);
            assert.equal(items[0].getAttribute("role"), "menuitemcheckbox");
            items[0].click();
            await sleep(10);
            assert.deepEqual(m.find.get().filters.states, ["new"]);
            assert.equal(bar.querySelector('[data-filter="states"]').textContent, "State (1)");
            assert.equal(bar.querySelector(".filter-clear").hidden, false);

            bar.querySelector('[data-filter="colors"]').click();
            await sleep(10);
            assert.deepEqual([...document.querySelectorAll(".context-menu button")].map((b) => b.textContent.trim()), ["Default (no color)", "#ff0000"]);
            document.querySelector(".context-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

            bar.querySelector('[data-filter="hasLinks"]').click();
            assert.equal(bar.querySelector('[data-filter="hasLinks"]').getAttribute("aria-pressed"), "true");
            assert.equal(m.find.get().filters.hasLinks, true);
            bar.querySelector(".filter-clear").click();
            assert.equal(m.find.active(), false);
            assert.equal(bar.querySelector('[data-filter="states"]').textContent, "State");
            assert.equal(bar.querySelector('[data-filter="hasLinks"]').getAttribute("aria-pressed"), "false");
        } finally { m.cleanup(); }
    });

    test("the number of results is announced politely after typing (singular, plural, none)", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Alpha one", groupId: m.home.id });
            await m.todos.create({ title: "Alpha two", groupId: m.home.id });
            m.activeView.set(`group:${m.home.id}`);
            const say = async (text) => {
                m.find.setText(text);
                m.pipeline.rowsFor(m.pipeline.source(), { sort: "manual", expanded: new Set() }, { nested: false });
                await sleep(900);
                return m.root.querySelector("#live-polite").textContent;
            };
            assert.equal(await say("alpha"), "2 results");
            assert.equal(await say("two"), "1 result");
            assert.equal(await say("nothing"), "No results");
        } finally { m.cleanup(); }
    });
}
