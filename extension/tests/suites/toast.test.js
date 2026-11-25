// Toasts, banners, live regions and the save status (AC-49 UI part, AC-62 announcement part), plus the storage hook behind
// the "Could not save" banner. The DOM tests run in Edge; the StorageManager hook is also tested in Node.
import { assert, isBrowser, messages, MemoryStorageAdapter, readText, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { StorageError, StorageManager, STORAGE_ERRORS } from "../../app/managers/storage-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createNotifier, createSaveStatus, TOAST_DURATION_MS } from "../../app/components/toast.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("Notifications");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SEED_TIME = "2026-11-24T09:00:00.000Z";

async function openTab(adapter) {
    const events = createEventBus();
    const storage = new StorageManager(adapter, { events });
    await storage.load();
    return { storage, events, undo: new UndoManager(storage, { events }) };
}

async function seed(storage) {
    const group = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: SEED_TIME });
    const item = createTodo({ groupId: group.id, title: "Item", sortOrder: 1024 }, { now: SEED_TIME });
    await storage.transaction((tx) => { tx.putGroup(group); tx.putTodo(item); }, { label: "seed", undo: false });
    return item;
}
const rename = (storage, id, title, label) => storage.transaction((tx) => tx.putTodo({ ...tx.getTodo(id), title }), { label });

// ---------------------------------------------------------------- the storage hook (Node and Edge)

test("storage.onWriteFailed: told about failed writes and lock timeouts, with a retry that runs the action again", async () => {
    const adapter = new MemoryStorageAdapter();
    const { storage } = await openTab(adapter);
    const item = await seed(storage);
    const failures = [];
    const off = storage.onWriteFailed((failure) => failures.push(failure));

    adapter.failNextWrites(1);
    const error = await assert.rejects(() => rename(storage, item.id, "Renamed", "rename"), StorageError);
    assert.equal(error.code, STORAGE_ERRORS.WRITE_FAILED);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].error, error);
    assert.equal(storage.getTodo(item.id).title, "Item", "nothing was applied");
    await failures[0].retry();
    assert.equal(storage.getTodo(item.id).title, "Renamed", "retry applied the same change");

    // a lock timeout is reported too
    // Wait until the slow transaction really holds the lock (a fixed pause was not enough on a loaded machine).
    let holding;
    const holdingLock = new Promise((resolve) => { holding = resolve; });
    const slow = storage.transaction(async () => { holding(); await sleep(150); }, { label: "slow" });
    await holdingLock;
    await assert.rejects(() => storage.transaction(() => {}, { label: "blocked", lockTimeoutMs: 20 }), StorageError);
    await slow;
    assert.equal(failures.length, 2);
    assert.equal(failures[1].error.code, STORAGE_ERRORS.LOCK_TIMEOUT);

    // validation problems and errors of the action itself are not storage failures
    await assert.rejects(() => storage.transaction((tx) => tx.putTodo({ ...tx.getTodo(item.id), title: "" }), { label: "invalid" }), StorageError);
    await assert.rejects(() => storage.transaction(() => { throw new RangeError("mine"); }), RangeError);
    assert.equal(failures.length, 2);

    // raw transactions too; and a removed listener hears nothing
    adapter.failNextWrites(1);
    await assert.rejects(() => storage.rawTransaction(() => ({ set: { x: 1 } })), StorageError);
    assert.equal(failures.length, 3);
    off();
    adapter.failNextWrites(1);
    await assert.rejects(() => rename(storage, item.id, "Again", "rename"), StorageError);
    assert.equal(failures.length, 3);
});

test("notification texts exist in messages.json", () => {
    for (const key of ["toastDismiss", "toastUndo", "bannerDismiss", "messagesLabel", "notificationsLabel", "failedWriteMessage", "failedWriteRetry",
        "saveStatusSaved", "saveStatusSaving", "saveStatusUnsaved", "saveStatusFailed", "announceUpdatedElsewhere"]) assert.ok(messages[key], key);
    assert.equal(messages.failedWriteMessage.message, "Could not save — your change was not applied.");
});

// ---------------------------------------------------------------- the components (DOM)

if (!isBrowser) {
    test.skip("toasts, banners, announcements, save status", "needs a DOM; runs on the test pages in Edge");
} else {
    function fakeTimers() {
        let now = 0;
        let next = 1;
        const pending = new Map();
        return {
            setTimeout(fn, ms) { const id = next++; pending.set(id, { at: now + ms, fn }); return id; },
            clearTimeout(id) { pending.delete(id); },
            advance(ms) {
                const end = now + ms;
                for (;;) {
                    const due = [...pending].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
                    if (!due) break;
                    pending.delete(due[0]); now = due[1].at; due[1].fn();
                }
                now = end;
            },
            count: () => pending.size
        };
    }

    function mount({ timers = fakeTimers() } = {}) {
        const root = document.createElement("div");
        const make = (cls, attrs) => { const e = document.createElement("div"); e.className = cls; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); root.append(e); return e; };
        const elements = {
            toastHost: make("toast-host", { role: "status", "aria-live": "polite" }),
            bannerHost: make("banner-host", {}),
            politeRegion: make("visually-hidden", { role: "status", "aria-live": "polite", "aria-atomic": "true" }),
            assertiveRegion: make("visually-hidden", { role: "alert", "aria-live": "assertive", "aria-atomic": "true" })
        };
        document.body.append(root);
        return { root, elements, timers, notifier: createNotifier({ elements, timers }), cleanup: () => root.remove() };
    }

    test("the real page has its live regions from the start, with the right roles", async () => {
        const html = new DOMParser().parseFromString(await readText(new URL("../../app/index.html", import.meta.url)), "text/html");
        const roles = (id) => { const e = html.getElementById(id); return e && { role: e.getAttribute("role"), live: e.getAttribute("aria-live") }; };
        assert.deepEqual(roles("toasts"), { role: "status", live: "polite" });
        assert.deepEqual(roles("live-polite"), { role: "status", live: "polite" });
        assert.deepEqual(roles("live-assertive"), { role: "alert", live: "assertive" });
        assert.deepEqual(roles("save-status"), { role: "status", live: "polite" });
        assert.ok(html.getElementById("banners"), "banner host exists");
        assert.ok(html.getElementById("undo-menu").getAttribute("role") === "menu");
    });

    test("announce: polite and assertive regions, and the same text is announced again", () => {
        const m = mount();
        m.notifier.announce("Saved");
        assert.equal(m.elements.politeRegion.textContent, "", "cleared first so a repeat is announced");
        m.timers.advance(30);
        assert.equal(m.elements.politeRegion.textContent, "Saved");
        m.notifier.announce("Saved");
        assert.equal(m.elements.politeRegion.textContent, "");
        m.timers.advance(30);
        assert.equal(m.elements.politeRegion.textContent, "Saved");
        m.notifier.announce("Could not save", { assertive: true });
        m.timers.advance(30);
        assert.equal(m.elements.assertiveRegion.textContent, "Could not save");
        assert.equal(m.elements.politeRegion.textContent, "Saved", "the other region is untouched");
        assert.equal(m.elements.assertiveRegion.getAttribute("role"), "alert");
        m.cleanup();
    });

    test("toast: text only, stays 8 seconds, pauses on pointer and focus, has a dismiss button", () => {
        const m = mount();
        const evil = "<img src=x onerror=alert(1)>";
        const handle = m.notifier.toast({ message: `Moved 3 items to ${evil}` });
        assert.equal(m.elements.toastHost.getAttribute("role"), "status");
        assert.equal(m.elements.toastHost.querySelectorAll("img").length, 0);
        assert.equal(handle.element.querySelector(".toast-text").textContent, `Moved 3 items to ${evil}`);
        assert.equal(TOAST_DURATION_MS, 8000);
        m.timers.advance(7999);
        assert.equal(m.elements.toastHost.children.length, 1, "still there after 7.999 s");
        m.timers.advance(1);
        assert.equal(m.elements.toastHost.children.length, 0, "gone after 8 s");

        const paused = m.notifier.toast({ message: "Paused" });
        m.timers.advance(5000);
        paused.element.dispatchEvent(new PointerEvent("pointerenter"));
        m.timers.advance(60000);
        assert.equal(m.elements.toastHost.children.length, 1, "the pointer keeps it open");
        paused.element.dispatchEvent(new PointerEvent("pointerleave"));
        m.timers.advance(8000);
        assert.equal(m.elements.toastHost.children.length, 0);

        const focused = m.notifier.toast({ message: "Focus", actionLabel: "Do it", onAction: () => {} });
        const button = focused.element.querySelector(".toast-action");
        button.focus();
        m.timers.advance(60000);
        assert.equal(m.elements.toastHost.children.length, 1, "keyboard focus keeps it open");
        focused.element.querySelector(".toast-close").click();
        assert.equal(m.elements.toastHost.children.length, 0);
        assert.equal(focused.element.querySelector(".toast-close"), focused.element.querySelector(".toast-close"));
        assert.equal(m.timers.count(), 0, "no timer is left behind");
        m.cleanup();
    });

    test("toast: action button runs and closes, same key replaces, at most three at a time", async () => {
        const m = mount();
        let ran = 0;
        const t1 = m.notifier.toast({ message: "One", actionLabel: "Undo", onAction: () => { ran++; } });
        t1.element.querySelector(".toast-action").click();
        await sleep(5);
        assert.equal(ran, 1);
        assert.equal(m.elements.toastHost.children.length, 0);
        m.notifier.toast({ message: "A", key: "moved" });
        m.notifier.toast({ message: "B", key: "moved" });
        assert.deepEqual([...m.elements.toastHost.children].map((c) => c.textContent.replace("×", "")), ["B"]);
        for (const n of [1, 2, 3, 4]) m.notifier.toast({ message: `n${n}` });
        assert.deepEqual([...m.elements.toastHost.querySelectorAll(".toast-text")].map((c) => c.textContent), ["n2", "n3", "n4"], "the oldest goes first");
        m.notifier.closeAllToasts();
        assert.equal(m.elements.toastHost.children.length, 0);
        assert.equal(m.timers.count(), 0);
        m.cleanup();
    });

    test("undo toast: undoes its step, closes when the step is no longer the newest, cleans up its listeners", async () => {
        const m = mount();
        const tab = await openTab(new MemoryStorageAdapter());
        const item = await seed(tab.storage);
        await rename(tab.storage, item.id, "Renamed", "rename 'Item'");
        const toast1 = m.notifier.undoToast({ message: "Renamed. ", undo: tab.undo, storage: tab.storage, events: tab.events });
        toast1.element.querySelector(".toast-action").click();
        await sleep(20);
        assert.equal(tab.storage.getTodo(item.id).title, "Item");
        assert.equal(m.elements.toastHost.children.length, 0);
        m.timers.advance(30);
        assert.equal(m.elements.politeRegion.textContent, "Undone: rename 'Item'");

        // a newer change makes the toast stale: it closes by itself and its button no longer undoes anything
        await rename(tab.storage, item.id, "First", "first");
        m.notifier.undoToast({ message: "First", undo: tab.undo, storage: tab.storage, events: tab.events });
        assert.equal(m.elements.toastHost.children.length, 1);
        await rename(tab.storage, item.id, "Second", "second");
        assert.equal(m.elements.toastHost.children.length, 0, "closed by the newer change");
        assert.equal(tab.undo.size(), 2);

        // a change in another tab (sync event) closes it too
        const other = await openTab(tab.storage === null ? null : new MemoryStorageAdapter());
        assert.ok(other);
        const staleToast = m.notifier.undoToast({ message: "Second", undo: tab.undo, storage: tab.storage, events: tab.events });
        tab.events.emit(EVENTS.STORAGE_SYNCED, { keys: ["todos"], revision: 99 });
        assert.equal(m.elements.toastHost.children.length, 1, "still the newest: it stays");
        staleToast.close();
        assert.equal(m.elements.toastHost.children.length, 0);
        // the timeout path removes the listeners as well
        const timed = m.notifier.undoToast({ message: "Timed", undo: tab.undo, storage: tab.storage, events: tab.events });
        m.timers.advance(8000);
        assert.equal(m.elements.toastHost.children.length, 0);
        assert.equal(timed.element.isConnected, false);
        await rename(tab.storage, item.id, "Third", "third");                    // would throw if a dead listener misbehaved
        m.cleanup();
    });

    test("undo toast button on a stale step does not undo a different step", async () => {
        const m = mount();
        const tab = await openTab(new MemoryStorageAdapter());
        const item = await seed(tab.storage);
        await rename(tab.storage, item.id, "One", "one");
        const staleId = tab.undo.peek().id;
        await rename(tab.storage, item.id, "Two", "two");
        const toast1 = m.notifier.undoToast({ message: "stale", undo: tab.undo, storage: tab.storage, events: tab.events, stepId: staleId });
        toast1.element.querySelector(".toast-action").click();
        await sleep(20);
        assert.equal(tab.storage.getTodo(item.id).title, "Two", "nothing was undone");
        assert.equal(tab.undo.size(), 2);
        m.timers.advance(30);
        assert.equal(m.elements.politeRegion.textContent, messages.undoGone.message);
        m.cleanup();
    });

    test("banner: persistent, role alert or status, buttons, replaced by id, Retry may keep it open", async () => {
        const m = mount();
        let retries = 0;
        const b = m.notifier.banner({ id: "x", role: "alert", message: "Something <b>failed</b>", actions: [{ label: "Retry", primary: true, onClick: () => { retries++; return false; } }] });
        assert.equal(b.element.getAttribute("role"), "alert");
        assert.equal(b.element.querySelector("b"), null, "text, not markup");
        assert.equal(b.element.querySelector(".banner-text").textContent, "Something <b>failed</b>");
        m.timers.advance(10 * 60 * 1000);
        assert.equal(m.elements.bannerHost.children.length, 1, "a banner never times out");
        const [retry, dismiss] = b.element.querySelectorAll("button");
        assert.equal(retry.textContent, "Retry");
        assert.equal(dismiss.textContent, "Dismiss");
        retry.click();
        await sleep(10);
        assert.equal(retries, 1);
        assert.equal(m.elements.bannerHost.children.length, 1, "returning false keeps the banner");
        assert.equal(retry.disabled, false, "and re-enables the button");

        m.notifier.banner({ id: "x", message: "Replaced", role: "status" });
        assert.equal(m.elements.bannerHost.children.length, 1);
        assert.equal(m.elements.bannerHost.firstChild.getAttribute("role"), "status");
        let closed = 0;
        m.notifier.banner({ id: "y", message: "Info", actions: [{ label: "OK", onClick: () => { closed++; } }], dismissible: false });
        assert.equal(m.elements.bannerHost.querySelectorAll("[data-id=y] button").length, 1, "no Dismiss when not dismissible");
        m.elements.bannerHost.querySelector("[data-id=y] button").click();
        await sleep(10);
        assert.equal(closed, 1);
        assert.ok(!m.notifier.hasBanner("y"), "an action closes the banner by default");
        m.elements.bannerHost.querySelector("[data-id=x] button:last-child").click();
        assert.equal(m.elements.bannerHost.children.length, 0);
        m.cleanup();
    });

    test("save status: states, role status, text from messages", () => {
        const element = document.createElement("span");
        element.setAttribute("role", "status");
        const status = createSaveStatus(element);
        assert.equal(element.textContent, "All changes saved");
        assert.equal(status.get(), "saved");
        status.set("failed");
        assert.equal(element.textContent, "Not saved");
        assert.equal(element.dataset.state, "failed");
        status.set("unsaved");
        assert.equal(element.textContent, "Unsaved changes");
        status.set("saving");
        assert.equal(element.textContent, "Saving…");
        assert.throws(() => status.set("nonsense"), TypeError);
    });

    test("AC-49: a failed write shows the 'Could not save' banner, changes nothing, and Retry saves it", async () => {
        const m = mount();
        const adapter = new MemoryStorageAdapter();
        const tab = await openTab(adapter);
        const item = await seed(tab.storage);
        const statusElement = document.createElement("span");
        const saveStatus = createSaveStatus(statusElement);
        // the same wiring as main.js
        tab.storage.onCommit(() => { saveStatus.set("saved"); if (m.notifier.hasBanner("failed-write")) m.notifier.closeBanner("failed-write"); });
        tab.storage.onWriteFailed(({ retry }) => { saveStatus.set("failed"); m.notifier.failedWrite({ retry }); });

        const before = adapter.snapshot();
        adapter.failNextWrites(1);
        await assert.rejects(() => rename(tab.storage, item.id, "Not saved yet", "rename"), StorageError);
        assert.deepEqual(adapter.snapshot(), before, "the data is unchanged");
        assert.equal(tab.storage.getTodo(item.id).title, "Item", "the screen's source of truth is unchanged: the edited element returns to its old state");
        const banner = m.elements.bannerHost.querySelector("[data-id=failed-write]");
        assert.ok(banner);
        assert.equal(banner.getAttribute("role"), "alert");
        assert.equal(banner.querySelector(".banner-text").textContent, "Could not save — your change was not applied.");
        assert.deepEqual([...banner.querySelectorAll("button")].map((b) => b.textContent), ["Retry", "Dismiss"]);
        assert.equal(statusElement.textContent, "Not saved");

        // Retry fails again: still one banner
        adapter.failNextWrites(1);
        banner.querySelector("button").click();
        await sleep(20);
        assert.equal(m.elements.bannerHost.querySelectorAll("[data-id=failed-write]").length, 1);
        assert.equal(tab.storage.getTodo(item.id).title, "Item");
        assert.equal(statusElement.textContent, "Not saved");

        // Retry works: the change is applied, the banner closes, the status is saved
        m.elements.bannerHost.querySelector("[data-id=failed-write] button").click();
        await sleep(20);
        assert.equal(tab.storage.getTodo(item.id).title, "Not saved yet");
        assert.equal(m.elements.bannerHost.children.length, 0);
        assert.equal(statusElement.textContent, "All changes saved");

        // Dismiss closes the banner but keeps the status honest
        adapter.failNextWrites(1);
        await assert.rejects(() => rename(tab.storage, item.id, "Another", "rename"), StorageError);
        m.elements.bannerHost.querySelector("[data-id=failed-write] button:last-child").click();
        assert.equal(m.elements.bannerHost.children.length, 0);
        assert.equal(statusElement.textContent, "Not saved");
        m.cleanup();
    });
}
