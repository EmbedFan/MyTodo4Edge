// Export (feature 3.7): AC-27, AC-63 (the structure; the round trip into an empty store is added with the import in 3.8), AC-69.
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { ImportExportManager, EXPORT_KEYS, backupFileName } from "../../app/managers/import-export-manager.js";
import { createExportFlow } from "../../app/components/export-flow.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Export");

async function openTab() {
    const events = createEventBus();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
    await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events });
    const groups = new GroupManager(storage, { events });
    const manager = new ImportExportManager(storage, { appVersion: () => "1.2.3" });
    return { storage, settings, todos, groups, manager, inbox, events };
}

test("AC-63: the file name has the date and the time: my-todo-backup-YYYY-MM-DD-HHmm.json", () => {
    assert.equal(backupFileName(new Date(2026, 10, 25, 9, 5)), "my-todo-backup-2026-11-25-0905.json");
    assert.equal(backupFileName(new Date(2027, 0, 3, 23, 59)), "my-todo-backup-2027-01-03-2359.json");
    assert.ok(/^my-todo-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(backupFileName()));
});

test("AC-27 / AC-63: the export contains exactly schemaVersion, appVersion, exportedAt, todos, groups and settings", async () => {
    const { storage, todos, manager, inbox, settings } = await openTab();
    await todos.create({ title: "One", comments: "text", color: "#aabbcc" });
    await settings.setVirtualView("done", { name: "Finished" });
    // Things that must never be exported are present in storage:
    await storage.transaction((tx) => {
        tx.setBackup({ savedAt: "2026-01-01T00:00:00.000Z", reason: "import", data: { todos: {}, groups: {}, schemaVersion: 1 } });
        tx.setMeta("recovery", [{ itemId: "x" }]);
        tx.setMeta("lastExportedAt", "2026-01-02T00:00:00.000Z");
    }, { label: "extras", undo: false });
    storage.setUiState({ sidebarCollapsed: true });

    const { fileName, text, data } = manager.buildExport(new Date(2026, 10, 25, 14, 30));
    assert.equal(fileName, "my-todo-backup-2026-11-25-1430.json");
    assert.deepEqual(Object.keys(JSON.parse(text)).sort(), [...EXPORT_KEYS].sort());
    assert.deepEqual(Object.keys(data), [...EXPORT_KEYS]);
    assert.equal(data.schemaVersion, 1);
    assert.equal(data.appVersion, "1.2.3");
    assert.ok(!Number.isNaN(Date.parse(data.exportedAt)));
    assert.deepEqual(Object.values(data.groups).map((g) => g.name), ["Inbox"]);
    assert.deepEqual(Object.values(data.todos).map((t) => [t.title, t.comments, t.color]), [["One", "text", "#aabbcc"]]);
    assert.equal(data.settings.virtualViews.done.name, "Finished");
    assert.equal(data.settings.defaultGroupId, inbox.id);
    for (const never of ["backup", "undoHistory", "meta", "uiState", "recovery", "lastExportedAt"]) assert.ok(!text.includes(`"${never}"`), `${never} is not exported`);
    assert.equal(text, JSON.stringify(JSON.parse(text), null, 2), "readable, indented JSON");
});

test("the exported data is a copy: changing it never touches the (frozen) stored data", async () => {
    const { storage, todos, manager } = await openTab();
    const { todo } = await todos.create({ title: "Original" });
    const data = manager.buildData();
    data.todos[todo.id].title = "Changed";
    delete data.groups[Object.keys(data.groups)[0]];
    assert.equal(storage.getTodo(todo.id).title, "Original");
    assert.equal(Object.keys(storage.getGroups()).length, 1);
});

test("exporting hands the file to the download, then records the date and the revision in meta; an empty store exports too", async () => {
    const { storage, todos, manager } = await openTab();
    assert.equal(manager.lastExportedAt(), null);
    const saved = [];
    const result = await manager.exportBackup({ download: (name, text) => saved.push([name, text]), date: new Date(2026, 10, 25, 8, 0) });
    assert.equal(saved.length, 1);
    assert.equal(saved[0][0], "my-todo-backup-2026-11-25-0800.json");
    assert.deepEqual(result.counts, { todos: 0, groups: 1 });
    assert.equal(result.fileName, saved[0][0]);
    assert.ok(result.bytes > 100);
    assert.equal(manager.lastExportedAt(), JSON.parse(saved[0][1]).exportedAt);
    assert.equal(manager.changesSinceExport(), 0, "nothing changed since the export");
    await todos.create({ title: "A" });
    await todos.create({ title: "B" });
    assert.equal(manager.changesSinceExport(), 2, "every write after the export counts");
    assert.ok(storage.getUndoHistory().every((e) => e.label !== "export"), "an export is not an undo step");
});

test("a download that fails records nothing (the reminder keeps nagging)", async () => {
    const { manager } = await openTab();
    await assert.rejects(() => manager.exportBackup({ download: () => { throw new Error("blocked"); } }));
    assert.equal(manager.lastExportedAt(), null);
});

test("the export flow saves the open editor first (AC-69), downloads, announces and shows the toast; a failure is announced and nothing is recorded", async () => {
    const { manager } = await openTab();
    const log = [];
    const notifier = { announce: (text, options) => log.push(["announce", text, options?.assertive === true]), toast: (options) => log.push(["toast", options.message]) };
    let editorOk = true;
    const editor = { flushForOperation: async () => { log.push(["flush"]); return editorOk; } };
    const files = [];
    const flow = createExportFlow({ manager, editor, notifier, download: (name, text) => files.push([name, text]) });

    const ok = await flow.run();
    assert.equal(ok.ok, true);
    assert.equal(log[0][0], "flush", "the editor is saved before anything is read");
    assert.equal(files.length, 1);
    assert.ok(log.some(([kind, text]) => kind === "toast" && text === `Backup saved: ${ok.fileName}`), JSON.stringify(log));
    assert.ok(log.some(([kind, text]) => kind === "announce" && text === `Backup saved: ${ok.fileName}`));

    editorOk = false;                                      // an invalid edit the user chose to fix: no export
    assert.deepEqual(await flow.run(), { ok: false, reason: "notSaved" });
    assert.equal(files.length, 1);

    editorOk = true;
    const failing = createExportFlow({ manager, editor, notifier, download: () => { throw new Error("blocked"); } });
    log.length = 0;
    const failed = await failing.run();
    assert.equal(failed.reason, "failed");
    assert.ok(log.some(([kind, text, assertive]) => kind === "announce" && text === "The backup file could not be created." && assertive));
});
