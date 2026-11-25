// The import flow and its dialogs (feature 3.8): AC-35 (the user is told), AC-36 (the failure dialog), AC-69. Edge only.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";

suite("Import flow");

if (!isBrowser) {
    test.skip("the import flow and its dialogs", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { ImportExportManager } = await import("../../app/managers/import-export-manager.js");
    const { createImportFlow } = await import("../../app/components/import-flow.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const { createTodo } = await import("../../app/models/todo-model.js");
    const { WriteFailedError } = await import("../lib/memory-adapter.js");

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const T = "2026-11-20T10:00:00.000Z";
    const fileOf = (data, name = "backup.json") => ({ name, text: async () => (typeof data === "string" ? data : JSON.stringify(data)) });
    const backup = (todos, groups = [createGroup({ name: "Inbox", sortOrder: 1024 }, { id: uuid(100), now: T })], settings = {}) => ({
        schemaVersion: 1, appVersion: "1.0.0", exportedAt: "2026-11-20T12:00:00.000Z",
        todos: Object.fromEntries(todos.map((t) => [t.id, t])), groups: Object.fromEntries(groups.map((g) => [g.id, g])), settings
    });
    const todoFor = (n, groupId, fields = {}) => createTodo({ groupId, title: `File item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: T });

    async function mount({ editorOk = true, chooser } = {}) {
        const adapter = new MemoryStorageAdapter();
        const events = createEventBus();
        const storage = new StorageManager(adapter, { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const manager = new ImportExportManager(storage, { events });
        const root = document.createElement("div");
        root.innerHTML = `<div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const calls = { flush: 0, choose: 0 };
        const editor = { flushForOperation: async () => { calls.flush++; return editorOk; } };
        let nextFile = null;
        const flow = createImportFlow({ manager, editor, notifier, events, chooseFile: chooser ?? (async () => { calls.choose++; return nextFile; }) });
        const snapshot = () => structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups(), settings: storage.getSettings() });
        return { adapter, storage, settings, todos, manager, flow, root, q, calls, inbox, snapshot, setFile: (f) => { nextFile = f; }, cleanup: () => { document.querySelectorAll("dialog").forEach((d) => d.remove()); root.remove(); } };
    }
    const dialog = () => document.querySelector("dialog[open]");
    const button = (label) => [...document.querySelectorAll("dialog[open] button")].filter((b) => b.textContent === label).pop();

    test("AC-69: the open editor is saved first; when that fails the file chooser does not even open", async () => {
        const m = await mount({ editorOk: false });
        try {
            assert.deepEqual(await m.flow.run(), { ok: false, reason: "notSaved" });
            assert.equal(m.calls.choose, 0);
            const ok = await mount();
            try { ok.setFile(null); await ok.flow.run(); assert.equal(ok.calls.flush, 1); assert.equal(ok.calls.choose, 1); } finally { ok.cleanup(); }
        } finally { m.cleanup(); }
    });

    test("AC-35: a file that cannot be imported gets a dialog with the reason; the data is unchanged and no backup is made", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Mine" });
            const before = m.snapshot();
            for (const [content, expected] of [["{oops", "The file is not valid JSON."], ["[1]", "The file is not a My TODO List backup."], [{ ...backup([]), schemaVersion: 7, appVersion: "9.9.9" }, "This backup was made by a newer version (9.9.9) of My TODO List. Update the extension to import it."]]) {
                m.setFile(fileOf(content, "bad.json"));
                const running = m.flow.run();
                await sleep(60);
                assert.equal(dialog().querySelector("h2").textContent, "This file cannot be imported");
                assert.ok(dialog().textContent.includes(expected), dialog().textContent);
                assert.ok(dialog().textContent.includes("Your data was not changed."));
                button("Close").click();
                const result = await running;
                assert.deepEqual([result.ok, result.reason], [false, "rejected"]);
            }
            m.setFile(fileOf({ ...backup([]), todos: { [uuid(1)]: { id: uuid(1), title: "x", state: "waiting" } } }, "damaged.json"));
            const running = m.flow.run();
            await sleep(60);
            assert.ok(dialog().textContent.includes("problems were found"));
            assert.ok(dialog().querySelectorAll(".import-problems li").length > 0, "the first problems are listed");
            button("Close").click();
            await running;
            assert.deepEqual(m.snapshot(), before);
            assert.equal(m.storage.getBackup(), null);
        } finally { m.cleanup(); }
    });

    test("the options dialog shows the file, merge as the default, a live preview and 'Import settings' off; Cancel changes nothing", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Local only" });
            const imported = backup([todoFor(1, uuid(100)), todoFor(2, uuid(100))], undefined, { theme: "dark" });
            m.setFile(fileOf(imported));
            const before = m.snapshot();
            const running = m.flow.run();
            await sleep(60);
            const d = dialog();
            assert.equal(d.querySelector("h2").textContent, "Import a backup");
            assert.ok(d.textContent.includes("The file has 2 items in 1 groups"), d.textContent);
            assert.ok(d.textContent.includes("version 1.0.0"));
            assert.equal(d.querySelector('input[value="merge"]').checked, true);
            assert.equal(d.querySelector('input[name="importSettings"]').checked, false, "settings are not imported by default");
            assert.equal(d.querySelector(".import-preview").textContent, "2 new, 0 overwritten, 0 removed");
            d.querySelector('input[value="replace"]').click();
            assert.equal(d.querySelector(".import-preview").textContent, "2 new, 0 overwritten, 1 removed", "the preview follows the mode");
            assert.equal(d.querySelector(".import-preview").getAttribute("role"), "status");
            button("Cancel").click();
            assert.deepEqual((await running).reason, "cancelled");
            assert.deepEqual(m.snapshot(), before);
            assert.equal(m.storage.getBackup(), null, "nothing was written, not even a backup");
        } finally { m.cleanup(); }
    });

    test("merge: imports, tells the counts in a toast, keeps the backup; settings only when ticked", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Local only" });
            m.setFile(fileOf(backup([todoFor(1, uuid(100)), todoFor(2, uuid(100))], undefined, { theme: "dark", defaultPriority: 3 })));
            let running = m.flow.run();
            await sleep(60);
            button("Import").click();
            let result = await running;
            assert.equal(result.ok, true);
            assert.deepEqual(Object.values(m.storage.getAllTodos()).map((t) => t.title).sort(), ["File item 1", "File item 2", "Local only"]);
            assert.equal(m.settings.get("theme"), "system", "settings were not imported");
            assert.equal(m.root.querySelector(".toast-text").textContent, "Import finished: 2 new, 0 overwritten, 0 removed");
            assert.ok(m.manager.backupInfo(), "the backup is kept");

            m.setFile(fileOf(backup([todoFor(3, uuid(100))], undefined, { theme: "dark", defaultPriority: 3 })));
            running = m.flow.run();
            await sleep(60);
            dialog().querySelector('input[name="importSettings"]').click();
            button("Import").click();
            result = await running;
            assert.equal(result.ok, true);
            assert.deepEqual([m.settings.get("theme"), m.settings.get("defaultPriority")], ["dark", 3], "settings imported when ticked");
        } finally { m.cleanup(); }
    });

    test("replace asks again with the number of items that will be removed; No keeps everything, Yes replaces", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Will go 1" });
            await m.todos.create({ title: "Will go 2" });
            m.setFile(fileOf(backup([todoFor(1, uuid(100))])));
            let running = m.flow.run();
            await sleep(60);
            dialog().querySelector('input[value="replace"]').click();
            button("Import").click();
            await sleep(60);
            assert.equal(dialog().querySelector("h2").textContent, "Replace your data?");
            assert.ok(dialog().textContent.includes("2 of your items are not in the file and will be removed"));
            assert.equal(document.activeElement.textContent, "Cancel", "a destructive question starts on Cancel");
            button("Cancel").click();
            assert.equal((await running).reason, "cancelled");
            assert.equal(Object.keys(m.storage.getAllTodos()).length, 2, "nothing removed");

            m.setFile(fileOf(backup([todoFor(1, uuid(100))])));
            running = m.flow.run();
            await sleep(60);
            dialog().querySelector('input[value="replace"]').click();
            button("Import").click();
            await sleep(60);
            button("Replace").click();
            const result = await running;
            assert.equal(result.ok, true);
            assert.deepEqual(Object.values(m.storage.getAllTodos()).map((t) => t.title), ["File item 1"]);
            assert.equal(m.root.querySelector(".toast-text").textContent, "Import finished: 1 new, 0 overwritten, 2 removed");
        } finally { m.cleanup(); }
    });

    test("AC-36: when applying fails a dialog says the data was put back; the data is as before", async () => {
        const m = await mount();
        try {
            await m.todos.create({ title: "Precious" });
            const before = m.snapshot();
            m.setFile(fileOf(backup([todoFor(1, uuid(100))])));
            const realSet = m.adapter.set.bind(m.adapter);
            let calls = 0;
            m.adapter.set = async (values) => { calls++; if (calls === 2) throw new WriteFailedError(); return realSet(values); };
            const running = m.flow.run();
            await sleep(60);
            dialog().querySelector('input[value="replace"]').click();
            button("Import").click();
            await sleep(60);
            button("Replace").click();
            await sleep(200);
            m.adapter.set = realSet;
            assert.equal(dialog().querySelector("h2").textContent, "The import failed");
            assert.ok(dialog().textContent.includes("Your data was put back exactly as it was before the import."));
            button("Close").click();
            const result = await running;
            assert.deepEqual([result.ok, result.reason, result.restored], [false, "applyFailed", true]);
            assert.deepEqual(m.snapshot(), before);
        } finally { m.cleanup(); }
    });

    test("repairs are announced before the import: the options dialog says how many values will be repaired", async () => {
        const m = await mount();
        try {
            m.setFile(fileOf(backup([todoFor(1, uuid(100), { color: "tomato", title: "x".repeat(1100) })])));
            const running = m.flow.run();
            await sleep(60);
            assert.ok(dialog().textContent.includes("2 values in the file will be repaired"), dialog().textContent);
            button("Cancel").click();
            await running;
        } finally { m.cleanup(); }
    });
}
