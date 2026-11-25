// The browser tab title (feature 2.12, AC-86): the pure title (Node and Edge) and the live title with the editor (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { buildTabTitle, TAB_TITLE_PART_MAX } from "../../app/components/tab-title.js";

suite("Tab title");

test("AC-86: the item title while an item is open, the group otherwise, the plain app name without either", () => {
    assert.equal(buildTabTitle({ itemTitle: "Write report", viewName: "Inbox" }), "Write report — My TODO List");
    assert.equal(buildTabTitle({ itemTitle: null, viewName: "Inbox" }), "Inbox — My TODO List");
    assert.equal(buildTabTitle({ itemTitle: "   ", viewName: "Inbox" }), "Inbox — My TODO List", "a blank title does not make a blank tab");
    assert.equal(buildTabTitle({}), "My TODO List");
});

test("AC-86: unsaved changes put '● ' in front", () => {
    assert.equal(buildTabTitle({ itemTitle: "Write report", dirty: true }), "● Write report — My TODO List");
    assert.equal(buildTabTitle({ viewName: "Inbox", dirty: true }), "● Inbox — My TODO List");
    assert.equal(buildTabTitle({ dirty: true }), "● My TODO List");
});

test("a very long title is cut with an ellipsis; line breaks and runs of spaces collapse; markup stays text", () => {
    const long = buildTabTitle({ itemTitle: "x".repeat(500) });
    assert.equal(long, `${"x".repeat(TAB_TITLE_PART_MAX - 1)}… — My TODO List`);
    assert.equal(buildTabTitle({ itemTitle: "one\n\ntwo   three" }), "one two three — My TODO List");
    assert.equal(buildTabTitle({ itemTitle: "<b>bold</b> & more" }), "<b>bold</b> & more — My TODO List");
});

if (!isBrowser) {
    test.skip("the live tab title with the editor", "needs a DOM; runs on the test pages in Edge");
} else {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    test("AC-86: document.title follows the open item, typing, saving, switching and closing", async () => {
        const { createEventBus } = await import("../../app/core/event-bus.js");
        const { EVENTS } = await import("../../app/core/constants.js");
        const { StorageManager } = await import("../../app/managers/storage-manager.js");
        const { SettingsManager } = await import("../../app/managers/settings-manager.js");
        const { TodoManager } = await import("../../app/managers/todo-manager.js");
        const { createEditor } = await import("../../app/components/todo-editor.js");
        const { bindTabTitle } = await import("../../app/components/tab-title.js");
        const { createGroup } = await import("../../app/models/group-model.js");

        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const group = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div>`;
        document.body.append(root);
        const original = document.title;
        let tabTitle = null;
        const editor = createEditor({ host: root.querySelector("#ed"), appBody: root.querySelector("#app-body"), todos, settings, events, onChange: () => tabTitle?.update() });
        tabTitle = bindTabTitle({ editor, todos, viewName: () => storage.getGroup(group.id)?.name ?? null });
        try {
            assert.equal(document.title, "Inbox — My TODO List", "no item open: the group");
            const a = (await todos.create({ title: "Alpha" })).todo;
            const b = (await todos.create({ title: "Beta" })).todo;
            events.emit(EVENTS.TODO_SELECTED, { id: a.id });
            await sleep(30);
            assert.equal(document.title, "Alpha — My TODO List");

            const input = root.querySelector("#editor-title");
            input.value = "Alpha, renamed";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(document.title, "● Alpha, renamed — My TODO List", "unsaved changes: the dot and the typed title");
            input.value = "";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(document.title, "● Alpha — My TODO List", "an empty draft title falls back to the saved one");
            input.value = "Alpha, renamed";
            input.dispatchEvent(new Event("input", { bubbles: true }));

            await editor.flush();
            assert.equal(document.title, "Alpha, renamed — My TODO List", "saved: no dot");

            events.emit(EVENTS.TODO_SELECTED, { id: b.id });
            await sleep(30);
            assert.equal(document.title, "Beta — My TODO List");

            await todos.remove(b.id);                                          // the open item is deleted: the editor closes
            await sleep(30);
            assert.equal(document.title, "Inbox — My TODO List");
        } finally {
            editor.destroy();
            root.remove();
            document.title = original;
        }
    });
}
