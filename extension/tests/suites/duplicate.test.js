// Duplicate and Duplicate... (feature 2.9): AC-04, AC-93, AC-74 in the rule and TodoManager (Node and Edge), the flow and dialog (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { duplicateItem } from "../../app/core/duplicate.js";
import { addLink, findProblems, setParent } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";
import { isUuid } from "../../app/utils/id-utils.js";

suite("Duplicate");

const START = Date.parse("2026-11-25T14:00:00.000Z");

async function openTab() {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const group = createGroup({ name: "Inbox", sortOrder: 1024 });
    await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events, now });
    const rule = (fn) => storage.transaction((tx) => { const w = tx.workingTodos(); const r = fn(w); if (!r.ok) throw new Error(r.reason); for (const id of r.changed) tx.putTodo(w[id]); }, { label: "rule" });
    const make = async (title, fields = {}, parentId = null) => {
        const { todo } = await todos.create({ title, ...fields });
        if (parentId !== null) await rule((w) => setParent(w, todo.id, parentId));
        return todo.id;
    };
    return { storage, todos, events, make, rule, group, undo: new UndoManager(storage, { events }) };
}
const consistent = (storage) => assert.deepEqual(findProblems(storage.getAllTodos()), [], "the relationships are consistent");
const siblingsOf = (storage, parentId) => Object.values(storage.getAllTodos()).filter((t) => t.parentId === parentId).sort((a, b) => a.sortOrder - b.sortOrder).map((t) => t.title);

test("AC-04: the copy has a new id, state New, no links or subitems, the same group, and sits directly after the original", async () => {
    const { storage, todos, make, rule } = await openTab();
    const first = await make("First");
    const original = await make("Original", { state: "done", priority: 3, color: "#aabbcc", comments: "note", urls: [{ id: "11111111-1111-4111-8111-111111111111", label: "Docs", url: "https://example.com" }] });
    const last = await make("Last");
    const other = await make("Linked");
    const kid = await make("Kid", {}, original);
    await rule((w) => addLink(w, original, other));
    const before = structuredClone(storage.getAllTodos());

    const result = await todos.duplicate(original);
    const copy = result.todo;
    assert.equal(result.ok, true);
    assert.ok(isUuid(copy.id) && copy.id !== original, "a new id");
    assert.equal(copy.title, "Copy of Original");
    assert.deepEqual([copy.state, copy.doneAt, copy.closedByParentId, copy.stateBeforeClose], ["new", null, null, null]);
    assert.deepEqual([copy.linkedItemIds, copy.parentId, copy.groupId], [[], null, before[original].groupId]);
    assert.equal(todos.childCount(copy.id), 0, "no subitems");
    assert.equal(copy.createdAt, copy.modifiedAt);
    assert.deepEqual([copy.priority, copy.color, copy.comments], [3, "#aabbcc", "note"], "plain Duplicate copies the properties");
    assert.equal(copy.urls.length, 1);
    assert.deepEqual([copy.urls[0].url, copy.urls[0].label], ["https://example.com", "Docs"]);
    assert.notEqual(copy.urls[0].id, "11111111-1111-4111-8111-111111111111", "URL entries get new ids");
    assert.deepEqual(siblingsOf(storage, null), ["First", "Original", "Copy of Original", "Last", "Linked"], "directly after the original");
    assert.deepEqual(storage.getTodo(original), before[original], "the original is untouched");
    assert.deepEqual(storage.getTodo(other), before[other], "linked items are untouched");
    assert.ok(storage.getTodo(kid) && storage.getTodo(first) && storage.getTodo(last));
    consistent(storage);
});

test("AC-04: a subitem is copied under the same parent, directly after the original", async () => {
    const { storage, todos, make } = await openTab();
    const parent = await make("Parent");
    const a = await make("A", {}, parent);
    await make("B", {}, parent);
    const copy = (await todos.duplicate(a)).todo;
    assert.equal(copy.parentId, parent);
    assert.deepEqual(siblingsOf(storage, parent), ["A", "Copy of A", "B"]);
    consistent(storage);
});

test("AC-04: when no gap is left between the neighbours the list is renumbered and the order stays right", async () => {
    const { storage, todos, make } = await openTab();
    const a = await make("A");
    const b = await make("B");
    const c = await make("C");
    await storage.transaction((tx) => { for (const [id, order] of [[a, 10], [b, 11], [c, 12]]) tx.putTodo({ ...tx.getTodo(id), sortOrder: order }); }, { label: "tight" });
    const writes = storage.stats.writes;
    const copy = (await todos.duplicate(a)).todo;
    assert.equal(storage.stats.writes, writes + 1, "one write");
    assert.deepEqual(siblingsOf(storage, null), ["A", "Copy of A", "B", "C"]);
    assert.equal(new Set(Object.values(storage.getAllTodos()).map((t) => t.sortOrder)).size, 4, "all positions are different");
    assert.ok(storage.getTodo(copy.id).sortOrder > storage.getTodo(a).sortOrder);
});

test("AC-74: a 1,024-character title stays 1,024 characters after duplicate (cut with an ellipsis)", async () => {
    const { storage, todos, make } = await openTab();
    const longTitle = "x".repeat(1024);
    const id = await make(longTitle);
    const copy = (await todos.duplicate(id)).todo;
    assert.equal(Array.from(copy.title).length, 1024);
    assert.ok(copy.title.startsWith("Copy of xxx") && copy.title.endsWith("…"));
    assert.equal(storage.getTodo(copy.id).title, copy.title);
    const emoji = await make("😀".repeat(1024));
    assert.equal(Array.from((await todos.duplicate(emoji)).todo.title).length, 1024, "counted in characters, not code units");
});

test("AC-93: Duplicate... honors each option: no properties, no URLs, links with back-links", async () => {
    const { storage, todos, make, rule } = await openTab();
    const original = await make("Original", { priority: 4, color: "#112233", comments: "text", urls: [{ id: "11111111-1111-4111-8111-111111111111", label: "", url: "https://example.com" }] });
    const friend = await make("Friend");
    await rule((w) => addLink(w, original, friend));

    const bare = (await todos.duplicate(original, { copyProperties: false, copyUrls: false })).todo;
    assert.deepEqual([bare.title, bare.priority, bare.color, bare.comments, bare.urls, bare.linkedItemIds, bare.state], ["Copy of Original", 0, null, "", [], [], "new"], "only the title and default values");

    const withProps = (await todos.duplicate(original, { copyProperties: true, copyUrls: false })).todo;
    assert.deepEqual([withProps.priority, withProps.color, withProps.comments, withProps.urls], [4, "#112233", "text", []]);

    const friendBefore = storage.getTodo(friend).modifiedAt;
    const linked = (await todos.duplicate(original, { copyLinks: true })).todo;
    assert.deepEqual(linked.linkedItemIds, [friend]);
    assert.ok(storage.getTodo(friend).linkedItemIds.includes(linked.id), "the linked item links back to the copy");
    assert.ok(storage.getTodo(friend).linkedItemIds.includes(original), "and still to the original");
    assert.ok(storage.getTodo(friend).modifiedAt > friendBefore);
    assert.deepEqual(storage.getTodo(original).linkedItemIds, [friend], "the original keeps its links");
    consistent(storage);
});

test("AC-93: Duplicate subitems recursively creates new ids for every descendant and keeps structure, order and titles", async () => {
    const { storage, todos, make, rule } = await openTab();
    const root = await make("Root", { state: "done", priority: 2 });
    const a = await make("A", { state: "opened" }, root);
    const b = await make("B", {}, root);
    const a1 = await make("A1", {}, a);
    const outside = await make("Outside");
    await rule((w) => addLink(w, a, b));              // inside the subtree
    await rule((w) => addLink(w, a1, outside));       // to an item outside
    const originals = new Set([root, a, b, a1, outside]);

    const result = await todos.duplicate(root, { recursive: true, copyLinks: true });
    assert.equal(result.created.length, 4);
    for (const id of result.created) assert.ok(!originals.has(id) && isUuid(id), "all new ids");
    const copyRoot = result.todo;
    const kids = Object.values(storage.getAllTodos()).filter((t) => t.parentId === copyRoot.id).sort((x, y) => x.sortOrder - y.sortOrder);
    assert.deepEqual(kids.map((k) => k.title), ["A", "B"], "titles and order of the subitems are kept");
    const copyA = kids[0];
    const copyB = kids[1];
    const copyA1 = Object.values(storage.getAllTodos()).find((t) => t.parentId === copyA.id);
    assert.equal(copyA1.title, "A1");
    for (const item of [copyRoot, copyA, copyB, copyA1]) assert.deepEqual([item.state, item.doneAt, item.closedByParentId], ["new", null, null], "everything starts New");
    assert.equal(copyRoot.priority, 2);
    assert.deepEqual(copyA.linkedItemIds, [copyB.id], "a link inside the copied subtree points to the new copy");
    assert.deepEqual(copyB.linkedItemIds, [copyA.id]);
    assert.deepEqual(copyA1.linkedItemIds, [outside], "a link to an outside item keeps pointing to the original");
    assert.deepEqual(new Set(storage.getTodo(outside).linkedItemIds), new Set([a1, copyA1.id]), "the outside item links back to the copy");
    assert.deepEqual(storage.getTodo(a).linkedItemIds, [b], "the original subtree is untouched");
    consistent(storage);

    const noLinks = await todos.duplicate(root, { recursive: true });
    for (const id of noLinks.created) assert.deepEqual(storage.getTodo(id).linkedItemIds, [], "without the links option no link is copied");
});

test("AC-93: a duplicate is one transaction and one undo step that removes the copies and restores everything exactly", async () => {
    const { storage, todos, make, rule, undo } = await openTab();
    const root = await make("Root");
    const kid = await make("Kid", {}, root);
    const outside = await make("Outside");
    await rule((w) => addLink(w, kid, outside));
    const before = structuredClone(storage.getAllTodos());
    const steps = undo.size();
    await todos.duplicate(root, { recursive: true, copyLinks: true });
    assert.equal(undo.size(), steps + 1);
    assert.equal(undo.peek().label, "Duplicate “Root”");
    await undo.undo();
    assert.deepEqual(structuredClone(storage.getAllTodos()), before);
});

test("duplicating announces todo:created with all new ids; an unknown item is reported", async () => {
    const { todos, make, events } = await openTab();
    const id = await make("Item");
    const seen = [];
    events.on(EVENTS.TODO_CREATED, (detail) => seen.push(detail));
    const result = await todos.duplicate(id);
    assert.deepEqual(seen, [{ id: result.todo.id, groupId: result.todo.groupId, ids: [result.todo.id] }]);
    assert.deepEqual(await todos.duplicate("00000000-0000-4000-8000-000000000000"), { ok: false, reason: "notFound" });
});

test("the depth limit: a copy that would be too deep goes to the top level of the group (guard against damaged data)", () => {
    const now = "2026-11-25T00:00:00.000Z";
    const groupId = "99999999-9999-4999-8999-999999999999";
    const todos = {};
    let parent = null;
    for (let level = 1; level <= 11; level++) {                       // eleven levels: one more than the limit allows
        const todo = createTodo({ groupId, title: `L${level}`, parentId: parent, sortOrder: 1024 }, { now });
        todos[todo.id] = todo;
        parent = todo.id;
    }
    const deepest = parent;
    const result = duplicateItem(todos, deepest, {}, { now, titlePrefix: "Copy of " });
    assert.equal(result.movedToRoot, true);
    assert.equal(todos[result.rootId].parentId, null);
    assert.equal(todos[result.rootId].title, "Copy of L11");
});

if (!isBrowser) {
    test.skip("the duplicate flow and dialog", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createItemList } = await import("../../app/components/item-list.js");
    const { createDuplicateFlow, PROGRESS_THRESHOLD } = await import("../../app/components/duplicate-flow.js");
    const { createNotifier } = await import("../../app/components/toast.js");

    const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

    async function mount({ flushResult = true } = {}) {
        const tab = await openTab();
        const root = document.createElement("div");
        root.innerHTML = `<main id="ws"></main><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="a"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#a") }, toastMs: 60000 });
        const toasts = [];
        const spy = { ...notifier, toast: (options) => { toasts.push(options); return notifier.toast(options); } };
        const list = createItemList({ host: q("#ws"), todos: tab.todos, storage: tab.storage, events: tab.events });
        const calls = { flush: 0 };
        const editor = { flushForOperation: async () => { calls.flush++; return flushResult; } };
        const selected = [];
        tab.events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail));
        const flow = createDuplicateFlow({ todos: tab.todos, storage: tab.storage, list, editor, notifier: spy, undo: tab.undo, events: tab.events });
        return { ...tab, root, q, flow, calls, toasts, selected, cleanup: () => { document.querySelectorAll("dialog").forEach((d) => d.remove()); root.remove(); } };
    }
    const dialogButton = (label) => [...document.querySelectorAll("dialog[open] button")].filter((b) => b.textContent === label).pop();

    test("AC-69 / AC-04: Duplicate saves the open editor first, selects the copy with its title selected, and the toast offers Undo", async () => {
        const m = await mount();
        try {
            const id = await m.make("Source");
            const result = await m.flow.run(id);
            assert.equal(result.ok, true);
            assert.equal(m.calls.flush, 1, "the open editor was saved first");
            assert.deepEqual(m.selected.at(-1), { id: result.todo.id, focusTitle: true });
            assert.equal(m.q(".toast-text").textContent, "Duplicated as New");
            assert.equal(m.q(".toast-action").textContent, "Undo");
            m.q(".toast-action").click();
            await tick(80);
            assert.equal(m.storage.getTodo(result.todo.id), null, "Undo removed the copy");
            assert.ok(m.storage.getTodo(id));
        } finally { m.cleanup(); }
    });

    test("AC-69: when the open editor cannot be saved nothing is duplicated", async () => {
        const m = await mount({ flushResult: false });
        try {
            const id = await m.make("Source");
            assert.deepEqual(await m.flow.run(id), { ok: false, reason: "notSaved" });
            assert.equal(Object.keys(m.storage.getAllTodos()).length, 1);
        } finally { m.cleanup(); }
    });

    test("AC-93: the Duplicate... dialog offers the four options with their defaults; recursion is off for an item without subitems", async () => {
        const m = await mount();
        try {
            const id = await m.make("Plain", { priority: 4 });
            const running = m.flow.run(id, { withOptions: true });
            await tick();
            const dialog = document.querySelector("dialog[open]");
            const boxes = Object.fromEntries([...dialog.querySelectorAll("input[type=checkbox]")].map((b) => [b.name, b]));
            assert.deepEqual(Object.keys(boxes), ["copyProperties", "copyUrls", "copyLinks", "recursive"]);
            assert.deepEqual([boxes.copyProperties.checked, boxes.copyUrls.checked, boxes.copyLinks.checked, boxes.recursive.checked], [true, true, false, false]);
            assert.equal(boxes.recursive.disabled, true, "no subitems to duplicate");
            boxes.copyProperties.click();
            dialogButton("Duplicate").click();
            const result = await running;
            assert.equal(result.todo.priority, 0, "properties were not copied");
        } finally { m.cleanup(); }
    });

    test("AC-93: Cancel in the dialog duplicates nothing; recursion is offered for an item with subitems", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Parent");
            await m.make("Kid", {}, parent);
            const running = m.flow.run(parent, { withOptions: true });
            await tick();
            assert.equal(document.querySelector('dialog[open] input[name="recursive"]').disabled, false);
            dialogButton("Cancel").click();
            assert.deepEqual(await running, { ok: false, reason: "cancelled" });
            assert.equal(Object.keys(m.storage.getAllTodos()).length, 2);

            const again = m.flow.run(parent, { withOptions: true });
            await tick();
            document.querySelector('dialog[open] input[name="recursive"]').click();
            dialogButton("Duplicate").click();
            const result = await again;
            assert.equal(result.created.length, 2);
            assert.equal(m.q(".toast-text").textContent, "Duplicated 2 items as New");
        } finally { m.cleanup(); }
    });

    test("more than 200 items show a progress message while copying", async () => {
        const m = await mount();
        try {
            const parent = await m.make("Big");
            const items = [];
            for (let i = 0; i < PROGRESS_THRESHOLD + 5; i++) items.push(i);
            await m.storage.transaction((tx) => {
                const group = Object.values(tx.workingGroups())[0];
                for (const i of items) tx.putTodo(createTodo({ groupId: group.id, title: `Kid ${i}`, parentId: parent, sortOrder: (i + 1) * 1024 }));
            }, { label: "bulk", undo: false });
            const result = await m.flow.run(parent, { withOptions: false });
            assert.equal(result.created.length, 1, "plain Duplicate copies only the item");
            assert.equal(m.toasts.some((t) => t.key === "duplicating"), false, "no progress message for one item");

            const running = m.flow.run(parent, { withOptions: true });
            await tick();
            document.querySelector('dialog[open] input[name="recursive"]').click();
            dialogButton("Duplicate").click();
            const big = await running;
            assert.equal(big.created.length, PROGRESS_THRESHOLD + 6);
            const progress = m.toasts.find((t) => t.key === "duplicating");
            assert.equal(progress.message, `Duplicating ${PROGRESS_THRESHOLD + 6} items…`);
            assert.equal(m.root.querySelector('.toast[data-key="duplicating"]'), null, "the progress message is gone afterwards");
            assert.equal(m.q(".toast-text").textContent, `Duplicated ${PROGRESS_THRESHOLD + 6} items as New`);
        } finally { m.cleanup(); }
    });
}
