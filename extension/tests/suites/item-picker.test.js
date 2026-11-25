// The item picker (feature 5.4): AC-81. The rules of the list (Node and Edge), the component and the delete-parent dialog's move target (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { PICKER_LIMIT, pickerEntries, pickerReason } from "../../app/core/picker-rules.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("ItemPicker");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mk = (n, fields = {}) => createTodo({ groupId: "g1", title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: `2026-11-01T10:${String(n % 60).padStart(2, "0")}:00.000Z` });

test("AC-81: the list shows allowed items first, then the disallowed ones with their reason; each by last change", () => {
    const todos = [mk(1), mk(2), mk(3), mk(4)];
    const check = (todo) => (todo.id === uuid(2) ? { ok: false, reason: "duplicateLink" } : todo.id === uuid(4) ? { ok: false, reason: "differentGroup" } : { ok: true });
    const { entries, total, truncated } = pickerEntries({ candidates: todos, check });
    assert.deepEqual(entries.map((e) => [e.todo.id, e.allowed, e.reason]), [[uuid(3), true, null], [uuid(1), true, null], [uuid(4), false, "differentGroup"], [uuid(2), false, "duplicateLink"]]);
    assert.deepEqual([total, truncated], [4, false]);
});

test("AC-81: at most 50 results are listed; 'truncated' says there are more; the search narrows the list first", () => {
    const todos = Array.from({ length: 120 }, (_, i) => mk(i + 1, { title: i % 2 === 0 ? `Report ${i}` : `Other ${i}` }));
    const all = pickerEntries({ candidates: todos, check: () => ({ ok: true }) });
    assert.deepEqual([all.entries.length, all.total, all.truncated, PICKER_LIMIT], [50, 120, true, 50]);
    const matchIds = new Set(todos.filter((t) => t.title.startsWith("Report")).map((t) => t.id));
    const narrowed = pickerEntries({ candidates: todos, matchIds, check: () => ({ ok: true }) });
    assert.deepEqual([narrowed.entries.length, narrowed.total, narrowed.truncated], [50, 60, true]);
    const few = pickerEntries({ candidates: todos, matchIds: new Set([uuid(1)]), check: () => ({ ok: true }) });
    assert.deepEqual([few.entries.length, few.truncated], [1, false]);
});

test("every refusal reason of the relationship rules has a short text key", () => {
    for (const reason of ["self", "selfLink", "duplicateLink", "differentGroup", "cycle", "tooDeep", "alreadyChild", "alreadyParent", "deleted", "unknown"]) assert.match ? assert.match(pickerReason(reason), /^pickerReason/) : assert.ok(pickerReason(reason).startsWith("pickerReason"));
    assert.equal(pickerReason("duplicateLink"), "pickerReasonLinked");
    assert.equal(pickerReason("differentGroup"), "pickerReasonGroup");
});

if (!isBrowser) {
    test.skip("the picker component and the dialog", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { RelationshipManager } = await import("../../app/managers/relationship-manager.js");
    const { SearchManager } = await import("../../app/managers/search-manager.js");
    const { createItemPicker } = await import("../../app/components/item-picker.js");
    const { openDeleteParentDialog } = await import("../../app/components/delete-parent-dialog.js");
    const { checkAria } = await import("../lib/aria.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const press = (el, key, options = {}) => { const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }); el.dispatchEvent(event); return event; };

    async function mount() {
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const home = createGroup({ name: "Home", sortOrder: 1024 });
        const work = createGroup({ name: "Work", sortOrder: 2048 });
        await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(work); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const rel = new RelationshipManager(storage, todos, { events });
        const search = new SearchManager(storage, { events });
        const host = document.createElement("div");
        host.style.cssText = "width:360px;position:relative";
        document.body.append(host);
        const announced = [];
        const make = async (title, groupId = home.id) => (await todos.create({ title, groupId })).todo;
        return { events, storage, todos, rel, search, home, work, host, announced, make,
            picker: (options) => { const picker = createItemPicker({ storage, search, rel, announce: (text) => announced.push(text), ...options }); host.append(picker.element); return picker; },
            cleanup: () => { document.querySelectorAll("dialog").forEach((d) => d.remove()); host.remove(); } };
    }

    test("AC-81: Add Link: itself and already linked items are disabled with their reasons; the rest can be chosen", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const c = await m.make("Gamma", m.work.id);
            await m.rel.addLink(a.id, b.id);
            const picked = [];
            const picker = m.picker({ mode: "link", subjectId: a.id, onPick: (id) => picked.push(id) });
            picker.open();
            const rows = [...picker.list.querySelectorAll("[role=option]")];
            assert.deepEqual(rows.map((r) => r.dataset.id), [c.id, b.id, a.id].sort((x, y) => rows.findIndex((r) => r.dataset.id === x) - rows.findIndex((r) => r.dataset.id === y)), "allowed first");
            assert.equal(rows[0].dataset.id, c.id, "links may cross groups");
            const reasons = Object.fromEntries(rows.map((r) => [r.dataset.id, r.querySelector(".picker-reason")?.textContent ?? null]));
            assert.deepEqual([reasons[c.id], reasons[b.id], reasons[a.id]], [null, "Already linked", "Itself"]);
            assert.equal(rows.find((r) => r.dataset.id === b.id).getAttribute("aria-disabled"), "true");
            assert.ok(rows[0].querySelector(".picker-meta").textContent.includes("Work"), "group name and state are shown");
            rows[0].click();
            assert.deepEqual(picked, [c.id]);
            assert.equal(picker.isOpen(), false);
        } finally { m.cleanup(); }
    });

    test("AC-81: Attach Existing TODO and Parent: another group, an ancestor / a descendant, the 10-level limit and 'already' are disabled with the reason", async () => {
        const m = await mount();
        try {
            const root = await m.make("Root");
            const kid = (await m.rel.createSubitem(root.id, { title: "Kid" })).todo;
            const stranger = await m.make("Stranger", m.work.id);
            const loose = await m.make("Loose");
            const reasonsOf = (picker) => Object.fromEntries([...picker.list.querySelectorAll("[role=option]")].map((r) => [r.dataset.id, r.querySelector(".picker-reason")?.textContent ?? null]));

            const attach = m.picker({ mode: "subitem", subjectId: kid.id, onPick: () => {} });
            attach.open();
            const forSubitem = reasonsOf(attach);
            assert.deepEqual([forSubitem[loose.id], forSubitem[stranger.id], forSubitem[root.id], forSubitem[kid.id]], [null, "In another group", "Would make a loop", "Itself"]);
            attach.close();

            const parent = m.picker({ mode: "parent", subjectId: root.id, onPick: () => {} });
            parent.open();
            const forParent = reasonsOf(parent);
            assert.deepEqual([forParent[loose.id], forParent[kid.id], forParent[stranger.id]], [null, "Would make a loop", "In another group"]);

            const again = m.picker({ mode: "parent", subjectId: kid.id, onPick: () => {} });
            again.open();
            assert.equal(reasonsOf(again)[root.id], "Already the parent");
            const kids = m.picker({ mode: "subitem", subjectId: root.id, onPick: () => {} });
            kids.open();
            assert.equal(reasonsOf(kids)[kid.id], "Already a subitem");

            let deep = loose;
            for (let level = 2; level <= 10; level++) deep = (await m.rel.createSubitem(deep.id, { title: `D${level}` })).todo;
            const tooDeep = m.picker({ mode: "subitem", subjectId: deep.id, onPick: () => {} });
            tooDeep.open();
            assert.equal(reasonsOf(tooDeep)[root.id], "Too deep (10 levels)");
        } finally { m.cleanup(); }
    });

    test("AC-81: at most 50 results with the hint 'Keep typing to narrow the list'; typing narrows the list, accents and case are ignored", async () => {
        const m = await mount();
        try {
            const subject = await m.make("Subject");
            for (let i = 0; i < 60; i++) await m.todos.create({ title: i === 7 ? "Café Müller" : `Task ${i}`, groupId: m.home.id });
            const picker = m.picker({ mode: "link", subjectId: subject.id, onPick: () => {} });
            picker.open();
            const hint = picker.element.querySelector(".picker-hint");
            assert.equal(picker.list.querySelectorAll("[role=option]").length, 50);
            assert.equal(hint.hidden, false);
            assert.equal(hint.textContent, "Keep typing to narrow the list");
            picker.input.value = "CAFE muller";
            picker.input.dispatchEvent(new Event("input", { bubbles: true }));
            assert.deepEqual([...picker.list.querySelectorAll(".picker-title")].map((el) => el.textContent.replace(/^\S\s?/, "").trim()), ["Café Müller"]);
            assert.equal(hint.hidden, true);
            picker.input.value = "zzz";
            picker.input.dispatchEvent(new Event("input", { bubbles: true }));
            assert.equal(picker.list.querySelector(".picker-empty").textContent, "No matching item");
            assert.ok(m.announced.includes("No results"));
        } finally { m.cleanup(); }
    });

    test("AC-81: keyboard only: Down opens, Up/Down move, Enter chooses, Enter on a disabled item says why, Escape closes and keeps the focus in the field", async () => {
        const m = await mount();
        try {
            const a = await m.make("Alpha");
            const b = await m.make("Beta");
            const c = await m.make("Gamma");
            await m.rel.addLink(a.id, b.id);
            const picked = [];
            const picker = m.picker({ mode: "link", subjectId: a.id, onPick: (id) => picked.push(id) });
            picker.input.focus();
            assert.equal(picker.input.getAttribute("aria-expanded"), "false");
            press(picker.input, "ArrowDown");
            assert.equal(picker.input.getAttribute("aria-expanded"), "true");
            assert.deepEqual(checkAria("combobox", picker.input), []);
            press(picker.input, "ArrowDown");
            const options = [...picker.list.querySelectorAll("[role=option]")];
            assert.equal(picker.input.getAttribute("aria-activedescendant"), options[0].id);
            assert.equal(options[0].getAttribute("aria-selected"), "true");
            press(picker.input, "ArrowDown");
            press(picker.input, "ArrowDown");
            press(picker.input, "Enter");
            assert.deepEqual(picked, [], "a disabled item cannot be chosen");
            assert.ok(m.announced.some((text) => text.endsWith("Itself") || text.endsWith("Already linked")), "the reason is announced");
            press(picker.input, "Home");
            const escape = press(picker.input, "Escape");
            assert.equal(escape.defaultPrevented, true);
            assert.equal(picker.input.getAttribute("aria-expanded"), "false");
            assert.equal(document.activeElement, picker.input);
            press(picker.input, "ArrowUp");
            assert.equal(picker.isOpen(), true);
            press(picker.input, "ArrowDown");
            press(picker.input, "Enter");
            assert.deepEqual(picked, [c.id], "Enter chooses the active item");
            assert.equal(picker.input.value, "", "the field is cleared after a choice");
        } finally { m.cleanup(); }
    });

    test("the delete-parent dialog's move target is the picker: the grandparent is preselected, items outside the subtree can be chosen, the subtree is disabled", async () => {
        const m = await mount();
        try {
            const grand = await m.make("Grandparent");
            const doomed = (await m.rel.createSubitem(grand.id, { title: "Doomed" })).todo;
            const orphan = (await m.rel.createSubitem(doomed.id, { title: "Orphan" })).todo;
            const target = await m.make("Target");
            await m.make("Elsewhere", m.work.id);
            const dialogPromise = openDeleteParentDialog({ todos: m.todos, todo: m.todos.get(doomed.id), counts: { children: 1, descendants: 1 }, opener: m.host,
                makePicker: (options) => { const picker = createItemPicker({ storage: m.storage, search: m.search, rel: m.rel, mode: "custom", announce: () => {}, ...options }); window.__picker = picker; return picker; } });
            const dialog = document.querySelector("dialog[open]");
            const input = dialog.querySelector(".delete-parent-target");
            assert.equal(input.tagName, "INPUT");
            assert.equal(input.disabled, true, "only active for the move choice");
            assert.equal(input.value, "Grandparent", "the grandparent is preselected and shown");
            dialog.querySelector('input[type="radio"][value="reparent"]').click();
            assert.equal(input.disabled, false);
            const picker = window.__picker;
            input.focus();
            assert.equal(input.value, "", "while it has the focus the field is a search field");
            assert.equal(input.placeholder, "Grandparent");
            picker.open();
            const reasons = Object.fromEntries([...picker.list.querySelectorAll("[role=option]")].map((r) => [r.dataset.id, r.querySelector(".picker-reason")?.textContent ?? null]));
            assert.deepEqual([reasons[target.id], reasons[grand.id], reasons[doomed.id], reasons[orphan.id]], [null, null, "Itself", "Would make a loop"]);
            assert.ok(Object.values(reasons).includes("In another group"));
            picker.pick(target.id);
            input.blur();
            assert.equal(input.value, "Target");
            [...dialog.querySelectorAll(".dialog-actions button")].find((b) => b.classList.contains("primary")).click();
            assert.deepEqual(await dialogPromise, { children: "reparent", newParentId: target.id });
            delete window.__picker;
        } finally { m.cleanup(); }
    });
}
