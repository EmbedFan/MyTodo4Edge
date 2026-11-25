// Reordering groups by dragging (feature 6.6): AC-23 (groups). GroupManager.reorder in Node and Edge, the sidebar drags in Edge.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { GroupManager } from "../../app/managers/group-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { createGroup } from "../../app/models/group-model.js";

suite("DropGroupOrder");

async function setup(orders = [1024, 2048, 3072]) {
    const events = createEventBus();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const made = orders.map((sortOrder, i) => createGroup({ name: `G${i + 1}`, sortOrder }));
    await storage.transaction((tx) => { for (const g of made) tx.putGroup(g, { touch: false }); tx.setSetting("defaultGroupId", made[0].id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    const groups = new GroupManager(storage, { events });
    const names = () => groups.list().map((g) => g.name);
    return { events, storage, settings, groups, made, names, undo: new UndoManager(storage, { events }) };
}

test("AC-23: a group is put in front of another one with a midpoint position; only that group is written; one undo step", async () => {
    const t = await setup();
    const [g1, g2, g3] = t.made;
    const stamps = [t.groups.get(g1.id).modifiedAt, t.groups.get(g2.id).modifiedAt];
    const outcome = await t.groups.reorder(g3.id, g2.id);
    assert.deepEqual([outcome.ok, outcome.moved], [true, true]);
    assert.deepEqual(t.names(), ["G1", "G3", "G2"]);
    assert.equal(t.groups.get(g3.id).sortOrder, Math.floor((1024 + 2048) / 2));
    assert.deepEqual([t.groups.get(g1.id).modifiedAt, t.groups.get(g2.id).modifiedAt], stamps, "the neighbours were not touched");
    assert.equal(t.storage.getUndoHistory().at(-1).label, "Move group “G3”");
    assert.equal((await t.undo.undo()).ok, true);
    assert.deepEqual(t.names(), ["G1", "G2", "G3"]);
});

test("a group can go to the end or the start; the place it already has is not a move", async () => {
    const t = await setup();
    const [g1, g2, g3] = t.made;
    assert.equal((await t.groups.reorder(g1.id, null)).moved, true);
    assert.deepEqual(t.names(), ["G2", "G3", "G1"]);
    assert.equal((await t.groups.reorder(g1.id, g2.id)).moved, true);
    assert.deepEqual(t.names(), ["G1", "G2", "G3"]);
    const entries = t.storage.getUndoHistory().length;
    assert.deepEqual(await t.groups.reorder(g2.id, g3.id), { ok: true, moved: false }, "already in front of G3");
    assert.deepEqual(await t.groups.reorder(g3.id, null), { ok: true, moved: false });
    assert.equal(t.storage.getUndoHistory().length, entries, "no undo step for nothing");
    assert.deepEqual(await t.groups.reorder("nope", null), { ok: false, reason: "notFound" });
    assert.deepEqual(await t.groups.reorder(g1.id, "nope"), { ok: false, reason: "notFound" });
});

test("no integer gap: the groups are renumbered with step 1024 in the same write", async () => {
    const t = await setup([10, 11, 12]);
    const [g1, g2, g3] = t.made;
    assert.equal((await t.groups.reorder(g3.id, g2.id)).ok, true);
    assert.deepEqual(t.names(), ["G1", "G3", "G2"]);
    assert.deepEqual(t.groups.list().map((g) => g.sortOrder), [1024, 2048, 3072]);
    assert.equal(t.storage.getUndoHistory().length, 1, "one undo step for all of it");
    await t.undo.undo();
    assert.deepEqual(t.groups.list().map((g) => g.sortOrder), [10, 11, 12]);
    assert.ok(g1);
});

if (!isBrowser) {
    test.skip("the sidebar drags", "need a DOM; run on the test pages in Edge");
} else {
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createFindState } = await import("../../app/core/find-state.js");
    const { createSidebar } = await import("../../app/components/sidebar.js");
    const { createNotifier } = await import("../../app/components/toast.js");
    const { createDragDrop } = await import("../../app/components/drag-drop.js");
    const { createDropActions } = await import("../../app/components/drop-actions.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    class FakeTransfer {
        constructor() { this.data = {}; this.dropEffect = "none"; this.effectAllowed = "none"; }
        setData(type, value) { this.data[type] = value; }
        getData(type) { return this.data[type] ?? ""; }
    }
    const drag = (type, element, transfer, x = 10, y = 10) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: transfer, clientX: x, clientY: y, relatedTarget: null });
        element.dispatchEvent(event);
        return event;
    };

    async function mount() {
        const t = await setup();
        const activeView = createActiveView({ storage: t.storage, settings: t.settings, events: t.events });
        const viewLayout = createViewLayout({ settings: t.settings, activeView, events: t.events });
        const find = createFindState({ settings: t.settings, events: t.events });
        const root = document.createElement("div");
        root.innerHTML = `<div id="app-body" data-sidebar="expanded"><nav id="side" class="sidebar" aria-label="Groups"><h2>Groups</h2></nav></div><div id="toasts"></div><div id="banners"></div><div id="p"></div><div id="al"></div>`;
        document.body.append(root);
        const q = (selector) => root.querySelector(selector);
        const notifier = createNotifier({ elements: { toastHost: q("#toasts"), bannerHost: q("#banners"), politeRegion: q("#p"), assertiveRegion: q("#al") }, toastMs: 60000 });
        const spoken = [];
        const announce = (text, options) => { spoken.push(text); notifier.announce(text, options); };
        const dnd = createDragDrop({ announce });
        const drops = createDropActions({ dnd, storage: t.storage, viewLayout, find, flows: { move: { run: async () => {} } }, groups: t.groups, notifier, undo: t.undo, events: t.events, announce });
        const sidebar = createSidebar({ dropHooks: { entry: (item, key) => { drops.sidebarTarget(item, key); drops.groupSource(item, key); } }, host: q("#side"), appBody: q("#app-body"), storage: t.storage, settings: t.settings, groups: t.groups, activeView, events: t.events, undo: t.undo, notifier });
        const entry = (key) => q(`.sidebar-item[data-key="${key}"]`);
        const order = () => [...q("#side").querySelectorAll('.sidebar-item[data-section="groups"] .sidebar-name')].map((el) => el.textContent);
        const dragGroup = async (fromKey, overKey, fraction) => {
            const transfer = new FakeTransfer();
            const start = drag("dragstart", entry(fromKey), transfer);
            const over = entry(overKey);
            const rect = over.getBoundingClientRect();
            const event = drag("dragover", over, transfer, rect.left + 10, rect.top + rect.height * fraction);
            const info = { started: !start.defaultPrevented, hint: document.querySelector(".drop-hint")?.textContent ?? null, zone: over.dataset.dropZone ?? null, effect: transfer.dropEffect, prevented: event.defaultPrevented };
            drag("drop", over, transfer, rect.left + 10, rect.top + rect.height * fraction);
            await sleep(60);
            return info;
        };
        return { ...t, q, entry, order, dragGroup, spoken, cleanup: () => { sidebar.destroy(); dnd.cancel(); root.remove(); } };
    }

    test("AC-23: dragging a group onto the upper half of another puts it in front (insertion line on top), the lower half behind it; announced, one Undo", async () => {
        const m = await mount();
        try {
            const [g1, , g3] = m.made;
            assert.deepEqual(m.order(), ["G1", "G2", "G3"]);
            const upper = await m.dragGroup(`group:${g3.id}`, `group:${g1.id}`, 0.2);
            assert.deepEqual([upper.started, upper.zone, upper.hint, upper.effect], [true, "top", "Move the group “G3” here", "move"]);
            assert.deepEqual(m.order(), ["G3", "G1", "G2"]);
            assert.ok(m.spoken.includes("Group “G3” moved"));
            const lower = await m.dragGroup(`group:${g3.id}`, `group:${g1.id}`, 0.8);
            assert.equal(lower.zone, "bottom");
            assert.deepEqual(m.order(), ["G1", "G3", "G2"]);
            [...m.q(".toast").querySelectorAll("button")].find((b) => b.textContent === "Undo").click();
            await sleep(60);
            assert.deepEqual(m.order(), ["G3", "G1", "G2"], "one Undo takes back the last drag");
        } finally { m.cleanup(); }
    });

    test("the virtual views cannot be dragged and are not targets for groups; dropping a group at its own place is refused", async () => {
        const m = await mount();
        try {
            const [g1, g2] = m.made;
            const transfer = new FakeTransfer();
            const start = drag("dragstart", m.entry("view:all"), transfer);
            assert.equal(start.defaultPrevented, true, "All Items cannot be dragged");
            const toVirtual = await m.dragGroup(`group:${g1.id}`, "view:done", 0.5);
            assert.deepEqual([toVirtual.effect, toVirtual.hint], ["none", "Drop on a group to move the item"]);
            assert.deepEqual(m.order(), ["G1", "G2", "G3"]);
            const same = await m.dragGroup(`group:${g2.id}`, `group:${g1.id}`, 0.8);
            assert.deepEqual([same.effect, same.hint], ["none", "The item is already at this place"]);
            assert.deepEqual(m.order(), ["G1", "G2", "G3"]);
        } finally { m.cleanup(); }
    });
}
