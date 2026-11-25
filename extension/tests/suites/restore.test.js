// Restore before import (feature 3.9): AC-57, AC-64. The flow, the notice in other tabs and the safe-mode connection (Node and Edge);
// the Settings -> Data row (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { AppController } from "../../app/core/app-controller.js";
import { IMPORT_MODES } from "../../app/core/import-plan.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { ImportExportManager } from "../../app/managers/import-export-manager.js";
import { createRestoreFlow, watchRestore } from "../../app/components/restore-flow.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("Restore");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T = "2026-11-20T10:00:00.000Z";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openTab(adapter = new MemoryStorageAdapter()) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let inbox = Object.values(storage.getGroups())[0] ?? null;
    if (!inbox) {
        inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    }
    return { storage, settings, events, adapter, inbox, todos: new TodoManager(storage, settings, { events }), manager: new ImportExportManager(storage, { events }), undo: new UndoManager(storage, { events }) };
}
const fileText = (todos, inbox) => JSON.stringify({ schemaVersion: 1, appVersion: "1.0.0", exportedAt: T, todos: Object.fromEntries(todos.map((t) => [t.id, t])), groups: { [inbox.id]: inbox }, settings: {} });
const imported = (n, inbox) => createTodo({ groupId: inbox.id, title: `File item ${n}`, sortOrder: n * 1024 }, { id: uuid(n), now: T });
const snap = (storage) => structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups(), settings: storage.getSettings() });
async function importReplace(tab, items) {
    const prepared = tab.manager.prepareImport(fileText(items, tab.inbox)).prepared;
    const result = await tab.manager.applyImport(prepared, { mode: IMPORT_MODES.REPLACE });
    assert.equal(result.ok, true);
}

test("backupDiff counts the items added, changed and deleted since the backup; deleteBackup empties the slot", async () => {
    const tab = await openTab();
    const a = (await tab.todos.create({ title: "Keep" })).todo;
    const b = (await tab.todos.create({ title: "Change" })).todo;
    const c = (await tab.todos.create({ title: "Delete" })).todo;
    assert.equal(tab.manager.backupDiff(), null, "no backup yet");
    await importReplace(tab, [{ ...a }, { ...b }, { ...c }]);                             // the backup holds a, b, c
    await tab.todos.update(b.id, { title: "Changed" });
    await tab.todos.remove(c.id);
    await tab.todos.create({ title: "New one" });
    await tab.todos.create({ title: "New two" });
    assert.deepEqual(tab.manager.backupDiff(), { added: 2, changed: 1, deleted: 1, total: 4 });
    assert.equal(await tab.manager.deleteBackup(), true);
    assert.equal(tab.manager.backupInfo(), null);
    assert.equal(await tab.manager.deleteBackup(), false);
});

test("AC-57: Restore returns the data to its state before the import in one atomic write, clears the undo history and keeps a way back", async () => {
    const tab = await openTab();
    await tab.todos.create({ title: "Original 1" });
    await tab.todos.create({ title: "Original 2" });
    const before = snap(tab.storage);
    await importReplace(tab, [imported(1, tab.inbox)]);
    await tab.todos.create({ title: "After the import" });
    assert.ok(tab.undo.size() > 0);
    const beforeRestore = snap(tab.storage);

    const messages = [];
    const toasts = [];
    const flow = createRestoreFlow({
        manager: tab.manager, editor: { flushForOperation: async () => true }, notifier: { announce: (x) => messages.push(x), toast: (o) => toasts.push(o.message) },
        confirm: async (args) => { messages.push(args.message); return true; }
    });
    const outcome = await flow.run();
    assert.equal(outcome.ok, true);
    assert.deepEqual(snap(tab.storage).todos, before.todos, "the data before the import");
    assert.deepEqual(snap(tab.storage).groups, before.groups);
    assert.equal(tab.undo.size(), 0, "the undo history is cleared");
    assert.deepEqual(tab.storage.getBackup().data.todos, beforeRestore.todos, "the replaced data is the new backup");
    assert.ok(messages[0].includes("This replaces 4 items that changed since then"), messages[0]);
    assert.ok(messages[0].includes("Since then: 2 added, 0 changed, 2 deleted."), messages[0]);
    assert.ok(toasts[0].startsWith("Restored the data from before the import on"));
    assert.equal((await createRestoreFlow({ manager: tab.manager, editor: { flushForOperation: async () => true }, notifier: { announce() {}, toast() {} }, confirm: async () => true }).run()).ok, true, "and it can be reversed once");
    assert.equal(Object.values(tab.storage.getAllTodos()).some((t) => t.title === "After the import"), true);
});

test("the restore question: Cancel changes nothing; no backup, an unsaved editor or a busy flow are reported", async () => {
    const tab = await openTab();
    const calls = [];
    const notifier = { announce() {}, toast() {} };
    const mk = (over = {}) => createRestoreFlow({ manager: tab.manager, editor: { flushForOperation: async () => true }, notifier, confirm: async () => false, ...over });
    assert.deepEqual(await mk().run(), { ok: false, reason: "noBackup" });
    await importReplace(tab, [imported(1, tab.inbox)]);
    const before = snap(tab.storage);
    assert.deepEqual(await mk().run(), { ok: false, reason: "cancelled" });
    assert.deepEqual(snap(tab.storage), before);
    assert.deepEqual(await mk({ editor: { flushForOperation: async () => { calls.push("flush"); return false; } } }).run(), { ok: false, reason: "notSaved" });
    let release;
    const slow = mk({ confirm: () => new Promise((resolve) => { release = resolve; }) });
    const first = slow.run();
    await sleep(10);
    assert.deepEqual(await slow.run(), { ok: false, reason: "busy" });
    release(false);
    await first;
});

test("other open tabs follow the restore through the live sync and are told once: 'Data was restored in another tab.'", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = await openTab(adapter);
    const b = await openTab(adapter);
    await a.todos.create({ title: "Before" });
    await importReplace(a, [imported(1, a.inbox)]);
    await b.storage.load();
    const told = [];
    watchRestore({ storage: b.storage, events: b.events, notifier: { announce: (text) => told.push(["announce", text]), toast: (o) => told.push(["toast", o.message]) } });
    await a.manager.restoreBackup();
    for (let i = 0; i < 100 && told.length < 2; i++) await sleep(20);          // wait for the live sync, not a fixed time
    assert.deepEqual(told, [["announce", "Data was restored in another tab."], ["toast", "Data was restored in another tab."]]);
    assert.deepEqual(Object.values(b.storage.getAllTodos()).map((t) => t.title), ["Before"], "tab B shows the restored data");
    await a.todos.create({ title: "Later" });                                     // an ordinary change later says nothing
    await sleep(40);
    assert.equal(told.length, 2);
});

test("AC-64: the safe-mode restore works with the real backup of an import", async () => {
    const adapter = new MemoryStorageAdapter();
    const tab = await openTab(adapter);
    await tab.todos.create({ title: "Before the import" });
    const before = snap(tab.storage);
    await importReplace(tab, [imported(1, tab.inbox)]);

    // The data is damaged afterwards: the next start goes to safe mode.
    await tab.storage.rawTransaction(() => ({ set: { todos: { broken: { nope: true } } } }), { label: "damage" });
    const controller = new AppController({ storage: tab.storage, settings: tab.settings });
    const started = await controller.startup();
    assert.deepEqual([started.mode, started.reason], ["safe", "invalid"]);
    assert.ok(tab.storage.getBackup() !== null, "the safe-mode screen would offer the restore button");

    const outcome = await new ImportExportManager(tab.storage).restoreBackup({ keepCurrentAsBackup: false, check: false });
    assert.equal(outcome.ok, true);

    const again = await openTab(adapter);
    const next = await new AppController({ storage: again.storage, settings: again.settings }).startup();
    assert.equal(next.mode, "ready", JSON.stringify(next));
    assert.deepEqual(snap(again.storage).todos, before.todos, "the data from before the import is back");
    assert.deepEqual(again.manager.backupInfo() !== null, true, "the backup slot stays");
});

if (!isBrowser) {
    test.skip("the Settings -> Data backup row", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createDataSection } = await import("../../app/components/data-section.js");
    const { openSettingsDialog } = await import("../../app/components/settings-dialog.js");
    const { GroupManager } = await import("../../app/managers/group-manager.js");

    test("Settings -> Data shows 'Data before the last import (date, time)' with [Restore] [Delete] only while a backup exists", async () => {
        const tab = await openTab();
        const groups = new GroupManager(tab.storage, { events: tab.events });
        const flows = { exportFlow: { run: async () => {} }, restoreFlow: { run: async () => { await tab.manager.restoreBackup(); return { ok: true }; } } };
        const confirms = [];
        const section = createDataSection({ flows, manager: tab.manager, events: tab.events, confirm: async (args) => { confirms.push(args.title); return true; } });
        const opener = document.createElement("button");
        document.body.append(opener);
        const dialog = openSettingsDialog({ settings: tab.settings, groups, events: tab.events, opener, extraSections: [section] });
        try {
            const row = dialog.element.querySelector(".settings-data-backup");
            const restore = row.querySelector(".settings-backup-restore");
            const remove = row.querySelector(".settings-backup-delete");
            assert.equal(row.querySelector(".settings-backup-text").textContent, "There is no backup of the data before an import.");
            assert.deepEqual([restore.hidden, remove.hidden], [true, true]);

            await tab.todos.create({ title: "Mine" });
            await importReplace(tab, [imported(1, tab.inbox)]);
            await sleep(40);
            assert.ok(/^Data before the last import \(.+\): 1 items in 1 groups\.$/.test(row.querySelector(".settings-backup-text").textContent), row.querySelector(".settings-backup-text").textContent);
            assert.deepEqual([restore.hidden, remove.hidden], [false, false]);

            restore.click();
            await sleep(80);
            assert.deepEqual(Object.values(tab.storage.getAllTodos()).map((t) => t.title), ["Mine"], "Restore brought the data back");

            remove.click();
            await sleep(60);
            assert.deepEqual(confirms, ["Delete the backup from before the import?"]);
            assert.equal(tab.manager.backupInfo(), null);
            assert.equal(row.querySelector(".settings-backup-text").textContent, "There is no backup of the data before an import.");
        } finally { dialog.close(); opener.remove(); document.querySelectorAll("dialog").forEach((d) => d.remove()); }
    });
}
