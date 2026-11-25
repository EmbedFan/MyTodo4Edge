// Minimal item list, editor stub and the New TODO flow (AC-01 in the UI, AC-66). DOM tests: they run on the test pages in Edge.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("Item list");

if (!isBrowser) {
    test.skip("item list, editor and New TODO flow", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { createItemList } = await import("../../app/components/item-list.js");
    const { createEditor } = await import("../../app/components/todo-editor.js");
    const { bindNewTodo } = await import("../../app/components/new-todo.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const { createGroup } = await import("../../app/models/group-model.js");

    async function mount({ clearFilters } = {}) {
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><main id="ws"><p class="placeholder">x</p></main>
            <section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div><button id="new" disabled>New</button>
            <div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="a"></div>`;
        document.body.append(root);
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const group = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const q = (id) => root.querySelector(`#${id}`);
        const notifier = createNotifier({ elements: { toastHost: q("toasts"), bannerHost: q("banners"), politeRegion: q("p"), assertiveRegion: q("a") } });
        const ws = q("ws");
        ws.querySelector(".placeholder").remove();
        const list = createItemList({ host: ws, todos, storage, events });
        createEditor({ host: q("ed"), appBody: q("app-body"), todos, settings, events });
        bindNewTodo({ button: q("new"), todos, list, storage, notifier, clearFilters });
        return { root, q, todos, list, notifier, storage, events, cleanup: () => root.remove() };
    }

    test("an empty list shows the empty text; items show title, state and priority", async () => {
        const { q, root, todos, cleanup } = await mount();
        try {
            assert.equal(root.querySelector(".item-list").hidden, true);
            assert.equal(root.querySelector("#ws > .placeholder").hidden, false);
            await todos.create({ title: "Pay rent", priority: 3 });
            const row = root.querySelector(".item-row");
            assert.equal(row.querySelector(".item-title").textContent, "Pay rent");
            assert.equal(row.querySelector("[data-state]").textContent, "Opened");
            assert.equal(row.querySelector("[data-priority]").textContent, "High");
            assert.equal(q("app-body").dataset.selection, "none");
        } finally { cleanup(); }
    });

    test("titles are shown as text, never as markup", async () => {
        const { root, todos, cleanup } = await mount();
        try {
            await todos.create({ title: "<img src=x onerror=alert(1)><b>bold</b>" });
            assert.equal(root.querySelector(".item-title").textContent, "<img src=x onerror=alert(1)><b>bold</b>");
            assert.equal(root.querySelector(".item-row img, .item-row b"), null);
        } finally { cleanup(); }
    });

    test("a click on a row selects the item and opens the editor", async () => {
        const { q, root, todos, cleanup } = await mount();
        try {
            const { todo } = await todos.create({ title: "Open me" });
            root.querySelector(".item-row").click();
            await new Promise((resolve) => setTimeout(resolve, 30));          // the editor saves a dirty draft first, so opening is asynchronous
            assert.equal(q("app-body").dataset.selection, "item");
            assert.equal(root.querySelector("#editor-title").value, "Open me");
            assert.equal(root.querySelector(".item-row").getAttribute("aria-current"), "true");
            assert.equal(root.querySelector(`[data-id="${todo.id}"]`) !== null, true);
        } finally { cleanup(); }
    });

    test("AC-66: + New TODO creates, selects, selects the title text and offers [Show in list]", async () => {
        const { q, root, storage, cleanup } = await mount();
        try {
            q("new").click();
            await new Promise((resolve) => setTimeout(resolve, 100));
            const items = Object.values(storage.getAllTodos());
            assert.equal(items.length, 1);
            const input = root.querySelector("#editor-title");
            assert.equal(input.value, "New TODO");
            assert.equal(document.activeElement, input, "the title field has the focus");
            assert.equal(input.selectionStart, 0);
            assert.equal(input.selectionEnd, input.value.length, "the whole title is selected");
            assert.equal(q("app-body").dataset.selection, "item");
            const toast = root.querySelector(".toast");
            assert.ok(toast.textContent.includes("Created in Inbox"));
            assert.ok(toast.querySelector(".toast-action").textContent === "Show in list");
            toast.querySelector(".toast-action").click();
            await new Promise((resolve) => setTimeout(resolve, 20));
            assert.equal(document.activeElement.classList.contains("item-row"), true, "[Show in list] focuses the row");
        } finally { cleanup(); }
    });

    test("AC-66: a filter that would hide the new item is cleared and the toast says so", async () => {
        let cleared = 0;
        const { q, root, cleanup } = await mount({ clearFilters: () => { cleared++; return true; } });
        try {
            q("new").click();
            await new Promise((resolve) => setTimeout(resolve, 100));
            assert.equal(cleared, 1);
            assert.ok(root.querySelector(".toast").textContent.includes("filter was cleared"));
        } finally { cleanup(); }
    });

    test("the list follows undo of a creation and the editor closes for a vanished item", async () => {
        const { q, root, storage, events, cleanup } = await mount();
        try {
            q("new").click();
            await new Promise((resolve) => setTimeout(resolve, 100));
            assert.equal(root.querySelectorAll(".item-row").length, 1);
            assert.equal(q("app-body").dataset.selection, "item");
            const { UndoManager } = await import("../../app/managers/undo-manager.js");
            const outcome = await new UndoManager(storage, { events }).undo();
            assert.equal(outcome.ok, true);
            assert.equal(root.querySelectorAll(".item-row").length, 0);
            assert.equal(q("app-body").dataset.selection, "none");
        } finally { cleanup(); }
    });
}
