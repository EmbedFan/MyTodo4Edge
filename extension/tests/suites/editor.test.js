// Autosaver (Node and Edge) and the editor (Edge): AC-33 (autosave, switching, Save, failed write), AC-69 (flush before operations).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { AUTOSAVE_STATES, createAutosaver } from "../../app/core/autosaver.js";

suite("Editor");

// A scheduler that only moves when the test says so.
function fakeTimers() {
    let time = 0;
    let seq = 0;
    const pending = new Map();
    return {
        setTimeout: (fn, ms) => { const id = ++seq; pending.set(id, { at: time + ms, fn }); return id; },
        clearTimeout: (id) => { pending.delete(id); },
        now: () => time,
        count: () => pending.size,
        async advance(ms) {
            time += ms;
            for (const [id, entry] of [...pending]) if (entry.at <= time) { pending.delete(id); entry.fn(); }
            await new Promise((resolve) => setTimeout(resolve, 0));
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
    };
}

const makeSaver = ({ results = [], delay = 5000 } = {}) => {
    const clock = fakeTimers();
    const states = [];
    let calls = 0;
    const saver = createAutosaver({
        save: async () => { calls++; const next = results.shift(); return typeof next === "function" ? next() : (next ?? { ok: true }); },
        getDelayMs: () => delay, onState: (state) => states.push(state), timers: clock, now: clock.now
    });
    return { saver, clock, states, calls: () => calls };
};

test("autosaver: saves after the debounce; every edit restarts the timer; the countdown runs down", async () => {
    const { saver, clock, states, calls } = makeSaver();
    saver.markDirty();
    assert.equal(saver.getState(), AUTOSAVE_STATES.UNSAVED);
    assert.equal(saver.msUntilSave(), 5000);
    await clock.advance(3000);
    assert.equal(saver.msUntilSave(), 2000);
    saver.markDirty();                                   // another edit: the 5 s start again
    await clock.advance(3000);
    assert.equal(calls(), 0, "not saved yet");
    await clock.advance(2000);
    assert.equal(calls(), 1);
    assert.deepEqual(states, ["unsaved", "saving", "saved"]);
    assert.equal(saver.isDirty(), false);
    assert.equal(saver.msUntilSave(), null);
});

test("autosaver: flush saves at once and cancels the timer; a flush with nothing dirty saves nothing", async () => {
    const { saver, clock, calls } = makeSaver();
    assert.deepEqual(await saver.flush(), { ok: true });
    assert.equal(calls(), 0);
    saver.markDirty();
    assert.deepEqual(await saver.flush(), { ok: true });
    assert.equal(calls(), 1);
    assert.equal(clock.count(), 0, "no timer left");
    await clock.advance(60000);
    assert.equal(calls(), 1, "the cancelled timer did not save again");
});

test("autosaver: a failed save keeps the draft dirty and the next flush tries again; an invalid draft is reported", async () => {
    const { saver, calls } = makeSaver({ results: [{ ok: false, error: new Error("disk") }, { ok: false, invalid: true }, { ok: true }] });
    saver.markDirty();
    const failed = await saver.flush();
    assert.deepEqual([failed.ok, failed.reason], [false, "failed"]);
    assert.equal(saver.getState(), AUTOSAVE_STATES.FAILED);
    assert.equal(saver.isDirty(), true);
    const invalid = await saver.flush();
    assert.deepEqual([invalid.ok, invalid.reason, saver.getState()], [false, "invalid", AUTOSAVE_STATES.INVALID]);
    assert.deepEqual(await saver.flush(), { ok: true });
    assert.deepEqual([calls(), saver.getState(), saver.isDirty()], [3, AUTOSAVE_STATES.SAVED, false]);
});

test("autosaver: a save that throws counts as failed; edits made during a save are saved next", async () => {
    const thrown = makeSaver({ results: [() => { throw new Error("boom"); }] });
    thrown.saver.markDirty();
    assert.equal((await thrown.saver.flush()).reason, "failed");

    let release;
    const { saver, clock, calls } = makeSaver({ results: [() => new Promise((resolve) => { release = () => resolve({ ok: true }); })] });
    saver.markDirty();
    const running = saver.flush();
    saver.markDirty();                                   // typed while the first save is in flight
    release();
    await running;
    assert.equal(saver.isDirty(), true, "the late edit is still waiting");
    assert.equal(saver.getState(), AUTOSAVE_STATES.UNSAVED);
    await clock.advance(5000);
    assert.equal(calls(), 2);
    assert.equal(saver.isDirty(), false);
});

test("autosaver: reset drops the pending state and the timer", async () => {
    const { saver, clock, calls } = makeSaver();
    saver.markDirty();
    saver.reset();
    assert.deepEqual([saver.isDirty(), saver.getState(), clock.count()], [false, AUTOSAVE_STATES.SAVED, 0]);
    await clock.advance(10000);
    assert.equal(calls(), 0);
});

if (!isBrowser) {
    test.skip("the editor component", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { UndoManager } = await import("../../app/managers/undo-manager.js");
    const { createEditor } = await import("../../app/components/todo-editor.js");
    const { createSaveStatus } = await import("../../app/components/toast.js");
    const { bindUndoControls } = await import("../../app/components/undo-controls.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { createGroup } = await import("../../app/models/group-model.js");

    const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount({ confirmInvalid = async () => "fix" } = {}) {
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-selection="none"><section id="ed"><h2>Editor</h2><p class="placeholder">pick</p></section></div><span id="status"></span>`;
        document.body.append(root);
        const adapter = new MemoryStorageAdapter();
        const events = createEventBus();
        const storage = new StorageManager(adapter, { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const group = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const clock = fakeTimers();
        const saveStatus = createSaveStatus(root.querySelector("#status"));
        const editor = createEditor({ host: root.querySelector("#ed"), appBody: root.querySelector("#app-body"), todos, settings, events, saveStatus, timers: clock, confirmInvalid });
        const q = (selector) => root.querySelector(selector);
        const type = (selector, value) => { const input = q(selector); input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); };
        const open = async (id) => { events.emit(EVENTS.TODO_SELECTED, { id }); await tick(); };
        return { root, q, type, open, adapter, storage, todos, settings, events, editor, clock, saveStatus, cleanup: () => { editor.destroy(); root.remove(); } };
    }

    test("the editor shows title, state, priority, color, comments and links of the item; comments keep their line breaks", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Full", comments: "line 1\nline 2 <b>x</b>", priority: 3, state: "new" });
            await m.open(todo.id);
            assert.equal(m.q("#editor-title").value, "Full");
            assert.equal(m.q("#editor-state").value, "new");
            assert.equal(m.q("#editor-priority").value, "3");
            assert.equal(m.q("#editor-comments").value, "line 1\nline 2 <b>x</b>");
            assert.equal(m.q("#editor-comments").querySelector("b"), null, "comments are text");
            assert.equal(m.q(".color-swatches") !== null && m.q(".url-add-form") !== null, true);
            assert.deepEqual([...m.q("#editor-state").options].map((o) => o.textContent), ["New", "Opened", "Done"]);
            assert.deepEqual([...m.q("#editor-priority").options].map((o) => o.textContent), ["None", "Low", "Normal", "High", "Critical"]);
            assert.equal(m.q("#app-body").dataset.selection, "item");
        } finally { m.cleanup(); }
    });

    test("AC-33: edits are saved after the debounce, with a countdown in the indicator and the status field", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Before" });
            await m.open(todo.id);
            m.type("#editor-title", "After");
            m.type("#editor-comments", "notes");
            assert.ok(/^Unsaved changes — saves automatically in \d:\d\d$/.test(m.q(".save-indicator").textContent), m.q(".save-indicator").textContent);
            assert.equal(m.q("#status").textContent, "Unsaved changes");
            assert.equal(m.storage.getTodo(todo.id).title, "Before", "not written yet");
            await m.clock.advance(299000);
            assert.equal(m.storage.getTodo(todo.id).title, "Before");
            await m.clock.advance(2000);
            await tick();
            assert.deepEqual([m.storage.getTodo(todo.id).title, m.storage.getTodo(todo.id).comments], ["After", "notes"]);
            assert.equal(m.q(".save-indicator").textContent, "All changes saved");
            assert.equal(m.q("#status").textContent, "All changes saved");
            assert.equal(m.editor.isDirty(), false);
        } finally { m.cleanup(); }
    });

    test("AC-33: all fields (state, priority, color, links) go through the draft and are saved by the Save button", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Fields", state: "new" });
            await m.open(todo.id);
            m.q("#editor-state").value = "done"; m.q("#editor-state").dispatchEvent(new Event("change", { bubbles: true }));
            m.q("#editor-priority").value = "4"; m.q("#editor-priority").dispatchEvent(new Event("change", { bubbles: true }));
            m.q('[data-color="#fff3b0"]').click();
            m.q(".url-add-form .url-input").value = "example.com";
            m.q(".url-add").click();
            assert.equal(m.storage.getTodo(todo.id).priority, todo.priority, "nothing is written before a save");
            m.q(".editor-save").click();
            await tick();
            const saved = m.storage.getTodo(todo.id);
            assert.deepEqual([saved.state, saved.priority, saved.color, saved.urls.map((u) => u.url)], ["done", 4, "#fff3b0", ["https://example.com"]]);
            assert.ok(saved.doneAt !== null, "entering Done sets doneAt");
        } finally { m.cleanup(); }
    });

    test("AC-33: switching to another item saves the open one first", async () => {
        const m = await mount();
        try {
            const a = (await m.todos.create({ title: "A" })).todo;
            const b = (await m.todos.create({ title: "B" })).todo;
            await m.open(a.id);
            m.type("#editor-title", "A edited");
            await m.open(b.id);
            assert.equal(m.storage.getTodo(a.id).title, "A edited");
            assert.equal(m.q("#editor-title").value, "B");
            assert.equal(m.editor.currentId(), b.id);
            assert.equal(m.q(".save-indicator").textContent, "All changes saved");
        } finally { m.cleanup(); }
    });

    test("AC-33: Ctrl+S saves at once and blocks the browser's Save page dialog; hiding the tab and losing focus save too", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Keys" });
            await m.open(todo.id);
            m.type("#editor-title", "Ctrl S");
            const event = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true });
            document.dispatchEvent(event);
            await tick();
            assert.equal(event.defaultPrevented, true);
            assert.equal(m.storage.getTodo(todo.id).title, "Ctrl S");

            m.type("#editor-title", "Blurred");
            window.dispatchEvent(new Event("blur"));
            await tick();
            assert.equal(m.storage.getTodo(todo.id).title, "Blurred");

            m.type("#editor-title", "Hidden");
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
            try { document.dispatchEvent(new Event("visibilitychange")); await tick(); } finally { delete document.visibilityState; }
            assert.equal(m.storage.getTodo(todo.id).title, "Hidden");

            m.type("#editor-title", "Field blur only");
            m.q("#editor-title").dispatchEvent(new Event("blur"));
            await tick();
            assert.equal(m.storage.getTodo(todo.id).title, "Hidden", "leaving a field does not save");
        } finally { m.cleanup(); }
    });

    test("AC-33: a save without a change writes nothing", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Same" });
            await m.open(todo.id);
            const writes = m.storage.stats.writes;
            m.q(".editor-save").click();
            await tick();
            m.type("#editor-title", "Changed");
            m.type("#editor-title", "Same");               // typed back to the original
            m.q(".editor-save").click();
            await tick();
            assert.equal(m.storage.stats.writes, writes);
            assert.equal(m.storage.getTodo(todo.id).modifiedAt, todo.modifiedAt);
        } finally { m.cleanup(); }
    });

    test("AC-33: a failed write shows 'Not saved', keeps the edits and the next save succeeds", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Fragile" });
            await m.open(todo.id);
            m.type("#editor-title", "Fragile v2");
            m.adapter.failNextWrites(1);
            m.q(".editor-save").click();
            await tick();
            assert.equal(m.q(".save-indicator").textContent, "Not saved");
            assert.equal(m.q("#status").textContent, "Not saved");
            assert.equal(m.storage.getTodo(todo.id).title, "Fragile", "nothing was applied");
            assert.equal(m.q("#editor-title").value, "Fragile v2", "the text is still in the field");
            assert.equal(m.editor.isDirty(), true);
            m.q(".editor-save").click();
            await tick();
            assert.equal(m.storage.getTodo(todo.id).title, "Fragile v2");
            assert.equal(m.q(".save-indicator").textContent, "All changes saved");
        } finally { m.cleanup(); }
    });

    test("AC-69: an operation saves the open editor first; an invalid title asks to fix or discard", async () => {
        const answers = [];
        const m = await mount({ confirmInvalid: async () => answers.shift() });
        try {
            const { todo } = await m.todos.create({ title: "Operation" });
            await m.open(todo.id);
            assert.equal(await m.editor.flushForOperation(), true, "nothing dirty: the operation may go on");

            m.type("#editor-title", "Saved by the operation");
            assert.equal(await m.editor.flushForOperation(), true);
            assert.equal(m.storage.getTodo(todo.id).title, "Saved by the operation");

            m.type("#editor-title", "   ");
            answers.push("fix");
            assert.equal(await m.editor.flushForOperation(), false, "fix: the operation is cancelled");
            assert.equal(m.q("#editor-title-error").textContent, "The title cannot be empty.");
            assert.equal(m.q("#editor-title").getAttribute("aria-invalid"), "true");
            assert.equal(m.q(".save-indicator").textContent, "Cannot save: fix the title");
            assert.equal(document.activeElement, m.q("#editor-title"));
            assert.equal(m.storage.getTodo(todo.id).title, "Saved by the operation");

            answers.push("discard");
            assert.equal(await m.editor.flushForOperation(), true, "discard: the operation goes on");
            assert.equal(m.editor.isDirty(), false);
            assert.equal(m.storage.getTodo(todo.id).title, "Saved by the operation");
        } finally { m.cleanup(); }
    });

    test("AC-69: undo saves the open editor first, then undoes the newest step and the editor shows the result", async () => {
        const m = await mount();
        const bar = document.createElement("div");
        bar.innerHTML = `<button id="u">Undo</button><button id="uh"></button><div id="um" hidden></div>`;
        document.body.append(bar);
        const undo = new UndoManager(m.storage, { events: m.events });
        const controls = bindUndoControls({
            elements: { undoButton: bar.querySelector("#u"), historyButton: bar.querySelector("#uh"), menu: bar.querySelector("#um") },
            undo, storage: m.storage, events: m.events, beforeUndo: () => m.editor.flushForOperation()
        });
        try {
            const { todo } = await m.todos.create({ title: "Original" });
            await m.open(todo.id);
            m.type("#editor-title", "Typed but unsaved");
            assert.equal(undo.size(), 1, "only the creation so far");
            bar.querySelector("#u").click();
            await tick(60);
            // The edit was saved as its own step (AC-69) and that step was then undone: the title is back, the creation stays.
            assert.equal(m.storage.getTodo(todo.id).title, "Original");
            assert.equal(undo.size(), 1);
            assert.equal(m.q("#editor-title").value, "Original", "the editor shows the stored value after the undo");
            assert.equal(m.editor.isDirty(), false);
        } finally { controls.destroy(); bar.remove(); m.cleanup(); }
    });

    test("deleting or undoing away the open item closes the editor", async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "Gone" });
            await m.open(todo.id);
            await new UndoManager(m.storage, { events: m.events }).undo();
            assert.equal(m.q("#app-body").dataset.selection, "none");
            assert.equal(m.editor.currentId(), null);
        } finally { m.cleanup(); }
    });
}
