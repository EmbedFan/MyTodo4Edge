// Group colors and virtual view customization (feature 3.4): AC-15 and AC-43 (the data and rule part; the UI is in the Sidebar suite).
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager, VIEW_KEYS } from "../../app/managers/settings-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { PRESET_COLORS } from "../../app/core/palette.js";
import { MIN_TEXT_CONTRAST, contrastRatio, textColorFor } from "../../app/core/theme.js";

suite("Group and view colors");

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
    return { storage, settings, groups: new GroupManager(storage, { events }), inbox, adapter, events };
}

test("AC-15: a group color persists after a reload; null follows the theme", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = await openTab(adapter);
    await a.groups.recolor(a.inbox.id, "#3b82c4");
    const b = await openTab(adapter);
    assert.equal(b.groups.get(b.inbox.id).color, "#3b82c4");
    await b.groups.recolor(b.inbox.id, null);
    const c = await openTab(adapter);
    assert.equal(c.groups.get(c.inbox.id).color, null);
});

test("AC-15: the automatic text color reaches 4.5:1 on every preset and on 2,000 random colors", () => {
    for (const preset of PRESET_COLORS) assert.ok(contrastRatio(preset.hex, textColorFor(preset.hex)) >= MIN_TEXT_CONTRAST, preset.hex);
    let seed = 12345;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 2000; i++) {
        const hex = `#${[0, 0, 0].map(() => Math.floor(next() * 256).toString(16).padStart(2, "0")).join("")}`;
        assert.ok(contrastRatio(hex, textColorFor(hex)) >= MIN_TEXT_CONTRAST, hex);
    }
});

test("AC-43: all four virtual views can be renamed and recolored, keep their filters' identity, and persist", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = await openTab(adapter);
    assert.deepEqual(VIEW_KEYS, ["all", "opened", "new", "done"]);
    for (const key of VIEW_KEYS) {
        const result = await a.settings.setVirtualView(key, { name: `Mine ${key}`, color: "#ffd700" });
        assert.equal(result.ok, true, key);
    }
    const b = await openTab(adapter);
    for (const key of VIEW_KEYS) assert.deepEqual(b.settings.getVirtualView(key), { name: `Mine ${key}`, color: "#ffd700" }, key);
});

test("AC-43: each view resets to its default name and color; an empty name restores the default name", async () => {
    const { settings } = await openTab();
    await settings.setVirtualView("opened", { name: "Doing", color: "#aabbcc" });
    await settings.setVirtualView("opened", { name: "   " });
    assert.equal(settings.getVirtualView("opened").name, "Opened", "an empty name restores the default name");
    assert.equal(settings.getVirtualView("opened").color, "#aabbcc", "the color is kept");
    await settings.setVirtualView("done", { name: "Finished", color: "#112233" });
    await settings.resetVirtualView("done");
    assert.deepEqual(settings.getVirtualView("done"), { name: "Done", color: null });
    assert.equal(settings.getVirtualView("opened").color, "#aabbcc", "other views are not reset");
    await settings.reset("virtualViews");
    assert.deepEqual(VIEW_KEYS.map((k) => settings.getVirtualView(k).color), [null, null, null, null]);
});

test("AC-43: view names follow the length rule (max 64), may equal a physical group's name, and invalid colors are refused", async () => {
    const { settings, groups } = await openTab();
    assert.equal((await settings.setVirtualView("new", { name: "x".repeat(64) })).ok, true);
    assert.deepEqual((await settings.setVirtualView("new", { name: "x".repeat(65) })).errorKey, "settingsViewNameTooLong");
    assert.equal((await settings.setVirtualView("all", { name: "Inbox" })).ok, true, "a view may be named like a group");
    assert.equal(groups.get(groups.list()[0].id).name, "Inbox");
    const before = settings.getVirtualView("done");
    assert.equal((await settings.setVirtualView("done", { color: "red" })).ok, false);
    assert.deepEqual(settings.getVirtualView("done"), before);
});

test("view customization is shared by other tabs through the live sync of settings", async () => {
    const adapter = new MemoryStorageAdapter();
    const a = await openTab(adapter);
    const b = await openTab(adapter);
    const changed = [];
    b.events.on("settings:changed", (detail) => changed.push(detail.source));
    await a.settings.setVirtualView("done", { name: "Shipped" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(b.settings.getVirtualView("done").name, "Shipped");
    assert.deepEqual(changed, ["remote"]);
});
