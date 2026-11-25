// Safe mode (AC-64): the actions behind the three buttons (storage part) and the screen itself (DOM part, Edge only).
import { assert, isBrowser, messages, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { AppController } from "../../app/core/app-controller.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { renderSafeMode, rawExportFileName } from "../../app/components/safe-mode.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("Safe mode");

const NOW = "2026-11-24T09:00:00.000Z";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function boot(adapter) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    const settings = new SettingsManager(storage, { events });
    return { storage, settings, controller: new AppController({ storage, settings }) };
}

function validData({ title = "Keep me" } = {}) {
    const group = createGroup({ name: "Work", sortOrder: 1024 }, { now: NOW });
    const todo = createTodo({ groupId: group.id, title, comments: "important text", sortOrder: 1024 }, { now: NOW });
    return {
        group, todo,
        stored: {
            schemaVersion: 1, todos: { [todo.id]: todo }, groups: { [group.id]: group }, settings: { defaultGroupId: group.id, theme: "dark" },
            meta: { lastExportedAt: null, recovery: [], revision: 4, writerId: "old", checkedRevision: 4 }, undoHistory: [], uiState: { tileSize: "large" }
        }
    };
}

test("the raw export holds every stored key, as stored", async () => {
    const { stored } = validData();
    stored.backup = { savedAt: NOW, reason: "import", data: { schemaVersion: 1, todos: {}, groups: {}, settings: {} } };
    const adapter = new MemoryStorageAdapter(stored);
    const { controller } = boot(adapter);
    const raw = await controller.readRaw();
    assert.deepEqual(raw, adapter.snapshot());
    assert.deepEqual(Object.keys(raw).sort(), ["backup", "groups", "meta", "schemaVersion", "settings", "todos", "uiState", "undoHistory"]);
    // damaged data is exported untouched, without validation
    const damaged = new MemoryStorageAdapter({ todos: "not an object", meta: 5 });
    assert.deepEqual(await boot(damaged).controller.readRaw(), { todos: "not an object", meta: 5 });
    assert.equal(JSON.parse(JSON.stringify(raw)).settings.theme, "dark");
});

test("file name of the raw export", () => {
    assert.equal(rawExportFileName(new Date(2026, 10, 24, 9, 5)), "my-todo-raw-data-2026-11-24-0905.json");
    assert.equal(rawExportFileName(new Date(2027, 0, 2, 23, 59)), "my-todo-raw-data-2027-01-02-2359.json");
});

test("start empty keeps a copy of the old data in the backup slot and the app starts normally afterwards", async () => {
    const { stored, todo, group } = validData();
    stored.todos[todo.id].priority = 99;                                   // invalid: this is why we are in safe mode
    const adapter = new MemoryStorageAdapter(stored);
    const { controller, storage } = boot(adapter);
    const first = await controller.startup();
    assert.equal(first.mode, "safe");
    assert.equal(first.reason, "invalid");

    await controller.startEmpty();
    const after = adapter.snapshot();
    assert.deepEqual(after.todos, {});
    assert.equal(Object.keys(after.groups).length, 1);
    assert.equal(Object.values(after.groups)[0].name, "Inbox");
    assert.equal(after.schemaVersion, 1);
    assert.equal(after.settings.defaultGroupId, Object.keys(after.groups)[0]);
    assert.equal(after.settings.theme, "system", "the fresh start has default settings");
    assert.deepEqual(after.undoHistory, []);
    assert.equal(after.meta.revision, 5);
    assert.equal(after.meta.checkedRevision, 5);
    assert.deepEqual(after.backup.data, { schemaVersion: 1, todos: stored.todos, groups: stored.groups, settings: stored.settings }, "the copy is exact, including the invalid value");
    assert.equal(after.backup.reason, "start-empty");
    assert.equal(after.backup.data.todos[todo.id].comments, "important text");
    assert.equal(after.backup.data.groups[group.id].name, "Work");
    assert.equal(after.uiState.tileSize, "large", "layout state is untouched");

    const next = boot(adapter);
    const result = await next.controller.startup();
    assert.deepEqual({ mode: result.mode, firstStart: result.firstStart, repairs: result.repairs }, { mode: "ready", firstStart: false, repairs: [] });
    assert.notEqual(next.storage.getBackup(), null);
    assert.equal(storage.getBackup().reason, "start-empty", "the manager of the safe-mode page sees the copy too");
});

test("start empty works on unreadable shapes and replaces an older backup (one slot)", async () => {
    const adapter = new MemoryStorageAdapter({ todos: [], groups: 7, meta: "x", backup: { savedAt: NOW, reason: "import", data: { schemaVersion: 1, todos: {}, groups: {}, settings: {} } } });
    const { controller } = boot(adapter);
    assert.equal((await controller.startup()).mode, "safe");
    await controller.startEmpty();
    const after = adapter.snapshot();
    assert.equal(after.backup.reason, "start-empty");
    assert.deepEqual(after.backup.data.todos, []);
    assert.equal(after.backup.data.groups, 7);
    assert.equal(after.meta.revision, 1);
    const next = boot(adapter);
    assert.equal((await next.controller.startup()).mode, "ready");
});

test("restore puts the backup back, keeps the backup slot, and the next start migrates and checks it", async () => {
    const { stored, todo } = validData();
    const adapter = new MemoryStorageAdapter(stored);
    const { controller } = boot(adapter);
    assert.equal((await controller.startup()).mode, "ready");
    await controller.startEmpty();                                         // the user's data is now only in the backup
    assert.deepEqual(adapter.snapshot().todos, {});

    const result = await controller.restoreBackup();
    assert.deepEqual(result, { ok: true });
    const restored = adapter.snapshot();
    assert.deepEqual(restored.todos, stored.todos);
    assert.deepEqual(restored.groups, stored.groups);
    assert.equal(restored.settings.theme, "dark");
    assert.deepEqual(restored.undoHistory, []);
    assert.equal(restored.backup.reason, "start-empty", "the backup slot is kept");
    assert.notEqual(restored.meta.checkedRevision, restored.meta.revision, "so the next start runs the integrity check");

    const next = boot(adapter);
    const start = await next.controller.startup();
    assert.equal(start.mode, "ready");
    assert.equal(next.storage.getTodo(todo.id).comments, "important text");
    assert.equal(next.storage.getMeta().checkedRevision, next.storage.getRevision());
});

test("restore without a usable backup writes nothing", async () => {
    const { stored } = validData();
    for (const backup of [undefined, null, {}, { data: "x" }, { data: { schemaVersion: "1", todos: {}, groups: {} } }]) {
        const adapter = new MemoryStorageAdapter({ ...stored, ...(backup === undefined ? {} : { backup }) });
        const before = adapter.snapshot();
        const result = await boot(adapter).controller.restoreBackup();
        assert.deepEqual(result, { ok: false });
        assert.deepEqual(adapter.snapshot(), before);
    }
});

test("every safe-mode text exists in messages.json", () => {
    for (const key of ["safeModeTitle", "safeModeReasonUnreadable", "safeModeReasonInvalid", "safeModeReasonNewer", "safeModeReasonMigration", "safeModeNothingChanged",
        "safeModeRestore", "safeModeExport", "safeModeStartEmpty", "safeModeConfirm", "safeModeCancel", "safeModeConfirmEmpty", "safeModeConfirmRestore",
        "safeModeExported", "safeModeExportFailed", "safeModeRestoreFailed", "safeModeActionFailed"]) assert.ok(messages[key], key);
});

// ---------------------------------------------------------------- the screen (needs a DOM)

if (!isBrowser) {
    test.skip("the safe-mode screen: roles, buttons, confirmation, focus, texts", "needs a DOM; runs on the test pages in Edge");
} else {
    const mount = () => { const box = document.createElement("div"); document.body.append(box); return box; };
    const fakeActions = (extra = {}) => {
        const calls = [];
        return {
            calls,
            actions: {
                exportRaw: async () => { calls.push("exportRaw"); return '{"raw":true}'; },
                download: (name, text) => calls.push(`download:${name}:${text}`),
                startEmpty: async () => { calls.push("startEmpty"); },
                restoreBackup: async () => { calls.push("restoreBackup"); return { ok: true }; },
                reload: () => calls.push("reload"),
                ...extra
            }
        };
    };
    const buttonTexts = (el) => [...el.querySelectorAll(".safe-mode-actions button")].map((b) => b.textContent);
    const confirmButton = (box) => [...box.querySelectorAll(".safe-mode-confirm button")].find((b) => b.textContent === messages.safeModeConfirm.message);

    test("the safe-mode screen: alertdialog with a label and description, focus inside, plain texts", async () => {
        const box = mount();
        const { actions } = fakeActions();
        const evil = "<img src=x onerror=alert(1)>";
        const { element } = renderSafeMode(box, { result: { mode: "safe", reason: "invalid", total: 2, problems: [{ where: "todos", id: evil, field: "title", code: "invalid" }] }, hasBackup: false, actions });
        assert.equal(element.getAttribute("role"), "alertdialog");
        assert.equal(element.getAttribute("aria-modal"), "true");
        assert.equal(document.getElementById(element.getAttribute("aria-labelledby")).textContent, messages.safeModeTitle.message);
        const description = document.getElementById(element.getAttribute("aria-describedby")).textContent;
        assert.ok(description.includes(messages.safeModeReasonInvalid.message) && description.includes(messages.safeModeNothingChanged.message));
        assert.equal(document.activeElement, element, "focus moves into the dialog");
        assert.ok(box.querySelector("[role=status]") !== null && box.querySelector("[role=alert]") !== null);
        assert.equal(box.querySelectorAll("img").length, 0, "problem text is shown as text, never as markup");
        assert.ok(box.querySelector("details").textContent.includes(evil));
        box.remove();
    });

    test("the three choices: restore only when a backup exists, export and start empty always", async () => {
        const { actions } = fakeActions();
        const without = mount();
        renderSafeMode(without, { result: { reason: "unreadable" }, hasBackup: false, actions });
        assert.deepEqual(buttonTexts(without), [messages.safeModeExport.message, messages.safeModeStartEmpty.message]);
        const withBackup = mount();
        renderSafeMode(withBackup, { result: { reason: "invalid" }, hasBackup: true, actions });
        assert.deepEqual(buttonTexts(withBackup), [messages.safeModeRestore.message, messages.safeModeExport.message, messages.safeModeStartEmpty.message]);
        const notWired = mount();
        const { restoreBackup, ...rest } = actions;
        renderSafeMode(notWired, { result: { reason: "invalid" }, hasBackup: true, actions: rest });
        assert.equal(buttonTexts(notWired).length, 2, "no restore button when there is no restore function");
        for (const reason of ["unreadable", "invalid", "newer", "migration", "something-else"]) {
            const box = mount();
            renderSafeMode(box, { result: { reason }, hasBackup: false, actions });
            assert.ok(!box.textContent.includes("[safeMode"), `${reason}: no raw message key shown`);
            box.remove();
        }
        without.remove(); withBackup.remove(); notWired.remove();
    });

    test("export downloads the raw text with a dated file name and needs no confirmation", async () => {
        const box = mount();
        const { actions, calls } = fakeActions();
        renderSafeMode(box, { result: { reason: "invalid" }, hasBackup: false, actions, now: () => new Date(2026, 10, 24, 9, 5) });
        box.querySelector(".safe-mode-actions button").click();
        await sleep(10);
        assert.deepEqual(calls, ["exportRaw", 'download:my-todo-raw-data-2026-11-24-0905.json:{"raw":true}']);
        assert.equal(box.querySelector("[role=status]").textContent, messages.safeModeExported.message.replace("$1", "my-todo-raw-data-2026-11-24-0905.json"));
        assert.equal(box.querySelector("[role=alert]").textContent, "");
        // a failing export is reported, nothing else happens
        const failing = mount();
        const f = fakeActions({ exportRaw: async () => { throw new Error("no"); } });
        renderSafeMode(failing, { result: { reason: "invalid" }, hasBackup: false, actions: f.actions });
        failing.querySelector(".safe-mode-actions button").click();
        await sleep(10);
        assert.equal(failing.querySelector("[role=alert]").textContent, messages.safeModeExportFailed.message);
        assert.deepEqual(f.calls, []);
        box.remove(); failing.remove();
    });

    test("start empty and restore ask first; cancel changes nothing and returns focus; confirm runs and reloads", async () => {
        const box = mount();
        const { actions, calls } = fakeActions();
        renderSafeMode(box, { result: { reason: "invalid" }, hasBackup: true, actions });
        const [restore, , empty] = [...box.querySelectorAll(".safe-mode-actions button")];
        const confirmBox = box.querySelector(".safe-mode-confirm");
        assert.equal(confirmBox.hidden, true);

        empty.click();
        assert.equal(confirmBox.hidden, false);
        assert.ok(confirmBox.textContent.includes(messages.safeModeConfirmEmpty.message));
        assert.ok(confirmBox.textContent.includes(messages.safeModeConfirmEmptyReplacesBackup.message), "an existing backup is mentioned");
        assert.equal(document.activeElement.textContent, messages.safeModeCancel.message, "the safe choice has the focus");
        assert.deepEqual(calls, [], "nothing ran yet");
        confirmBox.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        assert.equal(confirmBox.hidden, true);
        assert.equal(document.activeElement, empty, "focus returns to the button that opened the question");
        assert.deepEqual(calls, []);

        restore.click();
        assert.ok(confirmBox.textContent.includes(messages.safeModeConfirmRestore.message));
        confirmButton(box).click();
        await sleep(10);
        assert.deepEqual(calls, ["restoreBackup", "reload"]);

        calls.length = 0;
        empty.click();
        confirmButton(box).click();
        await sleep(10);
        assert.deepEqual(calls, ["startEmpty", "reload"]);
        box.remove();
    });

    test("a failed restore or start empty shows a message and does not reload", async () => {
        const box = mount();
        const f = fakeActions({ restoreBackup: async () => ({ ok: false }), startEmpty: async () => { throw new Error("write failed"); } });
        renderSafeMode(box, { result: { reason: "invalid" }, hasBackup: true, actions: f.actions });
        const [restore, , empty] = [...box.querySelectorAll(".safe-mode-actions button")];
        restore.click(); confirmButton(box).click(); await sleep(10);
        assert.equal(box.querySelector("[role=alert]").textContent, messages.safeModeRestoreFailed.message);
        empty.click(); confirmButton(box).click(); await sleep(10);
        assert.equal(box.querySelector("[role=alert]").textContent, messages.safeModeActionFailed.message);
        assert.deepEqual(f.calls, []);
        assert.equal(box.querySelector(".safe-mode").getAttribute("aria-busy"), "false");
        box.remove();
    });
}
