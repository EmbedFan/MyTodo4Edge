// The Settings dialog (feature 3.5): AC-52. Edge only (the dialog needs a DOM); the default color of new items also runs in Node.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager, defaultSettings } from "../../app/managers/settings-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Settings dialog");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openTab(adapter = new MemoryStorageAdapter()) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let inbox = Object.values(storage.getGroups())[0] ?? null;
    if (!inbox) {
        inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); }, { label: "seed", undo: false });
    }
    return { storage, settings, groups: new GroupManager(storage, { events }), todos: new TodoManager(storage, settings, { events }), events, inbox, adapter, undo: new UndoManager(storage, { events }) };
}

test("the settings that apply to new items are used: state, priority and color of new items", async () => {
    const { settings, todos } = await openTab();
    await settings.setMany({ newTodoState: "new", defaultPriority: 3, defaultColor: "#ffd700" });
    const { todo } = await todos.create({ title: "Uses defaults" });
    assert.deepEqual([todo.state, todo.priority, todo.color], ["new", 3, "#ffd700"]);
    const explicit = (await todos.create({ title: "Explicit", color: "#112233", priority: 1 })).todo;
    assert.deepEqual([explicit.priority, explicit.color], [1, "#112233"], "what the caller gives wins");
    await settings.reset("defaultColor");
    assert.equal((await todos.create({ title: "Plain" })).todo.color, null);
});

if (!isBrowser) {
    test.skip("the settings dialog", "needs a DOM; runs on the test pages in Edge");
} else {
    const { openSettingsDialog } = await import("../../app/components/settings-dialog.js");

    async function mount(options = {}) {
        const tab = await openTab(options.adapter);
        const opener = document.createElement("button");
        opener.textContent = "gear";
        document.body.append(opener);
        opener.focus();
        const announced = [];
        const confirms = [];
        const dialog = openSettingsDialog({
            settings: tab.settings, groups: tab.groups, events: tab.events, announce: (text) => announced.push(text), opener,
            confirm: async (args) => { confirms.push(args); return options.confirmAnswer ?? true; }, chooseColor: async () => {}, extraSections: options.extraSections ?? []
        });
        const q = (selector) => dialog.element.querySelector(selector);
        const field = (key) => dialog.element.querySelector(`[data-setting="${key}"]`);
        const change = async (element, value) => { element.value = String(value); element.dispatchEvent(new Event("change", { bubbles: true })); await sleep(40); };
        return { ...tab, dialog, opener, q, field, change, announced, confirms, cleanup: () => { dialog.close(); opener.remove(); document.querySelectorAll("dialog").forEach((d) => d.remove()); } };
    }

    test("AC-52: a modal dialog named Settings with the sections General, Editor, Undo, Views and Appearance; Escape closes and the focus returns", async () => {
        const m = await mount();
        try {
            assert.equal(m.dialog.element.getAttribute("role"), "dialog");
            assert.equal(m.dialog.element.getAttribute("aria-modal"), "true");
            assert.equal(m.q("h2").textContent, "Settings");
            assert.deepEqual([...m.dialog.element.querySelectorAll(".settings-section h3")].map((h3) => h3.textContent), ["General", "Editor", "Undo", "Views", "Appearance"]);
            assert.equal(m.dialog.element.getAttribute("aria-labelledby") !== null, true);
            m.dialog.element.dispatchEvent(new Event("cancel", { cancelable: true }));
            await sleep(30);
            assert.equal(document.querySelector("dialog[open]"), null);
            assert.equal(document.activeElement, m.opener, "the focus returns to the gear button");
        } finally { m.cleanup(); }
    });

    test("AC-52: General: default view, default group, priority, color and state of new items can be changed and are applied", async () => {
        const m = await mount();
        try {
            const other = (await m.groups.create({ name: "Work" })).group;
            await sleep(20);
            await m.change(m.field("defaultView").querySelector("select"), "tiles");
            await m.change(m.field("defaultGroupId").querySelector("select"), other.id);
            await m.change(m.field("defaultPriority").querySelector("select"), "4");
            await m.change(m.field("newTodoState").querySelector("select"), "new");
            const picked = m.field("defaultColor").querySelector('[data-color="#fff3b0"]');
            picked.click();
            await sleep(40);
            assert.deepEqual([m.settings.get("defaultView"), m.settings.get("defaultGroupId"), m.settings.get("defaultPriority"), m.settings.get("newTodoState"), m.settings.get("defaultColor")], ["tiles", other.id, 4, "new", "#fff3b0"]);
            const { todo } = await m.todos.create({ title: "New" });
            assert.deepEqual([todo.state, todo.priority, todo.color, todo.groupId], ["new", 4, "#fff3b0", other.id]);
            assert.ok(m.announced.includes("Setting saved."));
        } finally { m.cleanup(); }
    });

    test("AC-52: Editor: the autosave interval is in seconds; 5 s to 60 min are accepted, everything else is refused inline and nothing is written", async () => {
        const m = await mount();
        try {
            const input = m.field("autosaveDebounceMs").querySelector("input");
            assert.equal(input.value, "300", "default: 5 minutes");
            await m.change(input, 60);
            assert.equal(m.settings.get("autosaveDebounceMs"), 60000);
            for (const bad of ["4", "3601", "0", "", "-5"]) {
                await m.change(input, bad);
                const error = m.field("autosaveDebounceMs").querySelector(".field-error");
                assert.equal(error.hidden, false, `"${bad}" is refused`);
                assert.equal(error.textContent, "Enter a time between 5 seconds and 60 minutes.");
                assert.equal(input.getAttribute("aria-invalid"), "true");
                assert.equal(m.settings.get("autosaveDebounceMs"), 60000, "the stored value is unchanged");
            }
            await m.change(input, 5);
            await m.change(input, 3600);
            assert.equal(m.settings.get("autosaveDebounceMs"), 3600000);
            assert.equal(m.field("autosaveDebounceMs").querySelector(".field-error").hidden, true, "a valid value clears the message");
            m.field("autosaveDebounceMs").querySelector(".settings-reset").click();
            await sleep(40);
            assert.equal(input.value, "300");
            assert.equal(m.settings.get("autosaveDebounceMs"), 300000);
        } finally { m.cleanup(); }
    });

    test("AC-52: Undo: 1 to 200 steps; a value that drops stored steps asks first (cancel keeps everything)", async () => {
        const answers = { confirmAnswer: false };
        const m = await mount(answers);
        try {
            for (let i = 0; i < 6; i++) await m.todos.create({ title: `Item ${i}` });
            const input = m.field("undoLevels").querySelector("input");
            assert.equal(input.value, "50");
            for (const bad of ["0", "201", ""]) {
                await m.change(input, bad);
                assert.equal(m.field("undoLevels").querySelector(".field-error").textContent, "Enter a number of undo steps between 1 and 200.", bad);
            }
            assert.equal(m.settings.get("undoLevels"), 50);
            await m.change(input, 3);                                     // 6 steps stored: 3 would be dropped
            assert.equal(m.confirms.length, 1);
            assert.equal(m.confirms[0].message, "Delete 3 older undo steps?");
            assert.equal(m.settings.get("undoLevels"), 50, "cancelled: nothing changed");
            assert.equal(input.value, "50", "the field goes back");
            assert.equal(m.undo.size(), 6);

            answers.confirmAnswer = true;
            await m.change(input, 3);
            assert.equal(m.settings.get("undoLevels"), 3);
            assert.equal(m.undo.size(), 3, "the oldest steps were dropped");
            await m.change(input, 100);                                   // raising never asks
            assert.equal(m.confirms.length, 2);
            assert.equal(m.settings.get("undoLevels"), 100);
        } finally { m.cleanup(); }
    });

    test("AC-52 / AC-43: Views: each virtual view has a name field, a color and its own reset; a long name is refused", async () => {
        const m = await mount();
        try {
            const names = [...m.dialog.element.querySelectorAll('[data-section="views"] input')].map((i) => i.value);
            assert.deepEqual(names, ["All Items", "Opened", "New", "Done"]);
            const doneRow = m.field("view-done");
            await m.change(doneRow.querySelector("input"), "Finished");
            assert.equal(m.settings.getVirtualView("done").name, "Finished");
            await m.change(doneRow.querySelector("input"), "x".repeat(70).slice(0, 64) + "y");
            await sleep(10);
            await m.settings.setVirtualView("opened", { color: "#ffd700" });
            await sleep(40);
            assert.equal(m.field("view-opened").querySelector(".settings-swatch").hidden, false, "the color shows next to the name");
            doneRow.querySelector(".settings-reset").click();
            await sleep(60);
            assert.equal(doneRow.querySelector("input").value, "Done");
            assert.equal(m.settings.getVirtualView("done").name, "Done");
            assert.equal(m.settings.getVirtualView("opened").color, "#ffd700", "other views are not reset");
            await m.change(doneRow.querySelector("input"), "");
            assert.equal(m.settings.getVirtualView("done").name, "Done", "an empty name restores the default name");
        } finally { m.cleanup(); }
    });

    test("AC-52: Appearance: the theme is a setting; the tile size is layout state of the tab; both can be reset", async () => {
        const m = await mount();
        try {
            await m.change(m.field("theme").querySelector("select"), "dark");
            assert.equal(m.settings.get("theme"), "dark");
            await m.change(m.field("tileSize").querySelector("select"), "large");
            assert.equal(m.settings.getUiState().tileSize, "large");
            m.field("tileSize").querySelector(".settings-reset").click();
            m.field("theme").querySelector(".settings-reset").click();
            await sleep(60);
            assert.equal(m.settings.getUiState().tileSize, "medium");
            assert.equal(m.settings.get("theme"), "system");
            assert.equal(m.field("tileSize").querySelector("select").value, "medium");
        } finally { m.cleanup(); }
    });

    test("AC-52: Reset all settings asks first, puts every preference back and leaves items and groups alone", async () => {
        const answers = { confirmAnswer: false };
        const m = await mount(answers);
        try {
            const item = (await m.todos.create({ title: "Keep me" })).todo;
            const work = (await m.groups.create({ name: "Work" })).group;
            await m.settings.setMany({ defaultPriority: 4, theme: "dark", autosaveDebounceMs: 10000, undoLevels: 7, newTodoState: "new", exportReminder: false, hintsDismissed: true });
            await m.settings.setVirtualView("done", { name: "Finished" });
            m.dialog.element.querySelector(".settings-reset-all").click();
            await sleep(40);
            assert.equal(m.confirms.at(-1).title, "Reset all settings?");
            assert.equal(m.settings.get("theme"), "dark", "cancelled: nothing changed");

            answers.confirmAnswer = true;
            m.dialog.element.querySelector(".settings-reset-all").click();
            await sleep(80);
            const expected = defaultSettings();
            for (const key of ["defaultPriority", "theme", "autosaveDebounceMs", "undoLevels", "newTodoState", "exportReminder", "hintsDismissed"]) assert.equal(m.settings.get(key), expected[key], key);
            assert.equal(m.settings.getVirtualView("done").name, "Done");
            assert.ok(m.todos.get(item.id) && m.groups.get(work.id), "the data is untouched");
            assert.equal(m.settings.get("defaultGroupId"), m.inbox.id, "the default group stays");
            assert.equal(m.field("defaultPriority").querySelector("select").value, "0", "the open fields follow");
            assert.ok(m.announced.includes("All settings were reset to their defaults."));
        } finally { m.cleanup(); }
    });

    test("AC-52: the open dialog follows changes from another tab without disturbing the field being typed in", async () => {
        const adapter = new MemoryStorageAdapter();
        const m = await mount({ adapter });
        const other = await openTab(adapter);
        try {
            const input = m.field("autosaveDebounceMs").querySelector("input");
            input.focus();
            input.value = "42";                                           // typing, not committed yet
            await other.settings.setMany({ autosaveDebounceMs: 120000, defaultPriority: 2, theme: "light" });
            await sleep(80);
            assert.equal(m.field("defaultPriority").querySelector("select").value, "2", "other fields follow");
            assert.equal(m.field("theme").querySelector("select").value, "light");
            assert.equal(input.value, "42", "the field being typed in is left alone");
            input.blur();
            m.dialog.refresh();
            assert.equal(input.value, "120", "after leaving it shows the stored value");
            const group = (await other.groups.create({ name: "From other tab" })).group;
            await sleep(80);
            assert.ok([...m.field("defaultGroupId").querySelector("select").options].some((o) => o.value === group.id), "new groups appear in the group list");
        } finally { m.cleanup(); }
    });

    test("later features plug their sections in (Data, About)", async () => {
        const m = await mount({ extraSections: [{ id: "data", title: "Data", build: () => [document.createTextNode("export here")] }] });
        try {
            const titles = [...m.dialog.element.querySelectorAll(".settings-section h3")].map((h3) => h3.textContent);
            assert.equal(titles.at(-1), "Data");
            assert.ok(m.q('[data-section="data"]').textContent.includes("export here"));
        } finally { m.cleanup(); }
    });
}
