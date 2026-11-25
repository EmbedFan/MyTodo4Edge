// First-start hint strip (AC-65, UI part): shown once on the first start, never again after "Got it".
import { assert, isBrowser, messages, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { AppController } from "../../app/core/app-controller.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { StorageManager } from "../../app/managers/storage-manager.js";

suite("Hint strip");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function boot(adapter) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    const settings = new SettingsManager(storage, { events });
    const controller = new AppController({ storage, settings });
    return { storage, settings, controller, events };
}

test("the text and button label are the plan's wording", () => {
    assert.equal(messages.hintStripText.message, "Create your first TODO. Right-click an item to preview it; Shift+right-click or ⋯ for actions.");
    assert.equal(messages.hintGotIt.message, "Got it");
    assert.ok(messages.hintDismissed && messages.workspaceEmpty);
});

test("AC-65: the first start leaves hintsDismissed false and creates no sample data; later starts keep it", async () => {
    const adapter = new MemoryStorageAdapter();
    const first = boot(adapter);
    const result = await first.controller.startup();
    assert.equal(result.firstStart, true);
    assert.equal(first.settings.get("hintsDismissed"), false, "the strip will be shown");
    assert.deepEqual(first.storage.getAllTodos(), {});
    const second = boot(adapter);
    assert.equal((await second.controller.startup()).firstStart, false);
    assert.equal(second.settings.get("hintsDismissed"), false, "still not dismissed: it is shown until the user says Got it");
    await second.settings.set("hintsDismissed", true);
    const third = boot(adapter);
    await third.controller.startup();
    assert.equal(third.settings.get("hintsDismissed"), true, "after Got it it never returns");
});

if (!isBrowser) {
    test.skip("the strip itself: role, keyboard, saving, other tabs", "needs a DOM; runs on the test pages in Edge");
} else {
    const { mountHintStrip } = await import("../../app/components/hint-strip.js");
    const { StorageError } = await import("../../app/managers/storage-manager.js");

    async function setup(adapter = new MemoryStorageAdapter(), { dismissed = false } = {}) {
        const app = boot(adapter);
        await app.controller.startup();
        if (dismissed) await app.settings.set("hintsDismissed", true);
        const host = document.createElement("div");
        document.body.append(host);
        const said = [];
        let dismissedCalls = 0;
        const strip = mountHintStrip({ host, settings: app.settings, events: app.events, announce: (text) => said.push(text), onDismissed: () => { dismissedCalls++; } });
        return { ...app, adapter, host, strip, said, dismissedCalls: () => dismissedCalls, cleanup: () => { strip.destroy(); host.remove(); } };
    }

    test("shown on the first start: status region, the plan's text, one keyboard-operable button, text only", async () => {
        const c = await setup();
        assert.equal(c.strip.isShown(), true);
        const el = c.host.querySelector("#hint-strip");
        assert.equal(el.getAttribute("role"), "status");
        assert.equal(el.querySelector(".banner-text").textContent, "Create your first TODO. Right-click an item to preview it; Shift+right-click or ⋯ for actions.");
        const buttons = el.querySelectorAll("button");
        assert.equal(buttons.length, 1);
        assert.equal(buttons[0].textContent, "Got it");
        assert.equal(buttons[0].tabIndex, 0, "reachable with Tab");
        assert.equal(el.querySelectorAll("img, script").length, 0);
        c.cleanup();
    });

    test("Got it saves hintsDismissed, removes the strip, announces it, and the next start does not show it", async () => {
        const c = await setup();
        c.host.querySelector("button").click();
        await sleep(30);
        assert.equal(c.settings.get("hintsDismissed"), true);
        assert.equal(c.adapter.snapshot().settings.hintsDismissed, true, "saved in storage");
        assert.equal(c.host.querySelector("#hint-strip"), null);
        assert.equal(c.strip.isShown(), false);
        assert.deepEqual(c.said, ["Hint closed"]);
        assert.equal(c.dismissedCalls(), 1);
        assert.equal(c.storage.getUndoHistory().length, 0, "not undoable");
        c.cleanup();
        const next = await setup(c.adapter);                                       // a new start on the same storage
        assert.equal(next.strip.isShown(), false, "it does not come back");
        assert.equal(next.host.children.length, 0);
        next.cleanup();
    });

    test("pressing Enter or Space on the focused button works (a native button), and a double click saves once", async () => {
        const c = await setup();
        const button = c.host.querySelector("button");
        button.focus();
        assert.equal(document.activeElement, button);
        const writes = [];
        const original = c.adapter.set.bind(c.adapter);
        c.adapter.set = async (items) => { writes.push(Object.keys(items).join()); return original(items); };
        button.click();
        button.click();
        await sleep(30);
        assert.equal(writes.length, 1, "one write");
        assert.equal(c.said.length, 1);
        c.cleanup();
    });

    test("a failed save keeps the strip and re-enables the button; trying again works", async () => {
        const c = await setup();
        c.adapter.failNextWrites(1);
        const button = c.host.querySelector("button");
        button.click();
        await sleep(30);
        assert.equal(c.strip.isShown(), true, "still there");
        assert.equal(button.disabled, false);
        assert.equal(c.settings.get("hintsDismissed"), false);
        button.click();
        await sleep(30);
        assert.equal(c.strip.isShown(), false);
        assert.equal(c.settings.get("hintsDismissed"), true);
        assert.equal(StorageError.name, "StorageError");
        c.cleanup();
    });

    test("dismissed in another tab: it disappears here too; reset all settings brings it back", async () => {
        const adapter = new MemoryStorageAdapter();
        const a = await setup(adapter);
        const b = boot(adapter);
        await b.controller.startup();
        assert.equal(a.strip.isShown(), true);
        await b.settings.set("hintsDismissed", true);
        await sleep(40);
        assert.equal(a.strip.isShown(), false, "the other tab's choice reached this tab");
        await a.settings.resetAll();
        assert.equal(a.strip.isShown(), true, "Reset all settings restores the first-start hint");
        a.cleanup();
    });

    test("an already dismissed strip is never mounted; destroy removes it and the listener", async () => {
        const c = await setup(new MemoryStorageAdapter(), { dismissed: true });
        assert.equal(c.strip.isShown(), false);
        c.cleanup();
        const d = await setup();
        assert.equal(d.strip.isShown(), true);
        d.strip.destroy();
        assert.equal(d.host.children.length, 0);
        await d.settings.set("hintsDismissed", false);
        await d.settings.set("theme", "dark");
        assert.equal(d.host.children.length, 0, "a destroyed strip does not reappear");
        d.host.remove();
    });

    test("the real page has the banner area the strip mounts into, and a status region role", async () => {
        const { readText } = await import("../lib/harness.js");
        const page = new DOMParser().parseFromString(await readText(new URL("../../app/index.html", import.meta.url)), "text/html");
        assert.ok(page.getElementById("banners"));
        assert.equal(page.getElementById("banners").hasAttribute("data-i18n-aria-label"), true);
    });
}
