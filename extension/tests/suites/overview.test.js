// Overview groups (FEAT-0076): the KEY blocks, the migration, the group and item rules, import and repair (Node and Edge),
// and the view, the dialogs and the insert button (Edge).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { EVENTS } from "../../app/core/constants.js";
import { appendKeyBlock, extractKeyText, parseKeyBlocks } from "../../app/core/key-blocks.js";
import { countViews, groupViewKey, itemsInView, overviewBlocks } from "../../app/core/views.js";
import { migrateStored } from "../../app/core/migration.js";
import { evaluateDrop } from "../../app/core/drop-rules.js";
import { runIntegrityCheck } from "../../app/core/integrity-check.js";
import { buildImportResult, sanitizeImport } from "../../app/core/import-plan.js";
import { createActiveView } from "../../app/core/active-view.js";
import { createFindPipeline, createFindState } from "../../app/core/find-state.js";
import { createGroup } from "../../app/models/group-model.js";
import { createTodo } from "../../app/models/todo-model.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { SearchManager } from "../../app/managers/search-manager.js";

suite("Overview");

const START = Date.parse("2026-12-01T09:00:00.000Z");
const NOW = "2026-12-01T08:00:00.000Z";
const block = (key, text) => `==KEY:${key}==\n${text}\n==`;

async function openTab() {
    let tick = 0;
    const events = createEventBus();
    const now = () => new Date(START + 1000 * tick++).toISOString();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const inbox = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: NOW });
    await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); }, { label: "seed", undo: false });
    const groups = new GroupManager(storage, { events, now });
    const todos = new TodoManager(storage, settings, { events, now });
    const overview = async (name) => {
        const { group } = await groups.create({ name });
        assert.equal((await groups.update(group.id, { isOverview: true })).ok, true);
        return groups.get(group.id);
    };
    return { storage, settings, groups, todos, events, inbox, overview, undo: new UndoManager(storage, { events }) };
}

test("blocks: closed, empty, unclosed (to the end), case sensitive, several keys, CRLF, a name with spaces", () => {
    assert.equal(extractKeyText("a\n==KEY:Yesterday==\nWaiting.\n==\nb", "Yesterday"), "Waiting.");
    assert.equal(extractKeyText("==KEY:Yesterday==\n==", "Yesterday"), "");
    assert.equal(extractKeyText("==KEY:Yesterday==", "Yesterday"), "");
    assert.equal(extractKeyText("==KEY:Yesterday==\none\n\ntwo", "Yesterday"), "one\n\ntwo");
    assert.equal(extractKeyText("==KEY:yesterday==\nx\n==", "Yesterday"), null);
    assert.equal(extractKeyText("no block, only == signs", "Yesterday"), null);
    const mixed = "==KEY:A==\r\n1\r\n==\r\n==KEY:My day==\r\n2\r\n==\r\n==KEY:A==\r\n3\r\n==";
    assert.equal(extractKeyText(mixed, "A"), "1\n3", "two blocks of one key are joined");
    assert.equal(extractKeyText(mixed, "My day"), "2");
    assert.deepEqual(parseKeyBlocks("==KEY:A==\n==KEY:B==\nx").map((b) => b.key), ["A"], "a header inside an open block is text");
});

test("append: at the end on its own line; an unclosed block is closed first", () => {
    assert.equal(appendKeyBlock("", "A", "p"), "==KEY:A==\np\n==");
    assert.equal(appendKeyBlock("note", "A", "p"), "note\n==KEY:A==\np\n==");
    const after = appendKeyBlock("==KEY:B==\nopen", "A", "p");
    assert.equal(after, "==KEY:B==\nopen\n==\n==KEY:A==\np\n==");
    assert.equal(extractKeyText(after, "A"), "p");
    assert.equal(extractKeyText(after, "B"), "open");
});

test("migration 1 -> 2 adds isOverview and leaves damaged values for the structure check", () => {
    const group = createGroup({ name: "Inbox" }, { now: NOW });
    delete group.isOverview;
    const out = migrateStored({ schemaVersion: 1, todos: {}, groups: { [group.id]: group, bad: 7 }, settings: {} });
    assert.equal(out.stored.groups[group.id].isOverview, false);
    assert.equal(out.stored.groups.bad, 7);
    assert.equal(migrateStored({ schemaVersion: 1, todos: {}, groups: 7, settings: {} }).stored.groups, 7);
});

test("Is Overview: only an empty group, never the last normal one, no '=' in the name; the default group moves on; one undo step", async () => {
    const { groups, todos, inbox, settings, undo } = await openTab();
    assert.deepEqual(await groups.update(inbox.id, { isOverview: true }), { ok: false, errorKey: "groupOverviewLast" });
    const work = (await groups.create({ name: "Work" })).group;
    await todos.create({ title: "x", groupId: work.id });
    assert.deepEqual(await groups.update(work.id, { isOverview: true }), { ok: false, errorKey: "groupOverviewNotEmpty" });
    const odd = (await groups.create({ name: "a=b" })).group;
    assert.deepEqual(await groups.update(odd.id, { isOverview: true }), { ok: false, errorKey: "groupOverviewName" });
    assert.equal((await groups.update(inbox.id, { isOverview: false })).changed, false);

    assert.equal((await groups.update(inbox.id, { isOverview: true })).ok, true);
    assert.equal(settings.get("defaultGroupId"), work.id);
    assert.equal((await settings.set("defaultGroupId", inbox.id)).ok, false);
    assert.deepEqual(await groups.rename(inbox.id, "x=y"), { ok: false, errorKey: "groupOverviewName" });
    await undo.undo();
    assert.equal(groups.get(inbox.id).isOverview, false);
    assert.equal(settings.get("defaultGroupId"), work.id, "settings are not part of an undo step");
});

test("an overview holds no items: create, move and drop go elsewhere or are refused; it is deleted without a target", async () => {
    const { groups, todos, storage, inbox, overview } = await openTab();
    const view = await overview("Yesterday");
    const item = (await todos.create({ title: "x", groupId: view.id })).todo;
    assert.equal(item.groupId, inbox.id);
    assert.deepEqual(await todos.moveToGroup(item.id, view.id), { ok: false, reason: "overviewTarget" });
    assert.equal(evaluateDrop({ type: "item", id: item.id }, { kind: "group", groupId: view.id }, { todos: storage.getAllTodos(), groups: storage.getGroups() }).reason, "overviewTarget");
    const other = (await groups.create({ name: "Other" })).group;
    assert.deepEqual(await groups.remove(other.id, view.id), { ok: false, reason: "badTarget" });
    await groups.remove(other.id, inbox.id);
    assert.equal(groups.canDelete(), false, "the overview does not count as a second group");
    assert.equal(groups.canDelete(view.id), true);
    assert.deepEqual(await groups.remove(view.id), { ok: true, moved: 0, targetGroupId: null });
    assert.equal(storage.getGroup(view.id), null);
    assert.ok(storage.getTodo(item.id));
});

test("the overview collects by name, oldest first, children inside a matching parent; counts and view items follow", async () => {
    const { todos, storage, overview } = await openTab();
    const view = await overview("Today");
    const parent = (await todos.create({ title: "parent", comments: block("Today", "P") })).todo;
    await todos.create({ title: "child", parentId: parent.id, comments: block("Today", "C") });
    const silent = (await todos.create({ title: "silent" })).todo;
    await todos.create({ title: "orphan", parentId: silent.id, comments: block("Today", "O") });
    await todos.create({ title: "other", comments: block("today", "no") });

    const shape = (nodes) => nodes.map((n) => [n.todo.title, n.text, shape(n.children)]);
    assert.deepEqual(shape(overviewBlocks(storage.getAllTodos(), view)), [["parent", "P", [["child", "C", []]]], ["orphan", "O", []]]);
    assert.deepEqual(itemsInView(storage.getAllTodos(), groupViewKey(view.id), storage.getGroups()).map((x) => x.title), ["parent", "child", "orphan"]);
    assert.deepEqual(countViews(storage.getAllTodos(), storage.getGroups()).byGroup[view.id], { items: 3, subitems: 2 });
});

test("integrity check and import: items inside an overview go to the default group and are reported", async () => {
    const { storage, inbox, overview } = await openTab();
    const view = await overview("Today");
    const stray = createTodo({ groupId: view.id, title: "stray", sortOrder: 1024 }, { now: NOW });
    await storage.transaction((tx) => { tx.putTodo(stray); }, { label: "damage", undo: false });
    const { repairs } = await runIntegrityCheck(storage, { force: true });
    assert.deepEqual(repairs.map((r) => r.code), ["overviewGroupItem"]);
    assert.equal(storage.getTodo(stray.id).groupId, inbox.id);

    const normal = createGroup({ name: "Inbox", sortOrder: 1024 }, { now: NOW });
    const over = createGroup({ name: "Seen", sortOrder: 2048, isOverview: true }, { now: NOW });
    const odd = createGroup({ name: "a=b", sortOrder: 3072, isOverview: true }, { now: NOW });
    const inside = createTodo({ groupId: over.id, title: "inside", sortOrder: 1024 }, { now: NOW });
    const sane = sanitizeImport({ schemaVersion: 2, todos: { [inside.id]: inside }, groups: { [normal.id]: normal, [over.id]: over, [odd.id]: odd }, settings: { defaultGroupId: over.id } });
    assert.equal(sane.ok, true);
    assert.equal(sane.data.groups[odd.id].isOverview, false);
    const result = buildImportResult({ todos: {}, groups: {}, settings: {} }, sane.data, { mode: "replace" });
    assert.equal(result.todos[inside.id].groupId, normal.id);
    assert.equal(result.defaultGroupId, normal.id);
    assert.ok(result.report.some((r) => r.code === "overviewGroupItem"));
});

if (isBrowser) {
    const { createOverviewView } = await import("../../app/components/overview-view.js");
    const { openGroupPropertiesDialog, openKeyBlockDialog } = await import("../../app/components/group-dialogs.js");
    const { createEditor } = await import("../../app/components/todo-editor.js");
    const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

    test("the view shows the blocks as text, follows changes and the search, switches New TODO off and a header jumps", async () => {
        const { todos, storage, settings, events, inbox, overview } = await openTab();
        const view = await overview("Today");
        const item = (await todos.create({ title: "<b>bold</b>", comments: block("Today", "<script>x</script>") })).todo;
        const host = document.body.appendChild(document.createElement("div"));
        const newButton = document.createElement("button");
        const activeView = createActiveView({ storage, settings, events });
        const find = createFindState({ settings, events });
        const pipeline = createFindPipeline({ storage, search: new SearchManager(storage, { events }), find, activeView });
        const opened = [];
        const component = createOverviewView({ host, storage, activeView, find, pipeline, events, newButton, onOpen: (id) => opened.push(id) });
        assert.equal(component.element.hidden, true);

        activeView.set(groupViewKey(view.id));
        assert.deepEqual([component.element.hidden, host.dataset.overview, newButton.disabled], [false, "true", true]);
        assert.equal(host.querySelector(".overview-text").textContent, "<script>x</script>");
        assert.equal(host.querySelector("script, b"), null);
        host.querySelector(".overview-header").click();
        assert.deepEqual(opened, [item.id]);

        await todos.update(item.id, { comments: block("Today", "changed") });
        assert.equal(host.querySelector(".overview-text").textContent, "changed");
        find.setText("nothing like this");
        assert.equal(host.querySelectorAll(".overview-block").length, 0);
        find.setText("");
        await todos.update(item.id, { comments: "" });
        assert.match(host.querySelector(".overview-count").textContent, /==KEY:Today==/);

        activeView.set(groupViewKey(inbox.id));
        assert.deepEqual([component.element.hidden, host.dataset.overview, newButton.disabled], [true, undefined, false]);
        host.remove();
    });

    test("properties dialog: a rename of an overview warns; a refusal keeps the dialog open", async () => {
        const group = createGroup({ name: "Today", isOverview: true }, { now: NOW });
        const sent = [];
        const closed = openGroupPropertiesDialog({ group, onSubmit: async (values) => { sent.push(values); return sent.length === 1 ? { ok: false, errorKey: "groupNameTaken" } : { ok: true }; } });
        const dialog = document.querySelector("dialog.group-properties-dialog");
        const name = dialog.querySelector(".group-name-input");
        const warning = dialog.querySelector(".group-rename-warning");
        assert.equal(dialog.querySelector(".group-overview-input").checked, true);
        assert.equal(warning.textContent, "");
        name.value = "Tomorrow";
        name.dispatchEvent(new Event("input"));
        assert.match(warning.textContent, /==KEY:Today==/);
        dialog.querySelector("button.primary").click();
        await tick();
        assert.equal(dialog.querySelector(".field-error").hidden, false);
        dialog.querySelector("button.primary").click();
        assert.equal(await closed, true);
        assert.deepEqual(sent[1], { name: "Tomorrow", isOverview: true });
    });

    test("insert dialog and button: only overview groups; without one OK is off; the block goes to the end of the comment", async () => {
        const empty = openKeyBlockDialog({ overviews: [] });
        const dialog = document.querySelector("dialog.keyblock-dialog");
        assert.equal(dialog.querySelector("button.primary").disabled, true);
        dialog.querySelector(".dialog-actions button").click();
        assert.equal(await empty, null);

        const { todos, settings, events, groups, overview } = await openTab();
        await overview("Today");
        const item = (await todos.create({ title: "x", comments: "note" })).todo;
        const host = document.body.appendChild(document.createElement("div"));
        const offered = [];
        const editor = createEditor({ host, appBody: host, todos, settings, events, groups, onMove: async () => ({ ok: true }), chooseOverview: async ({ overviews }) => { offered.push(...overviews.map((g) => g.name)); return "Today"; } });
        editor.show(item.id);
        assert.deepEqual([...host.querySelector("#editor-group").options].map((o) => o.textContent), ["Inbox"]);
        host.querySelector(".editor-keyblock").click();
        await tick();
        assert.deepEqual(offered, ["Today"]);
        assert.equal(host.querySelector("#editor-comments").value, "note\n==KEY:Today==\nOverview text here.\n==");
        assert.equal(editor.isDirty(), true);
        await editor.flush();
        assert.equal(extractKeyText(todos.get(item.id).comments, "Today"), "Overview text here.");
        editor.destroy();
        host.remove();
    });
}
