// Conflicts between tabs (feature 2.10, AC-48): restore and compare helpers (Node and Edge), the editor with two tabs on one
// storage adapter (Edge). No edit is lost silently when another tab changes or deletes the open item.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { differingFields, displayValue } from "../../app/components/conflict-view.js";

suite("Conflicts");

const START = Date.parse("2026-11-25T15:00:00.000Z");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One browser tab: its own StorageManager, event bus and managers on the shared adapter.
async function openTab(adapter, { seed = false, offset = 0 } = {}) {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + offset + 1000 * tick++).toISOString();
    const storage = new StorageManager(adapter, { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    let group = Object.values(storage.getGroups())[0] ?? null;
    if (seed) {
        group = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    }
    const todos = new TodoManager(storage, settings, { events, now });
    return { storage, settings, todos, events, group, undo: new UndoManager(storage, { events }) };
}

test("restore: the item comes back from the draft with its old id and group, at the end, without links; one undo step", async () => {
    const { storage, todos, undo, group } = await openTab(new MemoryStorageAdapter(), { seed: true });
    const keep = (await todos.create({ title: "Stays" })).todo;
    const lost = (await todos.create({ title: "Lost", state: "new" })).todo;
    await todos.remove(lost.id);
    const draft = { title: "Lost, edited", comments: "my text", state: "done", priority: 3, color: "#aabbcc", urls: [{ id: "11111111-1111-4111-8111-111111111111", label: "", url: "https://example.com" }] };
    const steps = undo.size();

    const outcome = await todos.restore(lost, draft);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.sameId, true);
    const restored = storage.getTodo(lost.id);
    assert.deepEqual([restored.title, restored.comments, restored.state, restored.priority, restored.color, restored.groupId], ["Lost, edited", "my text", "done", 3, "#aabbcc", group.id]);
    assert.deepEqual([restored.linkedItemIds, restored.parentId, restored.closedByParentId], [[], null, null]);
    assert.ok(restored.doneAt !== null, "a Done item has its doneAt");
    assert.equal(restored.createdAt, lost.createdAt, "the original creation time is kept");
    assert.ok(restored.sortOrder > storage.getTodo(keep.id).sortOrder, "at the end of the list");
    assert.equal(undo.size(), steps + 1);
    await undo.undo();
    assert.equal(storage.getTodo(lost.id), null);
});

test("restore: a taken id gets a new one, an unknown group falls back to the default group, invalid fields are refused", async () => {
    const { storage, todos } = await openTab(new MemoryStorageAdapter(), { seed: true });
    const existing = (await todos.create({ title: "Taken" })).todo;
    const fields = { title: "Copy", comments: "", state: "new", priority: 0, color: null, urls: [] };
    const taken = await todos.restore({ ...existing }, fields);
    assert.equal(taken.sameId, false);
    assert.notEqual(taken.todo.id, existing.id);
    const elsewhere = await todos.restore({ ...existing, id: "22222222-2222-4222-8222-222222222222", groupId: "33333333-3333-4333-8333-333333333333" }, fields);
    assert.equal(elsewhere.todo.groupId, existing.groupId, "the default group");
    const writes = storage.stats.writes;
    assert.equal((await todos.restore(existing, { ...fields, title: "" })).ok, false);
    assert.equal(storage.stats.writes, writes);
});

test("compare: the differing fields are found by what the user sees; URL entry ids do not count; values are shown as text", () => {
    const base = { title: "A", state: "opened", priority: 2, color: null, comments: "", urls: [{ id: "11111111-1111-4111-8111-111111111111", label: "x", url: "https://a.example" }] };
    const same = { ...base, urls: [{ id: "22222222-2222-4222-8222-222222222222", label: "x", url: "https://a.example" }] };
    assert.deepEqual(differingFields(base, same), []);
    assert.deepEqual(differingFields(base, { ...same, title: "B", priority: 4, comments: "c", urls: [] }), ["title", "priority", "comments", "urls"]);
    assert.equal(displayValue("state", "done"), "Done");
    assert.equal(displayValue("priority", 3), "High");
    assert.equal(displayValue("color", null), "Default");
    assert.equal(displayValue("color", "#ffd700"), "#ffd700");
    assert.equal(displayValue("comments", ""), "(empty)");
    assert.equal(displayValue("urls", base.urls), "x — https://a.example");
    assert.equal(displayValue("title", "<b>x</b>"), "<b>x</b>");
});

if (!isBrowser) {
    test.skip("the editor with two tabs and the compare dialog", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEditor } = await import("../../app/components/todo-editor.js");
    const { openCompareDialog } = await import("../../app/components/conflict-view.js");
    const { createNotifier, createSaveStatus } = await import("../../app/components/toast.js");

    function fakeTimers() {
        let time = 0;
        let seq = 0;
        const pending = new Map();
        return {
            setTimeout: (fn, ms) => { const id = ++seq; pending.set(id, { at: time + ms, fn }); return id; },
            clearTimeout: (id) => { pending.delete(id); },
            async advance(ms) { time += ms; for (const [id, entry] of [...pending]) if (entry.at <= time) { pending.delete(id); entry.fn(); } await sleep(20); }
        };
    }

    // Tab A shows the editor; tab B is "the other tab" that writes.
    async function mount({ compare } = {}) {
        const adapter = new MemoryStorageAdapter();
        const a = await openTab(adapter, { seed: true });
        const b = await openTab(adapter, { offset: 60000 });
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div><span id="status"></span><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const clock = fakeTimers();
        const announced = [];
        const editor = createEditor({
            host: q("#ed"), appBody: q("#app-body"), todos: a.todos, settings: a.settings, events: a.events, timers: clock, notifier,
            saveStatus: createSaveStatus(q("#status")), announce: (text) => announced.push(text), ...(compare ? { compare } : {})
        });
        const type = (selector, value) => { const input = q(selector); input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); };
        const open = async (id) => { a.events.emit(EVENTS.TODO_SELECTED, { id }); await sleep(20); };
        // The other tab creates and edits; tab A hears about it through the adapter, like chrome.storage.onChanged.
        const create = async (title, fields = {}) => { const { todo } = await a.todos.create({ title, ...fields }); await b.storage.load(); return todo; };
        return { a, b, root, q, type, open, create, editor, clock, announced, cleanup: () => { editor.destroy(); document.querySelectorAll("dialog").forEach((d) => d.remove()); root.remove(); } };
    }
    const banner = (m) => m.q('.banner[data-id="edit-conflict"]');
    const settle = () => sleep(60);

    test("AC-48: a change of the open item in another tab without unsaved edits is shown at once, no banner", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.open(item.id);
            await m.b.todos.update(item.id, { title: "Shared (other tab)", priority: 4 });
            await settle();
            assert.equal(m.q("#editor-title").value, "Shared (other tab)");
            assert.equal(m.q("#editor-priority").value, "4");
            assert.equal(banner(m), null);
            assert.equal(m.editor.hasConflict(), false);
        } finally { m.cleanup(); }
    });

    test("AC-48: a change of another item in another tab is no conflict", async () => {
        const m = await mount();
        try {
            const mine = await m.create("Mine");
            const other = await m.create("Other");
            await m.open(mine.id);
            m.type("#editor-title", "Mine, edited");
            await m.b.todos.update(other.id, { title: "Other, edited" });
            await settle();
            assert.equal(m.editor.hasConflict(), false);
            assert.equal(m.q("#editor-title").value, "Mine, edited");
        } finally { m.cleanup(); }
    });

    test("AC-48: a change in another tab while there are unsaved edits shows the banner, replaces Save, and pauses autosave", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.open(item.id);
            m.type("#editor-title", "My title");
            await m.b.todos.update(item.id, { title: "Their title", comments: "their note" });
            await settle();

            assert.equal(m.editor.hasConflict(), true);
            const bar = banner(m);
            assert.ok(bar, "the banner is shown");
            assert.equal(bar.getAttribute("role"), "alert");
            assert.ok(bar.textContent.includes("This item was changed in another tab."));
            assert.deepEqual([...bar.querySelectorAll("button")].map((b) => b.textContent), ["Keep my version", "Load their version", "Compare"], "not dismissible, three choices");
            assert.equal(m.q(".editor-save").hidden, true, "Save is replaced");
            assert.deepEqual([...m.q(".editor-conflict").querySelectorAll("button")].map((b) => b.textContent), ["Keep my version", "Load their version", "Compare"]);
            assert.equal(m.q(".save-indicator").textContent, "Changed in another tab — choose how to continue");
            assert.ok(m.announced.includes("This item was changed in another tab."));

            await m.clock.advance(10 * 60 * 1000);                       // far beyond the debounce
            assert.equal(m.a.storage.getTodo(item.id).title, "Their title", "autosave is paused: nothing of mine was written");
            assert.equal(m.q("#editor-title").value, "My title", "my text is still there");
            m.q("#editor-title").dispatchEvent(new Event("input", { bubbles: true }));
            const flushed = await m.editor.flush();
            assert.deepEqual([flushed.ok, flushed.reason], [false, "conflict"], "Save/Ctrl+S cannot write over the conflict");
        } finally { m.cleanup(); }
    });

    test("AC-48: Keep my version writes my edits over theirs; the banner goes and Save comes back", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.open(item.id);
            m.type("#editor-title", "My title");
            await m.b.todos.update(item.id, { title: "Their title", comments: "their note" });
            await settle();
            banner(m).querySelector("button").click();
            await settle();
            const stored = m.a.storage.getTodo(item.id);
            assert.deepEqual([stored.title, stored.comments], ["My title", ""], "my version, every field of it");
            assert.equal(banner(m), null);
            assert.equal(m.q(".editor-save").hidden, false);
            assert.equal(m.editor.hasConflict(), false);
            assert.equal(m.q(".save-indicator").textContent, "All changes saved");
            await m.b.storage.load();
        } finally { m.cleanup(); }
    });

    test("AC-48: Load their version drops my edits and shows what the other tab saved", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.open(item.id);
            m.type("#editor-title", "My title");
            m.type("#editor-comments", "my note");
            await m.b.todos.update(item.id, { title: "Their title" });
            await settle();
            m.q(".conflict-load").click();
            await settle();
            assert.deepEqual([m.q("#editor-title").value, m.q("#editor-comments").value], ["Their title", ""]);
            assert.equal(m.a.storage.getTodo(item.id).title, "Their title");
            assert.equal(m.editor.isDirty(), false);
            assert.equal(banner(m), null);
        } finally { m.cleanup(); }
    });

    test("AC-48: Compare shows both versions field by field; Apply saves the chosen mix", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.open(item.id);
            m.type("#editor-title", "My title");
            m.type("#editor-comments", "my note");
            await m.b.todos.update(item.id, { title: "Their title", priority: 4 });
            await settle();

            m.q(".conflict-compare").click();
            await sleep(40);
            const dialog = document.querySelector("dialog[open]");
            const rows = Object.fromEntries([...dialog.querySelectorAll("tbody tr")].map((r) => [r.dataset.field, r]));
            assert.deepEqual(Object.keys(rows), ["title", "state", "priority", "color", "comments", "urls"]);
            assert.deepEqual(Object.entries(rows).filter(([, r]) => r.dataset.differs === "true").map(([f]) => f), ["title", "priority", "comments"]);
            assert.ok(rows.title.textContent.includes("(differs)"), "marked with a word, not by color alone");
            assert.equal(rows.title.querySelectorAll("pre")[0].textContent, "My title");
            assert.equal(rows.title.querySelectorAll("pre")[1].textContent, "Their title");
            assert.equal(rows.title.querySelector('input[value="mine"]').checked, true, "Mine is the default");
            assert.equal(rows.state.querySelector("input"), null, "equal fields have no choice");

            rows.title.querySelector('input[value="theirs"]').click();          // their title, my comments, their priority
            rows.priority.querySelector('input[value="theirs"]').click();
            [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Apply").click();
            await sleep(80);
            const stored = m.a.storage.getTodo(item.id);
            assert.deepEqual([stored.title, stored.comments, stored.priority], ["Their title", "my note", 4]);
            assert.equal(m.q("#editor-title").value, "Their title");
            assert.equal(m.q("#editor-comments").value, "my note");
            assert.equal(banner(m), null);
        } finally { m.cleanup(); }
    });

    test("AC-48: cancelling Compare keeps the conflict open and nothing is written", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.open(item.id);
            m.type("#editor-title", "My title");
            await m.b.todos.update(item.id, { title: "Their title" });
            await settle();
            m.q(".conflict-compare").click();
            await sleep(40);
            [...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Cancel").click();
            await sleep(40);
            assert.equal(m.editor.hasConflict(), true);
            assert.ok(banner(m));
            assert.equal(m.a.storage.getTodo(item.id).title, "Their title");
            assert.equal(m.q("#editor-title").value, "My title");
        } finally { m.cleanup(); }
    });

    test("AC-48: during a conflict, operations and item switches wait for the decision and the focus goes to the choices", async () => {
        const m = await mount();
        try {
            const first = await m.create("First");
            const second = await m.create("Second");
            await m.open(first.id);
            m.type("#editor-title", "My title");
            await m.b.todos.update(first.id, { title: "Their title" });
            await settle();
            assert.equal(await m.editor.flushForOperation(), false);
            assert.equal(document.activeElement.textContent, "Keep my version");
            assert.ok(m.announced.includes("Choose how to continue with this item first."));
            const selected = [];
            m.a.events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail));
            await m.open(second.id);
            assert.equal(m.editor.currentId(), first.id, "still on the item with the conflict");
            assert.ok(selected.some((detail) => detail.revert && detail.id === first.id), "the list highlight is put back");
        } finally { m.cleanup(); }
    });

    test("AC-48: a still newer version from the other tab during the conflict is what Keep my version overwrites", async () => {
        const m = await mount();
        try {
            const item = await m.create("Shared");
            await m.open(item.id);
            m.type("#editor-title", "My title");
            await m.b.todos.update(item.id, { title: "Their title" });
            await settle();
            await m.b.todos.update(item.id, { comments: "later note" });
            await settle();
            m.q(".conflict-keep").click();
            await settle();
            const stored = m.a.storage.getTodo(item.id);
            assert.deepEqual([stored.title, stored.comments], ["My title", ""], "mine wins completely");
        } finally { m.cleanup(); }
    });

    test("AC-48: a deletion in another tab closes the editor and offers Restore with my text; no write happens from the old timer", async () => {
        const m = await mount();
        try {
            const item = await m.create("Doomed");
            await m.open(item.id);
            m.type("#editor-title", "Doomed, edited");
            m.type("#editor-comments", "important words");
            await m.b.todos.remove(item.id);
            await settle();
            assert.equal(m.q("#app-body").dataset.selection, "none", "the editor closed");
            const toast = m.q('.toast[data-key="deleted-elsewhere"]');
            assert.ok(toast);
            assert.equal(toast.querySelector(".toast-text").textContent, "This item was deleted in another tab");
            assert.equal(toast.querySelector(".toast-action").textContent, "Restore with my text");
            await m.clock.advance(10 * 60 * 1000);
            assert.equal(m.a.storage.getTodo(item.id), null, "the pending autosave did not bring the item back");

            toast.querySelector(".toast-action").click();
            await settle();
            const restored = m.a.storage.getTodo(item.id);
            assert.ok(restored, "restored with the same id");
            assert.deepEqual([restored.title, restored.comments, restored.groupId], ["Doomed, edited", "important words", m.a.group.id]);
            assert.equal(m.editor.currentId(), item.id, "the restored item is open");
            assert.ok(m.q('.toast[data-key="restored"]').textContent.includes("Restored “Doomed, edited”"));
            assert.ok(!m.q('.toast[data-key="restored"]').textContent.includes("could not be restored"), "no relations: no note");
        } finally { m.cleanup(); }
    });

    test("AC-48: the restore toast says when old links could not be restored", async () => {
        const m = await mount();
        try {
            const item = await m.create("Linked one");
            const friend = await m.create("Friend");
            const { addLink } = await import("../../app/core/relationship-rules.js");
            await m.a.storage.transaction((tx) => { const w = tx.workingTodos(); const r = addLink(w, item.id, friend.id); for (const id of r.changed) tx.putTodo(w[id]); }, { label: "link" });
            await m.b.storage.load();
            await m.open(item.id);
            await m.b.todos.remove(item.id);
            await settle();
            m.q('.toast[data-key="deleted-elsewhere"] .toast-action').click();
            await settle();
            assert.ok(m.q('.toast[data-key="restored"]').textContent.includes("Its old links and its place in the hierarchy could not be restored."));
            assert.deepEqual(m.a.storage.getTodo(item.id).linkedItemIds, []);
            assert.deepEqual(m.a.storage.getTodo(friend.id).linkedItemIds, [], "the friend's side was scrubbed by the delete");
        } finally { m.cleanup(); }
    });

    test("the compare dialog on its own: Apply returns the chosen value of every field, Escape/Cancel returns null", async () => {
        const mine = { title: "A", state: "new", priority: 1, color: "#112233", comments: "mine", urls: [] };
        const theirs = { title: "B", state: "done", priority: 1, color: null, comments: "theirs", urls: [{ id: "11111111-1111-4111-8111-111111111111", label: "", url: "https://example.com" }] };
        const running = openCompareDialog({ mine, theirs });
        await sleep(20);
        const dialog = document.querySelector("dialog[open]");
        dialog.querySelector('tr[data-field="state"] input[value="theirs"]').click();
        dialog.querySelector('tr[data-field="urls"] input[value="theirs"]').click();
        [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Apply").click();
        const merged = await running;
        assert.deepEqual([merged.title, merged.state, merged.priority, merged.color, merged.comments], ["A", "done", 1, "#112233", "mine"]);
        assert.deepEqual(merged.urls, theirs.urls);
        assert.notEqual(merged.urls, theirs.urls, "a copy, not the same array");

        const again = openCompareDialog({ mine, theirs });
        await sleep(20);
        document.querySelector("dialog[open]").dispatchEvent(new Event("cancel", { cancelable: true }));
        assert.equal(await again, null);
    });
}
