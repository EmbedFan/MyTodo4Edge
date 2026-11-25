// The export reminder (feature 3.11): AC-68. The rule (Node and Edge), the status bar control and the switch in Settings -> Data (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { REMINDER_CHANGES, REMINDER_DAYS, reminderState } from "../../app/core/export-reminder.js";

suite("Export reminder");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const ago = (days) => new Date(NOW - days * DAY).toISOString();

test("AC-68: the reminder is due after 30 days or after 50 changes since the last export; never exported counts the changes", () => {
    assert.equal(REMINDER_DAYS, 30);
    assert.equal(REMINDER_CHANGES, 50);
    const state = (lastExportedAt, changes, extra = {}) => reminderState({ lastExportedAt, changes, now: NOW, ...extra });
    assert.deepEqual([state(ago(1), 0).due, state(ago(29), 49).due], [false, false]);
    assert.deepEqual([state(ago(30), 0).due, state(ago(30), 0).reason], [true, "age"]);
    assert.deepEqual([state(ago(2), 50).due, state(ago(2), 50).reason], [true, "changes"]);
    assert.equal(state(ago(2), 49).due, false);
    assert.deepEqual([state(null, 49).due, state(null, 50).due, state(null, 50).reason], [false, true, "never"]);
    assert.equal(state(ago(29), 49).days, 29);
    assert.equal(state(new Date(NOW + 5 * DAY).toISOString(), 0).days, 0, "a date in the future never counts as old");
    assert.equal(state("not a date", 3).days, null);
});

test("the reminder can be switched off: it is never due then", () => {
    const off = reminderState({ lastExportedAt: ago(90), changes: 500, now: NOW, enabled: false });
    assert.deepEqual([off.due, off.reason], [false, null]);
    assert.equal(reminderState({ lastExportedAt: ago(90), changes: 500, now: NOW, enabled: true }).due, true);
});

if (!isBrowser) {
    test.skip("the status bar control and the Settings switch", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { GroupManager } = await import("../../app/managers/group-manager.js");
    const { ImportExportManager } = await import("../../app/managers/import-export-manager.js");
    const { createExportReminder } = await import("../../app/components/export-reminder.js");
    const { createDataSection } = await import("../../app/components/data-section.js");
    const { openSettingsDialog } = await import("../../app/components/settings-dialog.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const manager = new ImportExportManager(storage, { events });
        const todos = new TodoManager(storage, settings, { events });
        const host = document.createElement("span");
        document.body.append(host);
        let clock = Date.now();
        const exports = [];
        const exportFlow = { run: async () => { exports.push(1); await manager.exportBackup({ download() {} }); } };
        const reminder = createExportReminder({ host, manager, settings, events, exportFlow, now: () => clock, every: 3600000, timers: { setInterval: () => 0, clearInterval() {} } });
        const button = () => host.querySelector("button");
        return { events, storage, settings, manager, todos, host, reminder, button, exports, groups: new GroupManager(storage, { events }), resetClock: () => { clock = Date.now(); }, advance: (days) => { clock += days * DAY; reminder.render(); }, cleanup: () => { reminder.destroy(); host.remove(); } };
    }

    test("AC-68: the status bar shows 'Not exported yet', then the date of the export", async () => {
        const m = await mount();
        try {
            assert.equal(m.button().textContent, "Not exported yet");
            assert.equal(m.button().dataset.state, "ok");
            await m.manager.exportBackup({ download() {} });
            await sleep(30);
            m.reminder.render();
            assert.ok(m.button().textContent.startsWith("Last export: "), m.button().textContent);
            assert.equal(m.button().dataset.state, "ok");
            assert.equal(m.button().title, "Click to export a backup now.");
        } finally { m.cleanup(); }
    });

    test("AC-68: after 50 changes the date warns (words and marker, not only color); a click exports and clears the warning", async () => {
        const m = await mount();
        try {
            await m.manager.exportBackup({ download() {} });
            for (let i = 0; i < 49; i++) await m.todos.create({ title: `Item ${i}` });
            assert.equal(m.button().dataset.state, "ok", "49 changes: not yet");
            await m.todos.create({ title: "The 50th" });
            assert.equal(m.button().dataset.state, "due");
            assert.ok(m.button().textContent.startsWith("⚠ Backup due · Last export: "), m.button().textContent);
            assert.equal(m.button().title, "50 changes since your last backup. Click to export a backup now.");
            assert.ok(m.button().getAttribute("aria-label").includes("50 changes since your last backup"));

            m.button().click();
            await sleep(60);
            assert.equal(m.exports.length, 1, "the click started the export");
            assert.equal(m.button().dataset.state, "ok", "exported: the warning is gone");
        } finally { m.cleanup(); }
    });

    test("AC-68: after 30 days the date warns even without changes; never exported warns after 50 changes", async () => {
        const m = await mount();
        try {
            await m.manager.exportBackup({ download() {} });
            m.resetClock();
            m.advance(29);
            assert.equal(m.button().dataset.state, "ok");
            m.advance(1);
            assert.equal(m.button().dataset.state, "due");
            assert.ok(m.button().title.startsWith("Your last backup is 30 days old"), m.button().title);
        } finally { m.cleanup(); }
        const fresh = await mount();
        try {
            for (let i = 0; i < 50; i++) await fresh.todos.create({ title: `Item ${i}` });
            assert.equal(fresh.button().dataset.state, "due");
            assert.ok(fresh.button().title.startsWith("You have not exported a backup yet and have made"), fresh.button().title);
            assert.ok(fresh.button().textContent.startsWith("⚠ Backup due · Not exported yet"));
        } finally { fresh.cleanup(); }
    });

    test("AC-68: the reminder can be switched off in Settings -> Data; the date stays and the click still exports", async () => {
        const m = await mount();
        const opener = document.createElement("button");
        document.body.append(opener);
        const section = createDataSection({ flows: { exportFlow: { run: async () => {} } }, manager: m.manager, events: m.events });
        const dialog = openSettingsDialog({ settings: m.settings, groups: m.groups, events: m.events, opener, extraSections: [section] });
        try {
            await m.manager.exportBackup({ download() {} });
            m.resetClock();
            m.advance(40);
            assert.equal(m.button().dataset.state, "due");
            const box = dialog.element.querySelector(".settings-export-reminder");
            assert.equal(box.checked, true, "on by default");
            box.click();
            await sleep(60);
            assert.equal(m.settings.get("exportReminder"), false);
            assert.equal(m.button().dataset.state, "ok", "switched off: no warning");
            assert.ok(m.button().textContent.startsWith("Last export: "), "the date is still shown");
            m.button().click();
            await sleep(40);
            assert.equal(m.exports.length, 1, "and the click still exports");
            dialog.element.querySelector(".settings-data-reminder .settings-reset").click();
            await sleep(60);
            assert.equal(m.settings.get("exportReminder"), true, "reset to default switches it on again");
            assert.equal(box.checked, true);
        } finally { dialog.close(); opener.remove(); m.cleanup(); document.querySelectorAll("dialog").forEach((d) => d.remove()); }
    });
}
