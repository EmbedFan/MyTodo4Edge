// Theme override (feature 3.6): AC-53. The setting is applied as data-theme (Node and Edge); the real tokens are checked in Edge.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { applyTheme, bindTheme } from "../../app/core/theme-apply.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";

suite("Theme override");

test("applyTheme: light and dark force a theme, system (and anything else) removes the override", () => {
    const root = { dataset: {} };
    assert.equal(applyTheme(root, "dark"), "dark");
    assert.equal(root.dataset.theme, "dark");
    assert.equal(applyTheme(root, "light"), "light");
    assert.equal(applyTheme(root, "system"), "system");
    assert.equal("theme" in root.dataset, false);
    applyTheme(root, "dark");
    assert.equal(applyTheme(root, "purple"), "system");
    assert.equal("theme" in root.dataset, false);
});

test("bindTheme applies the stored theme at once and follows changes here and from another tab", async () => {
    const adapter = new MemoryStorageAdapter();
    const make = async () => {
        const events = createEventBus();
        const storage = new StorageManager(adapter, { events });
        await storage.load();
        return { events, storage, settings: new SettingsManager(storage, { events }) };
    };
    const a = await make();
    await a.settings.set("theme", "dark");
    const b = await make();
    const root = { dataset: {} };
    bindTheme({ settings: b.settings, events: b.events, root });
    assert.equal(root.dataset.theme, "dark", "the stored theme is applied at start");
    await b.settings.set("theme", "light");
    assert.equal(root.dataset.theme, "light", "a change in this tab");
    await b.settings.set("defaultPriority", 2);
    assert.equal(root.dataset.theme, "light", "other settings do not matter");
    await a.settings.set("theme", "system");
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal("theme" in root.dataset, false, "a change in another tab (live sync)");
});

if (!isBrowser) {
    test.skip("the real tokens of the forced themes", "needs a DOM and the stylesheet; runs on the test pages in Edge");
} else {
    test("AC-53: data-theme overrides the system: light and dark tokens are exactly those of theme.css, whatever the system says", async () => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("../../app/styles/theme.css", import.meta.url).href;
        document.head.append(link);
        await new Promise((resolve, reject) => { link.onload = resolve; link.onerror = reject; });
        const root = document.documentElement;
        const original = root.dataset.theme;
        const token = (name) => getComputedStyle(root).getPropertyValue(name).trim();
        try {
            applyTheme(root, "light");
            const light = { page: token("--bg-page"), text: token("--text"), p4: token("--priority-4-bg"), scheme: getComputedStyle(root).colorScheme };
            applyTheme(root, "dark");
            const dark = { page: token("--bg-page"), text: token("--text"), p4: token("--priority-4-bg"), scheme: getComputedStyle(root).colorScheme };
            assert.deepEqual([light.page, light.text, light.p4], ["#ffffff", "#1b1b1b", "#b3261e"], "forced light");
            assert.deepEqual([dark.page, dark.text, dark.p4], ["#1c1c1c", "#f2f2f2", "#e5534b"], "forced dark");
            assert.equal(light.scheme, "light");
            assert.equal(dark.scheme, "dark");
            applyTheme(root, "system");
            const system = token("--bg-page");
            assert.ok(system === "#ffffff" || system === "#1c1c1c", "system: one of the two, as the browser says");
            assert.equal(system === "#1c1c1c", matchMedia("(prefers-color-scheme: dark)").matches, "system follows prefers-color-scheme");
        } finally {
            if (original) root.dataset.theme = original; else delete root.dataset.theme;
            link.remove();
        }
    });
}
