// Recovery entries (feature 2.11): RecoveryManager (Node and Edge), when the editor writes and removes entries (AC-90) and
// the offers at the next start (AC-58) (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { RecoveryManager, RECOVERY_LIMITS, isRecoveryEntry } from "../../app/managers/recovery-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("Recovery");

const START = Date.parse("2026-11-25T16:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// A tab; `clock` is the time the managers see (tests move it).
async function openTab(adapter, { seed = false, clock = { ms: START } } = {}) {
    const events = createEventBus();
    const now = () => new Date(clock.ms++).toISOString();
    const storage = new StorageManager(adapter, { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let group = Object.values(storage.getGroups())[0] ?? null;
    if (seed) {
        group = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    }
    const todos = new TodoManager(storage, settings, { events, now });
    const recovery = new RecoveryManager(storage, { now });
    return { storage, settings, todos, events, recovery, group, clock };
}

const entryFor = (n, fields = {}) => ({
    itemId: uuid(n), groupId: null, title: `Item ${n}`, baseModifiedAt: "2026-11-25T10:00:00.000Z", reason: "conflict",
    fields: { title: `Item ${n} edited`, comments: `text ${n}`, state: "opened", priority: 2, color: null, urls: [], ...fields }
});

test("entries are kept per item (a new one replaces the old one), read back, and removed", async () => {
    const { recovery, storage } = await openTab(new MemoryStorageAdapter(), { seed: true });
    assert.equal((await recovery.put(entryFor(1))).ok, true);
    assert.equal((await recovery.put(entryFor(2))).ok, true);
    assert.equal(recovery.count(), 2);
    await recovery.put(entryFor(1, { comments: "newer text" }));
    assert.equal(recovery.count(), 2, "one entry per item");
    assert.equal(recovery.get(uuid(1)).fields.comments, "newer text");
    assert.equal(recovery.get(uuid(3)), null);
    assert.deepEqual(recovery.list().map((e) => e.itemId), [uuid(2), uuid(1)], "oldest first");
    assert.equal(await recovery.remove(uuid(1)), true);
    assert.equal(await recovery.remove(uuid(1)), false);
    assert.equal(recovery.count(), 1);
    assert.deepEqual(storage.getUndoHistory(), [], "entries are not undoable steps");
});

test("an entry survives a reload; it touches no TODO and no group", async () => {
    const adapter = new MemoryStorageAdapter();
    const first = await openTab(adapter, { seed: true });
    const before = structuredClone({ todos: first.storage.getAllTodos(), groups: first.storage.getGroups() });
    await first.recovery.put(entryFor(1));
    const second = await openTab(adapter);
    assert.equal(second.recovery.get(uuid(1)).fields.title, "Item 1 edited");
    assert.deepEqual(structuredClone({ todos: second.storage.getAllTodos(), groups: second.storage.getGroups() }), before);
});

test("the cap: the 21st entry drops the oldest and says which one", async () => {
    const { recovery } = await openTab(new MemoryStorageAdapter(), { seed: true });
    for (let n = 1; n <= RECOVERY_LIMITS.MAX_ENTRIES; n++) assert.equal((await recovery.put(entryFor(n))).dropped, null);
    assert.equal(recovery.count(), 20);
    const outcome = await recovery.put(entryFor(21));
    assert.equal(outcome.dropped.itemId, uuid(1), "the oldest entry made room");
    assert.equal(recovery.count(), 20);
    assert.equal(recovery.get(uuid(1)), null);
    assert.ok(recovery.get(uuid(21)));
    const replaced = await recovery.put(entryFor(5, { comments: "again" }));
    assert.equal(replaced.dropped, null, "replacing an entry never drops another");
    assert.equal(recovery.count(), 20);
});

test("entries expire after 30 days (checked at startup); fresh ones stay and an unneeded check writes nothing", async () => {
    const clock = { ms: START };
    const { recovery, storage } = await openTab(new MemoryStorageAdapter(), { seed: true, clock });
    await recovery.put(entryFor(1));
    clock.ms += 20 * DAY;
    await recovery.put(entryFor(2));
    const writes = storage.stats.writes;
    assert.equal(await recovery.expire(clock.ms), 0);
    assert.equal(storage.stats.writes, writes, "nothing expired: nothing written");
    clock.ms += 15 * DAY;                                   // entry 1 is now 35 days old, entry 2 is 15 days old
    assert.equal(await recovery.expire(clock.ms), 1);
    assert.deepEqual(recovery.list().map((e) => e.itemId), [uuid(2)]);
    assert.equal(RECOVERY_LIMITS.MAX_AGE_MS, 30 * DAY);
});

test("entries that are not well formed are refused when written, ignored when read, and removed by the startup check", async () => {
    const adapter = new MemoryStorageAdapter();
    const { recovery, storage } = await openTab(adapter, { seed: true });
    for (const bad of [
        { ...entryFor(1), itemId: "nope" }, { ...entryFor(1), reason: "other" }, { ...entryFor(1), fields: { ...entryFor(1).fields, color: "red" } },
        { ...entryFor(1), fields: { ...entryFor(1).fields, urls: [{ id: uuid(9), label: "", url: "javascript:alert(1)" }] } }, { ...entryFor(1), fields: null }
    ]) assert.deepEqual(await recovery.put(bad), { ok: false });
    assert.equal(isRecoveryEntry(entryFor(1)), false, "savedAt is added by the manager");

    await recovery.put(entryFor(2));
    await storage.transaction((tx) => { tx.setMeta("recovery", [...tx.getMeta("recovery"), { junk: true }, "text", null]); }, { label: "damage", undo: false });
    assert.equal(recovery.count(), 1, "damaged entries are ignored");
    assert.equal(await recovery.expire(), 3, "and removed by the check");
    assert.equal((storage.getMeta().recovery).length, 1);
});

test("clear removes every entry; Reset all settings does not", async () => {
    const { recovery, settings } = await openTab(new MemoryStorageAdapter(), { seed: true });
    await recovery.put(entryFor(1));
    await recovery.put(entryFor(2));
    await settings.resetAll();
    assert.equal(recovery.count(), 2, "settings reset leaves recovered texts alone");
    await recovery.clear();
    assert.equal(recovery.count(), 0);
});

if (!isBrowser) {
    test.skip("the editor's recovery entries and the offers at the next start", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEditor } = await import("../../app/components/todo-editor.js");
    const { mountRecoveryOffers } = await import("../../app/components/recovery-offers.js");
    const { createNotifier, createSaveStatus } = await import("../../app/components/toast.js");

    function fakeTimers() {
        let time = 0;
        let seq = 0;
        const pending = new Map();
        return {
            setTimeout: (fn, ms) => { const id = ++seq; pending.set(id, { at: time + ms, fn }); return id; },
            clearTimeout: (id) => { pending.delete(id); },
            async advance(ms) { time += ms; for (const [id, entry] of [...pending]) if (entry.at <= time) { pending.delete(id); entry.fn(); } await sleep(30); }
        };
    }

    // Tab A has the editor (with recovery); tab B is the other tab on the same adapter.
    async function mount() {
        const adapter = new MemoryStorageAdapter();
        const a = await openTab(adapter, { seed: true });
        const b = await openTab(adapter, { clock: { ms: START + 3600000 } });
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div><span id="status"></span><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const clock = fakeTimers();
        const editor = createEditor({ host: q("#ed"), appBody: q("#app-body"), todos: a.todos, settings: a.settings, events: a.events, timers: clock, notifier, recovery: a.recovery, saveStatus: createSaveStatus(q("#status")) });
        const type = (selector, value) => { const input = q(selector); input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); };
        const open = async (id) => { a.events.emit(EVENTS.TODO_SELECTED, { id }); await sleep(20); };
        const create = async (title) => { const { todo } = await a.todos.create({ title }); await b.storage.load(); return todo; };
        const conflict = async (item) => {                      // my edit in A, a different change saved by B
            await open(item.id);
            type("#editor-title", "My title");
            await b.todos.update(item.id, { title: "Their title" });
            await sleep(60);
        };
        return { adapter, a, b, root, q, type, open, create, conflict, editor, clock, notifier, cleanup: () => { editor.destroy(); document.querySelectorAll("dialog").forEach((d) => d.remove()); root.remove(); } };
    }

    test("AC-90: a recovery entry exists while the conflict banner is shown, and follows the edits (debounced 1 s)", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.conflict(item);
            const first = m.a.recovery.get(item.id);
            assert.ok(first, "written when the banner appeared");
            assert.deepEqual([first.reason, first.fields.title, first.title, first.baseModifiedAt, first.groupId], ["conflict", "My title", "Shared", item.modifiedAt, item.groupId]);

            m.type("#editor-comments", "more words");
            await m.clock.advance(500);
            assert.equal(m.a.recovery.get(item.id).fields.comments, "", "not yet: the write is debounced");
            m.type("#editor-comments", "even more words");
            await m.clock.advance(999);
            assert.equal(m.a.recovery.get(item.id).fields.comments, "", "every edit restarts the second");
            await m.clock.advance(2);
            assert.equal(m.a.recovery.get(item.id).fields.comments, "even more words");
            assert.equal(m.a.storage.getTodo(item.id).title, "Their title", "the item itself was not written");
        } finally { m.cleanup(); }
    });

    test("AC-90: the entry is removed when the edits are saved (Keep my version or Apply) or discarded (Load their version)", async () => {
        for (const choice of ["keep", "load", "apply"]) {
            const m = await mount();
            try {
                const item = await m.create("Shared");
                await m.conflict(item);
                assert.ok(m.a.recovery.get(item.id), `${choice}: entry exists during the conflict`);
                if (choice === "keep") m.q(".conflict-keep").click();
                if (choice === "load") m.q(".conflict-load").click();
                if (choice === "apply") {
                    m.q(".conflict-compare").click();
                    await sleep(40);
                    [...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Apply").click();
                }
                await sleep(100);
                assert.equal(m.a.recovery.get(item.id), null, `${choice}: the entry is gone`);
                await m.clock.advance(5000);
                assert.equal(m.a.recovery.get(item.id), null, `${choice}: no late write brings it back`);
            } finally { m.cleanup(); }
        }
    });

    test("AC-90: a page that is hidden with edits that could not be saved leaves an entry; saving later removes it", async () => {
        const m = await mount();
        try {
            const item = await m.create("Fragile");
            await m.open(item.id);
            m.type("#editor-title", "Fragile v2");
            m.type("#editor-comments", "words I typed");
            m.a.storage.stats.writes;
            m.adapter.failNextWrites(1);
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
            try { document.dispatchEvent(new Event("visibilitychange")); await sleep(80); } finally { delete document.visibilityState; }
            const entry = m.a.recovery.get(item.id);
            assert.ok(entry, "the failed save left an entry");
            assert.deepEqual([entry.reason, entry.fields.title, entry.fields.comments], ["failed", "Fragile v2", "words I typed"]);
            assert.equal(m.a.storage.getTodo(item.id).title, "Fragile");

            m.q(".editor-save").click();
            await sleep(80);
            assert.equal(m.a.storage.getTodo(item.id).title, "Fragile v2");
            assert.equal(m.a.recovery.get(item.id), null, "saved: the entry is removed");
        } finally { m.cleanup(); }
    });

    test("AC-90: a page that is hidden and saves normally leaves no entry; closing alone is not a trigger", async () => {
        const m = await mount();
        try {
            const item = await m.create("Fine");
            await m.open(item.id);
            m.type("#editor-title", "Fine v2");
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
            try { document.dispatchEvent(new Event("visibilitychange")); await sleep(80); } finally { delete document.visibilityState; }
            assert.equal(m.a.storage.getTodo(item.id).title, "Fine v2");
            assert.equal(m.a.recovery.count(), 0);
        } finally { m.cleanup(); }
    });

    test("the cap: a recovery entry that pushes out the oldest one tells the user once", async () => {
        const m = await mount();
        try {
            for (let n = 1; n <= RECOVERY_LIMITS.MAX_ENTRIES; n++) await m.a.recovery.put(entryFor(n));
            const first = await m.create("First");
            await m.conflict(first);
            const toast = m.q('.toast[data-key="recovery-cap"]');
            assert.ok(toast, "the user is told");
            assert.equal(toast.textContent.includes("The oldest recovered text for “Item 1” was removed because at most 20 are kept."), true, toast.textContent);
            assert.equal(m.a.recovery.count(), 20);
            toast.querySelector(".toast-close").click();
            m.type("#editor-comments", "more");
            await m.clock.advance(1100);
            assert.equal(m.q('.toast[data-key="recovery-cap"]'), null, "only once");
        } finally { m.cleanup(); }
    });

    // ---- the offers at the next start (a new tab loads the data and mounts the offers)

    async function nextStart(m, { clipboard } = {}) {
        const tab = await openTab(m.adapter, { clock: { ms: START + 2 * 3600000 } });
        const root = document.createElement("div");
        root.innerHTML = `<div id="banners"></div><div id="toasts"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const selected = [];
        tab.events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail.id));
        const offered = await mountRecoveryOffers({ recovery: tab.recovery, todos: tab.todos, notifier, events: tab.events, clipboard });
        return { ...tab, root, q, notifier, selected, offered, banners: () => [...root.querySelectorAll(".banner")], cleanup: () => root.remove() };
    }

    test("AC-58: unsaved text from a recovery entry is offered at the next start; Restore applies it and removes the entry", async () => {
        const m = await mount();
        let next = null;
        try {
            const item = await m.create("Original");
            await m.conflict(item);                                   // leaves an entry; the tab is then "closed" without a choice
            m.cleanup();
            next = await nextStart(m);
            // The other tab saved a newer version, so this offer must not overwrite it. Check that case separately below.
            assert.equal(next.offered.length, 1);
        } finally { next?.cleanup(); }

        const plain = await mount();
        try {
            const item = await plain.create("Plain");
            await plain.open(item.id);
            plain.adapter.failNextWrites(1);
            plain.type("#editor-comments", "text that must survive");
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
            try { document.dispatchEvent(new Event("visibilitychange")); await sleep(80); } finally { delete document.visibilityState; }
            plain.cleanup();

            const start = await nextStart(plain);
            try {
                const [banner] = start.banners();
                assert.ok(banner, "an offer is shown");
                assert.ok(banner.textContent.includes("Recovered unsaved text for “Plain”."), banner.textContent);
                assert.deepEqual([...banner.querySelectorAll("button")].map((b) => b.textContent), ["Restore", "Discard"]);
                assert.equal(start.todos.get(item.id).comments, "", "nothing is applied before the user chooses");
                banner.querySelector("button").click();
                await sleep(80);
                assert.equal(start.todos.get(item.id).comments, "text that must survive");
                assert.equal(start.recovery.get(item.id), null, "the entry is removed");
                assert.deepEqual(start.selected, [item.id], "the item is opened");
                assert.equal(start.banners().length, 0);
                assert.ok(start.q(".toast-text").textContent.includes("Restored the unsaved text of “Plain”"));
            } finally { start.cleanup(); }
        } finally { /* plain.cleanup already ran */ }
    });

    test("AC-58: Discard removes the entry without touching the item", async () => {
        const m = await mount();
        try {
            const item = await m.create("Keep");
            await m.a.recovery.put({ itemId: item.id, groupId: item.groupId, title: "Keep", baseModifiedAt: item.modifiedAt, reason: "failed", fields: { title: "Keep edited", comments: "x", state: "opened", priority: 0, color: null, urls: [] } });
            const next = await nextStart(m);
            try {
                next.banners()[0].querySelectorAll("button")[1].click();
                await sleep(60);
                assert.equal(next.recovery.count(), 0);
                assert.equal(next.todos.get(item.id).title, "Keep");
            } finally { next.cleanup(); }
        } finally { m.cleanup(); }
    });

    test("AC-58: when the item was deleted since, the offer says so and offers a new item or copying the text; it never revives the old one", async () => {
        const m = await mount();
        try {
            const item = await m.create("Gone");
            await m.a.recovery.put({ itemId: item.id, groupId: item.groupId, title: "Gone", baseModifiedAt: item.modifiedAt, reason: "conflict", fields: { title: "Gone, edited", comments: "precious words", state: "new", priority: 3, color: "#aabbcc", urls: [] } });
            await m.b.todos.remove(item.id);
            const copied = [];
            const next = await nextStart(m, { clipboard: { writeText: async (text) => { copied.push(text); } } });
            try {
                const [banner] = next.banners();
                assert.ok(banner.textContent.includes("Recovered unsaved text for “Gone”, but the item was deleted since."), banner.textContent);
                assert.deepEqual([...banner.querySelectorAll("button")].map((b) => b.textContent), ["Restore as a new item", "Copy text", "Discard"]);

                banner.querySelectorAll("button")[1].click();                 // Copy text keeps the offer open
                await sleep(60);
                assert.deepEqual(copied, ["Gone, edited\n\nprecious words"]);
                assert.equal(next.banners().length, 1);
                assert.equal(next.recovery.count(), 1);

                next.banners()[0].querySelector("button").click();            // Restore as a new item
                await sleep(100);
                assert.equal(next.todos.get(item.id), null, "the deleted item is not revived under its old id");
                const created = Object.values(next.storage.getAllTodos());
                assert.equal(created.length, 1);
                assert.deepEqual([created[0].title, created[0].comments, created[0].priority, created[0].color], ["Gone, edited", "precious words", 3, "#aabbcc"]);
                assert.notEqual(created[0].id, item.id);
                assert.equal(next.recovery.count(), 0);
                assert.deepEqual(next.selected, [created[0].id]);
            } finally { next.cleanup(); }
        } finally { m.cleanup(); }
    });

    test("AC-58: when the item was changed since, restoring as a new item leaves the changed item alone", async () => {
        const m = await mount();
        try {
            const item = await m.create("Changed");
            await m.a.recovery.put({ itemId: item.id, groupId: item.groupId, title: "Changed", baseModifiedAt: item.modifiedAt, reason: "conflict", fields: { title: "Changed, my edit", comments: "mine", state: "opened", priority: 0, color: null, urls: [] } });
            await m.b.todos.update(item.id, { comments: "newer text from elsewhere" });
            const next = await nextStart(m);
            try {
                const [banner] = next.banners();
                assert.ok(banner.textContent.includes("the item was changed since"), banner.textContent);
                assert.ok(!banner.textContent.includes("Restore "), "no plain Restore that could overwrite");
                assert.deepEqual([...banner.querySelectorAll("button")].map((b) => b.textContent), ["Restore as a new item", "Copy text", "Discard"]);
                banner.querySelector("button").click();
                await sleep(100);
                assert.equal(next.todos.get(item.id).comments, "newer text from elsewhere", "never overwrites");
                assert.equal(Object.keys(next.storage.getAllTodos()).length, 2);
            } finally { next.cleanup(); }
        } finally { m.cleanup(); }
    });

    test("entries older than 30 days are not offered; they are removed at the start", async () => {
        const m = await mount();
        try {
            const item = await m.create("Old");
            await m.a.recovery.put({ itemId: item.id, groupId: item.groupId, title: "Old", baseModifiedAt: item.modifiedAt, reason: "failed", fields: { title: "Old, edited", comments: "", state: "opened", priority: 0, color: null, urls: [] } });
            const tab = await openTab(m.adapter, { clock: { ms: START + 40 * DAY } });
            const root = document.createElement("div");
            root.innerHTML = `<div id="banners"></div><div id="toasts"></div><div id="p"></div><div id="al"></div>`;
            document.body.append(root);
            const notifier = createNotifier({ elements: { toastHost: root.querySelector("#toasts"), bannerHost: root.querySelector("#banners"), politeRegion: root.querySelector("#p"), assertiveRegion: root.querySelector("#al") } });
            try {
                const offered = await mountRecoveryOffers({ recovery: tab.recovery, todos: tab.todos, notifier, events: tab.events });
                assert.equal(offered.length, 0);
                assert.equal(root.querySelectorAll(".banner").length, 0);
                assert.equal(tab.recovery.count(), 0);
            } finally { root.remove(); }
        } finally { m.cleanup(); }
    });
}
