// The related-items panel (feature 5.5): AC-22 and AC-94.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("RelatedItems");

if (!isBrowser) {
    test.skip("the related-items panel", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { RelationshipManager } = await import("../../app/managers/relationship-manager.js");
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createRelatedItems } = await import("../../app/components/related-items.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const press = (el, key, options = {}) => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));

    async function mount({ withSettings = true } = {}) {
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
        const activeView = createActiveView({ storage, settings, events });
        activeView.set(`group:${home.id}`);
        const host = document.createElement("aside");
        host.innerHTML = "<h2>Related items</h2>";
        document.body.append(host);
        const chosen = [];
        const announced = [];
        const panel = createRelatedItems({ host, storage, search, events, settings: withSettings ? settings : null, announce: (text) => announced.push(text), onSelect: (id) => { chosen.push(id); events.emit(EVENTS.TODO_SELECTED, { id }); } });
        const make = async (title, groupId = home.id, extra = {}) => (await todos.create({ title, groupId, ...extra })).todo;
        const open = (id) => events.emit(EVENTS.TODO_SELECTED, { id });
        const rowTitles = (key) => [...host.querySelectorAll(`.related-${key} .related-row-title`)].map((el) => el.textContent);
        const head = (key) => host.querySelector(`.related-${key} .related-toggle`).textContent.replace(/^[▾▸]/, "");
        return { events, storage, settings, todos, rel, home, work, activeView, host, panel, chosen, announced, make, open, rowTitles, head, cleanup: () => host.remove() };
    }

    test("AC-94: the panel shows Subitems, Linked items and Items in <group> with counts; before an item is open it says what to do", async () => {
        const m = await mount();
        try {
            assert.equal(m.host.querySelector(".related-empty").hidden, false);
            assert.equal(m.host.querySelector(".related-content").hidden, true);
            const parent = await m.make("Parent");
            const k1 = (await m.rel.createSubitem(parent.id, { title: "Kid two" })).todo;
            await m.rel.createSubitem(parent.id, { title: "Kid three" });
            const friend = await m.make("Friend", m.work.id);
            await m.rel.addLink(parent.id, friend.id);
            m.open(parent.id);
            assert.equal(m.host.querySelector(".related-empty").hidden, true);
            assert.deepEqual([m.head("subitems"), m.head("links"), m.head("group")], ["Subitems (2)", "Linked items (1)", "Items in Home (3)"]);
            assert.deepEqual(m.rowTitles("subitems"), ["Kid two", "Kid three"], "direct children in manual order");
            assert.deepEqual(m.rowTitles("links"), ["Friend"]);
            assert.equal(m.host.querySelector(".related-links .related-row-group").textContent, "Work", "linked items show their group");
            assert.deepEqual(m.rowTitles("group"), ["Parent", "Kid two", "Kid three"]);
            assert.equal(m.host.querySelector(".related-group .related-row.is-selected .related-row-title").textContent, "Parent", "the open item is highlighted");
            assert.equal(m.host.querySelector(".related-group .related-row.is-selected").getAttribute("aria-selected"), "true");
            // 7.3: "Kid two" and "Kid three" are in the Subitems and the Group section: every element id must still be unique
            const ids = [...m.host.querySelectorAll("[id]")].map((el) => el.id);
            assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.filter((id, i) => ids.indexOf(id) !== i).join(", ")}`);
            assert.ok(k1);
        } finally { m.cleanup(); }
    });

    test("AC-94: each section can be collapsed with its header (aria-expanded); the choice is kept in uiState", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            await m.rel.createSubitem(parent.id, { title: "Kid" });
            m.open(parent.id);
            const toggle = m.host.querySelector(".related-subitems .related-toggle");
            const body = m.host.querySelector(".related-subitems .related-body");
            assert.deepEqual([toggle.getAttribute("aria-expanded"), body.hidden], ["true", false]);
            toggle.click();
            assert.deepEqual([toggle.getAttribute("aria-expanded"), body.hidden], ["false", true]);
            assert.equal(m.host.querySelectorAll(".related-subitems .related-row").length, 1, "the count stays in the header");
            assert.equal(m.settings.getUiState().relatedCollapsed.subitems, true);
            assert.equal(m.settings.getUiState().relatedCollapsed.links, false);
            toggle.click();
            assert.equal(body.hidden, false);
            assert.equal(toggle.getAttribute("aria-controls"), body.firstElementChild.id);
        } finally { m.cleanup(); }
    });

    test("AC-22: choosing an item replaces the editor content (selection event) without changing the active group", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const friend = await m.make("Friend", m.work.id);
            await m.rel.addLink(a.id, friend.id);
            m.open(a.id);
            const before = m.activeView.key();
            m.host.querySelector(".related-links .related-row").click();
            assert.deepEqual(m.chosen, [friend.id]);
            assert.equal(m.activeView.key(), before, "the active group is unchanged");
            assert.equal(m.panel.openId(), friend.id, "the panel now shows the other item's group");
            assert.equal(m.head("group"), "Items in Work (1)");
            assert.equal(m.host.querySelector(".related-group .related-row.is-selected .related-row-title").textContent, "Friend");
        } finally { m.cleanup(); }
    });

    test("AC-22: the find field of the group section searches only the items of that group; Escape clears it; the result count is announced", async () => {
        const m = await mount();
        try {
            const a = await m.make("Report alpha");
            await m.make("Report beta");
            await m.make("Other thing");
            await m.make("Report in another group", m.work.id);
            m.open(a.id);
            const finder = m.host.querySelector(".related-find");
            assert.equal(finder.getAttribute("aria-label"), "Find in Home");
            finder.value = "report";
            finder.dispatchEvent(new Event("input", { bubbles: true }));
            assert.deepEqual(m.rowTitles("group"), ["Report alpha", "Report beta"], "the other group is never searched");
            assert.equal(m.head("group"), "Items in Home (2 of 3)");
            assert.deepEqual(m.rowTitles("subitems"), [], "the other sections are not filtered");
            await sleep(600);
            assert.ok(m.announced.includes("2 results"));
            press(finder, "Escape");
            assert.equal(finder.value, "");
            assert.deepEqual(m.rowTitles("group"), ["Report alpha", "Report beta", "Other thing"]);
            finder.value = "zzz";
            finder.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(m.host.querySelector(".related-group .related-none").textContent, "None");
        } finally { m.cleanup(); }
    });

    test("the panel drops deleted items and follows renames, new subitems and moves to another group", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            await m.rel.addLink(a.id, b.id);
            m.open(a.id);
            assert.deepEqual(m.rowTitles("links"), ["Beta"]);
            await m.todos.update(b.id, { title: "Beta renamed" });
            assert.deepEqual(m.rowTitles("links"), ["Beta renamed"]);
            await m.todos.remove(b.id);
            assert.deepEqual(m.rowTitles("links"), [], "the deleted item is gone from every section");
            assert.ok(!m.rowTitles("group").includes("Beta renamed"));
            await m.rel.createSubitem(a.id, { title: "New kid" });
            assert.deepEqual(m.rowTitles("subitems"), ["New kid"]);
            await m.todos.moveToGroup(a.id, m.work.id);
            assert.equal(m.head("group"), "Items in Work (2)", "the panel switches to the item's new group");
            await m.todos.remove(a.id, { children: "detach" });
            assert.equal(m.host.querySelector(".related-empty").hidden, false, "the open item is gone: nothing to show");
        } finally { m.cleanup(); }
    });

    test("keyboard: one Tab stop, Up/Down/Home/End move through the rows of all sections, Enter chooses; ARIA listboxes with options", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const kid = (await m.rel.createSubitem(a.id, { title: "Kid" })).todo;
            m.open(a.id);
            const rows = [...m.host.querySelectorAll(".related-row")];
            assert.equal(rows.filter((r) => r.tabIndex === 0).length, 1, "one Tab stop");
            for (const list of m.host.querySelectorAll(".related-list")) { assert.equal(list.getAttribute("role"), "listbox"); assert.ok(list.getAttribute("aria-labelledby")); }
            assert.ok([...m.host.querySelectorAll(".related-row")].every((r) => r.getAttribute("role") === "option"));
            rows[0].focus();
            press(rows[0], "ArrowDown");
            assert.equal(document.activeElement.dataset.id, a.id, "from the subitem to the first row of the next section");
            press(document.activeElement, "End");
            assert.equal(document.activeElement, [...m.host.querySelectorAll(".related-row")].at(-1));
            press(document.activeElement, "Home");
            assert.equal(document.activeElement.dataset.id, kid.id);
            press(document.activeElement, "Enter");
            assert.deepEqual(m.chosen, [kid.id]);
        } finally { m.cleanup(); }
    });
}
