// View preferences (feature 4.7): the layout of each view and the panel widths live in uiState, per tab, and are cleaned up. AC-78.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { createActiveView } from "../../app/core/active-view.js";
import { createViewLayout } from "../../app/core/view-layout.js";
import { clampWidth, PANEL_KEYS } from "../../app/core/layout.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("ViewPrefs");

async function openTab(adapter, groups = null) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    if (groups) await storage.transaction((tx) => { for (const g of groups) tx.putGroup(g); tx.setSetting("defaultGroupId", groups[0].id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    const activeView = createActiveView({ storage, settings, events });
    return { events, storage, settings, activeView, viewLayout: createViewLayout({ settings, activeView, events }), todos: new TodoManager(storage, settings, { events }), groups: new GroupManager(storage, { events }) };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("AC-78: expanding a node or resizing a column in one tab does not change another open tab", async () => {
    const adapter = new MemoryStorageAdapter();
    const home = createGroup({ name: "Home", sortOrder: 1024 });
    const a = await openTab(adapter, [home]);
    const b = await openTab(adapter);
    await b.storage.load();
    const key = `group:${home.id}`;
    a.activeView.set(key);
    b.activeView.set(key);
    a.viewLayout.patch({ expanded: ["x1"], columns: { modified: { width: 222 } }, sort: { column: "title", direction: "desc" }, mode: "tiles" });
    await a.storage.flushUiState();
    await sleep(40);
    const other = b.viewLayout.get();
    assert.deepEqual([other.mode, other.sort, other.expanded.size, other.columns], ["list", "manual", 0, {}], "tab B kept its own layout");
    assert.deepEqual([...a.viewLayout.get().expanded], ["x1"]);
});

test("each view has its own layout; reset affects one view only; a missing entry means the defaults", async () => {
    const adapter = new MemoryStorageAdapter();
    const home = createGroup({ name: "Home", sortOrder: 1024 });
    const work = createGroup({ name: "Work", sortOrder: 2048 });
    const tab = await openTab(adapter, [home, work]);
    tab.activeView.set(`group:${home.id}`);
    tab.viewLayout.patch({ mode: "tiles", sort: { column: "state", direction: "asc" } });
    tab.viewLayout.patch({ mode: "tiles" }, "view:done");
    assert.equal(tab.viewLayout.get(`group:${work.id}`).mode, "list", "another group is untouched");
    assert.deepEqual([tab.viewLayout.get("view:new").mode, tab.viewLayout.get("view:new").sort], ["list", { column: "modified", direction: "desc" }], "a virtual view starts with the newest change first");
    tab.viewLayout.reset();
    assert.deepEqual([tab.viewLayout.get().mode, tab.viewLayout.get().sort], ["list", "manual"]);
    assert.equal(tab.viewLayout.get("view:done").mode, "tiles", "reset of one view leaves the others");
    assert.equal(tab.settings.getUiState().views[`group:${home.id}`], undefined, "the entry is removed, not emptied");
});

test("the default visualization (settings.defaultView) applies to every view without its own entry", async () => {
    const tab = await openTab(new MemoryStorageAdapter(), [createGroup({ name: "Home", sortOrder: 1024 })]);
    await tab.settings.set("defaultView", "tiles");
    assert.equal(tab.viewLayout.get("view:all").mode, "tiles");
    tab.viewLayout.patch({ mode: "list" }, "view:all");
    assert.equal(tab.viewLayout.get("view:all").mode, "list", "an own entry wins");
});

test("a new group starts with manual order, list view and no expanded items", async () => {
    const tab = await openTab(new MemoryStorageAdapter(), [createGroup({ name: "Home", sortOrder: 1024 })]);
    const { group } = await tab.groups.create({ name: "Fresh" });
    const layout = tab.viewLayout.get(`group:${group.id}`);
    assert.deepEqual([layout.sort, layout.mode, layout.expanded.size, layout.columns], ["manual", "list", 0, {}]);
    assert.equal(tab.settings.getUiState().views[`group:${group.id}`], undefined);
});

test("AC-78: after a group or an item is deleted, its layout entries are dropped (live, not only on load)", async () => {
    const home = createGroup({ name: "Home", sortOrder: 1024 });
    const tab = await openTab(new MemoryStorageAdapter(), [home]);
    const { group: gone } = await tab.groups.create({ name: "Gone" });
    const parent = (await tab.todos.create({ title: "P", groupId: home.id })).todo;
    const kid = (await tab.todos.create({ title: "K", groupId: home.id })).todo;
    tab.viewLayout.patch({ expanded: [parent.id, kid.id] }, `group:${home.id}`);
    tab.viewLayout.patch({ mode: "tiles" }, `group:${gone.id}`);
    await tab.todos.remove(kid.id);
    tab.settings.pruneUiState();
    assert.deepEqual([...tab.viewLayout.get(`group:${home.id}`).expanded], [parent.id], "the deleted item is no longer expanded");
    await tab.groups.remove(gone.id, home.id);
    tab.settings.pruneUiState();
    assert.equal(tab.settings.getUiState().views[`group:${gone.id}`], undefined, "the deleted group's layout is gone");
});

test("panel widths are limited to a usable range; the sidebar is called 'navigation' in uiState", () => {
    assert.equal(clampWidth("sidebar", 10), 140);
    assert.equal(clampWidth("sidebar", 9999), 480);
    assert.equal(clampWidth("editor", 400.4), 400);
    assert.deepEqual(PANEL_KEYS, { sidebar: "navigation", editor: "editor", related: "related" });
});

if (!isBrowser) {
    test.skip("the separators", "need a DOM; run on the test pages in Edge");
} else {
    const { initLayout } = await import("../../app/core/layout.js");

    function mountBody() {
        const body = document.createElement("div");
        body.id = "app-body";
        body.innerHTML = `<nav id="area-sidebar"></nav><button class="separator" data-target="sidebar"></button><main id="area-workspace"></main><button class="separator" data-target="editor"></button><aside id="area-editor"></aside>`;
        for (const el of body.querySelectorAll("nav,aside")) el.style.width = "300px";
        document.body.append(body);
        return body;
    }

    test("a keyboard resize of a separator is reported with the uiState key; restore applies saved widths and ignores invalid ones", async () => {
        const body = mountBody();
        try {
            const saved = [];
            const panels = initLayout(body, { onResize: (key, width) => saved.push([key, width]) });
            const separator = body.querySelector('[data-target="sidebar"]');
            separator.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
            assert.equal(saved.length, 1);
            assert.equal(saved[0][0], "navigation");
            assert.equal(body.style.getPropertyValue("--w-sidebar"), `${saved[0][1]}px`);
            body.querySelector('[data-target="editor"]').dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
            assert.equal(saved[1][0], "editor");

            body.style.removeProperty("--w-sidebar");
            body.style.removeProperty("--w-editor");
            panels.restore({ navigation: 333, editor: null, related: "wide" });
            assert.equal(body.style.getPropertyValue("--w-sidebar"), "333px");
            assert.equal(body.style.getPropertyValue("--w-editor"), "", "null: the default stays");
            panels.restore({ navigation: 99999 });
            assert.equal(body.style.getPropertyValue("--w-sidebar"), "480px", "clamped");
            panels.restore(undefined);
        } finally { body.remove(); }
    });
}
