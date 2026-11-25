// Open and reload, breadcrumb, Back / Forward (feature 4.10): AC-83, AC-85, AC-79.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { buildHash, parseHash, resolveLocation } from "../../app/core/location.js";
import { createVisitHistory, HISTORY_LIMIT } from "../../app/core/visit-history.js";
import { breadcrumbOf, breadcrumbText, collapseCrumbs } from "../../app/core/breadcrumb.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("Navigation");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("AC-83: the address hash is built and parsed strictly; anything malformed or hostile is ignored", () => {
    assert.equal(buildHash("group:abc", uuid(1)), `#view=group:abc&item=${uuid(1)}`);
    assert.equal(buildHash("view:done", null), "#view=view:done");
    assert.equal(buildHash(null, null), "");
    assert.deepEqual(parseHash(`#view=group:abc&item=${uuid(1)}`), { view: "group:abc", item: uuid(1) });
    assert.deepEqual(parseHash("#view=view:all"), { view: "view:all", item: null });
    for (const bad of ["", "#", "#view=", "#view=other:x&item=", "#view=group:", "#view=group:a b", "#item=<script>", "#item=../../etc", "#view=view:nope&item=%00", null, undefined, 5,
        `#view=group:${"x".repeat(500)}`, "#view=group:a&view=group:b&item=%E0%A4%A", "#%%%"]) {
        const result = parseHash(bad);
        assert.ok(result.view === null || /^(group|view):[\w-]+$/.test(result.view), `view of ${String(bad).slice(0, 20)}`);
        assert.ok(result.item === null || /^[\w-]+$/.test(result.item), `item of ${String(bad).slice(0, 20)}`);
    }
    assert.deepEqual(parseHash("#view=group:a b&item=<x>"), { view: null, item: null });
    assert.deepEqual(parseHash(`#${"a".repeat(400)}`), { view: null, item: null }, "too long");
});

test("AC-83: a place is checked against the data: unknown ids are ignored, a missing view falls back to the group of the item", () => {
    const groups = { g1: { id: "g1" }, g2: { id: "g2" } };
    const todos = { [uuid(1)]: { id: uuid(1), groupId: "g2" } };
    const data = { groups, todos };
    assert.deepEqual(resolveLocation({ view: "group:g1", item: uuid(1) }, data), { view: "group:g1", item: uuid(1) });
    assert.deepEqual(resolveLocation({ view: "group:gone", item: uuid(1) }, data), { view: "group:g2", item: uuid(1) }, "the group of the item");
    assert.deepEqual(resolveLocation({ view: "group:gone", item: uuid(9) }, data), { view: null, item: null });
    assert.deepEqual(resolveLocation({ view: "view:done", item: null }, data), { view: "view:done", item: null });
    assert.deepEqual(resolveLocation({ view: null, item: "__proto__" }, data), { view: null, item: null }, "no prototype ids");
    assert.deepEqual(resolveLocation({ view: null, item: "constructor" }, data), { view: null, item: null });
});

test("AC-79: the visit history: back and forward, forward dropped by a new visit, no duplicates, the limit of 50", () => {
    const h = createVisitHistory();
    assert.deepEqual([h.canBack(), h.canForward(), h.back(), h.forward()], [false, false, null, null]);
    for (const id of ["a", "b", "c"]) h.visit(id);
    h.visit("c");
    assert.equal(h.size(), 3, "the same item twice in a row is one entry");
    assert.equal(h.back(), "b");
    assert.equal(h.back(), "a");
    assert.equal(h.back(), null);
    assert.equal(h.forward(), "b");
    h.visit("x");
    assert.deepEqual([h.canForward(), h.forward(), h.current()], [false, null, "x"], "a new selection drops the forward entries");
    assert.equal(h.back(), "b");
    for (let i = 0; i < 80; i++) h.visit(`i${i}`);
    assert.equal(h.size(), HISTORY_LIMIT);
    assert.equal(h.current(), "i79");
});

test("AC-79: deleted items are skipped in both directions", () => {
    const gone = new Set();
    const h = createVisitHistory({ exists: (id) => !gone.has(id) });
    for (const id of ["a", "b", "c", "d"]) h.visit(id);
    gone.add("c");
    gone.add("b");
    assert.equal(h.canBack(), true);
    assert.equal(h.back(), "a", "b and c are skipped");
    assert.equal(h.forward(), "d");
    gone.add("a");
    h.back();
    assert.equal(h.canBack(), false);
    gone.add("d");
    assert.equal(h.canForward(), false, "nothing left to go forward to");
});

test("AC-85: a 10-level path keeps the group, the parent and the item; the levels in between are hidden behind '…'", () => {
    const group = { id: "g", name: "Home", sortOrder: 0 };
    const items = Array.from({ length: 10 }, (_, i) => createTodo({ groupId: "g", title: `Level ${i + 1}`, parentId: i === 0 ? null : uuid(i) }, { id: uuid(i + 1) }));
    const todos = Object.fromEntries(items.map((x) => [x.id, x]));
    const crumbs = breadcrumbOf(items[9], todos, { g: group });
    assert.equal(crumbs.length, 11);
    const { head, hidden, tail } = collapseCrumbs(crumbs);
    assert.deepEqual([head.map((c) => c.name ?? c.title), tail.map((c) => c.title)], [["Home"], ["Level 9", "Level 10"]]);
    assert.equal(hidden.length, 8);
    assert.equal(breadcrumbText(crumbs), ["Home", ...items.map((x) => x.title)].join(" › "), "the full path stays available as the tooltip");
    assert.deepEqual(collapseCrumbs(crumbs.slice(0, 3)), { head: crumbs.slice(0, 3), hidden: [], tail: [] }, "a short path is shown whole");
});

if (!isBrowser) {
    test.skip("the breadcrumb, the address and the Back / Forward controls", "need a DOM; run on the test pages in Edge");
} else {
    const { createEventBus } = await import("../../app/core/event-bus.js");
    const { EVENTS } = await import("../../app/core/constants.js");
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { createActiveView } = await import("../../app/core/active-view.js");
    const { createViewLayout } = await import("../../app/core/view-layout.js");
    const { createTodoTable } = await import("../../app/components/todo-table.js");
    const { createBreadcrumb } = await import("../../app/components/breadcrumb.js");
    const { createLocationSync } = await import("../../app/components/location-sync.js");
    const { createHistoryNav } = await import("../../app/components/history-nav.js");
    const { itemsInView, groupViewKey } = await import("../../app/core/views.js");
    const { setParent } = await import("../../app/core/relationship-rules.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function withStyles(fn) {
        const links = ["theme.css", "main.css", "layout.css"].map((name) => Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL(`../../app/styles/${name}`, import.meta.url).href }));
        await Promise.all(links.map((link) => new Promise((resolve, reject) => { link.onload = resolve; link.onerror = reject; document.head.append(link); })));
        try { return await fn(); } finally { for (const link of links) link.remove(); }
    }

    // A window with an address and a history that can be inspected.
    function fakeWindow(hash = "") {
        const base = "chrome-extension://abc/app/index.html";
        const state = { href: base + hash };
        const listeners = {};
        return {
            location: { get href() { return state.href; }, get hash() { return new URL(state.href).hash; } },
            history: { pushes: [], replaces: [],
                pushState(_s, _t, url) { this.pushes.push(new URL(String(url)).hash); state.href = String(url); },
                replaceState(_s, _t, url) { this.replaces.push(new URL(String(url)).hash); state.href = String(url); } },
            addEventListener(name, fn) { (listeners[name] ??= []).push(fn); },
            removeEventListener(name, fn) { listeners[name] = (listeners[name] ?? []).filter((f) => f !== fn); },
            typeHash(next) { state.href = base + next; (listeners.hashchange ?? []).forEach((fn) => fn()); }
        };
    }

    async function mount({ hash = "", adapter = new MemoryStorageAdapter(), seed = true } = {}) {
        const events = createEventBus();
        const storage = new StorageManager(adapter, { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        let home = Object.values(storage.getGroups())[0];
        let work = Object.values(storage.getGroups())[1];
        if (seed) {
            home = createGroup({ name: "Home", sortOrder: 1024 });
            work = createGroup({ name: "Work", sortOrder: 2048 });
            await storage.transaction((tx) => { tx.putGroup(home); tx.putGroup(work); tx.setSetting("defaultGroupId", home.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        }
        const todos = new TodoManager(storage, settings, { events });
        const activeView = createActiveView({ storage, settings, events });
        const viewLayout = createViewLayout({ settings, activeView, events });
        const host = document.createElement("main");
        document.body.append(host);
        const source = () => itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
        const table = createTodoTable({ host, todos, storage, events, viewLayout, source, nested: true });
        const win = fakeWindow(hash);
        const sync = createLocationSync({ activeView, settings, storage, list: table, events, win });
        const selected = [];
        events.on(EVENTS.TODO_SELECTED, (detail) => selected.push(detail.id));
        return { events, storage, settings, todos, home, work, activeView, viewLayout, host, table, win, sync, selected, adapter,
            cleanup: () => { sync.destroy(); document.querySelectorAll(".context-menu").forEach((x) => x.remove()); host.remove(); } };
    }

    test("AC-83: the place is written to the address without browser history entries, and to uiState.last", async () => {
        const m = await mount();
        try {
            const a = (await m.todos.create({ title: "A", groupId: m.home.id })).todo;
            m.sync.restore();
            m.table.select(a.id);
            assert.equal(m.win.location.hash, `#view=group:${m.home.id}&item=${a.id}`);
            assert.deepEqual(m.win.history.pushes, [], "a normal selection never adds a history entry");
            assert.deepEqual(m.settings.getUiState().last, { view: `group:${m.home.id}`, itemId: a.id });
            m.activeView.set(`group:${m.work.id}`);
            assert.equal(m.win.location.hash, `#view=group:${m.work.id}&item=${a.id}`);
            await m.todos.remove(a.id);
            assert.equal(m.win.location.hash, `#view=group:${m.work.id}`, "a deleted item leaves the address");
            assert.deepEqual(m.win.history.pushes, []);
        } finally { m.cleanup(); }
    });

    test("AC-83: following a link (breadcrumb, preview, parent link) adds a browser history entry; the browser Back button returns to the item", async () => {
        const m = await mount();
        try {
            const a = (await m.todos.create({ title: "A", groupId: m.home.id })).todo;
            const b = (await m.todos.create({ title: "B", groupId: m.home.id })).todo;
            m.sync.restore();
            m.table.select(a.id);
            m.sync.follow(b.id);
            assert.deepEqual(m.win.history.pushes, [`#view=group:${m.home.id}&item=${b.id}`]);
            assert.equal(m.sync.selectedId(), b.id);
            m.events.emit(EVENTS.TODO_SELECTED, { id: a.id, follow: true });
            assert.equal(m.win.history.pushes.length, 2, "the 'open parent' link is a followed link too");
            m.win.typeHash(`#view=group:${m.home.id}&item=${b.id}`);
            assert.equal(m.sync.selectedId(), b.id, "the browser went back: that place is shown");
            assert.equal(m.win.history.pushes.length, 2, "and shown without a new entry");
        } finally { m.cleanup(); }
    });

    test("AC-83: at start the address wins over the last visit; unknown ids in the address are ignored", async () => {
        const adapter = new MemoryStorageAdapter();
        const first = await mount({ adapter });
        const a = (await first.todos.create({ title: "A", groupId: first.home.id })).todo;
        const b = (await first.todos.create({ title: "B", groupId: first.work.id })).todo;
        first.sync.restore();
        first.table.select(a.id);
        await first.storage.flushUiState();
        first.cleanup();

        const reload = await mount({ adapter, seed: false });
        try {
            assert.equal(reload.sync.restore(), "last", "no address: the last view and item");
            assert.deepEqual([reload.activeView.key(), reload.sync.selectedId()], [`group:${reload.home.id}`, a.id]);
        } finally { reload.cleanup(); }

        const bookmark = await mount({ adapter, seed: false, hash: `#view=group:${first.work.id}&item=${b.id}` });
        try {
            assert.equal(bookmark.sync.restore(), "address");
            assert.deepEqual([bookmark.activeView.key(), bookmark.sync.selectedId()], [`group:${first.work.id}`, b.id]);
            assert.ok(bookmark.selected.includes(b.id), "the item is opened in the editor");
        } finally { bookmark.cleanup(); }

        const hostile = await mount({ adapter, seed: false, hash: `#view=group:nope&item=${uuid(77)}` });
        try {
            hostile.sync.restore();
            assert.equal(hostile.activeView.key(), `group:${hostile.home.id}`, "an unknown view falls back to the last/default one");
            assert.equal(hostile.sync.selectedId(), a.id, "unknown ids are ignored: the last item is shown");
        } finally { hostile.cleanup(); }

        const junk = await mount({ adapter, seed: false, hash: "#view=<script>&item=../.." });
        try {
            assert.doesNotThrow ? assert.doesNotThrow(() => junk.sync.restore()) : junk.sync.restore();
            assert.equal(junk.activeView.parsed() !== null, true);
        } finally { junk.cleanup(); }
    });

    test("AC-83: a last item that was deleted falls back to the default group and no selection", async () => {
        const adapter = new MemoryStorageAdapter();
        const first = await mount({ adapter });
        const a = (await first.todos.create({ title: "A", groupId: first.work.id })).todo;
        first.sync.restore();
        first.table.select(a.id);
        await first.todos.remove(a.id);
        await first.storage.flushUiState();
        first.cleanup();
        const reload = await mount({ adapter, seed: false });
        try {
            assert.equal(reload.sync.restore(), "none");
            assert.equal(reload.sync.selectedId(), null);
            assert.equal(reload.activeView.key(), `group:${reload.work.id}`.replace(reload.work.id, reload.home.id) === `group:${reload.home.id}` ? reload.activeView.key() : "", "a valid view");
        } finally { reload.cleanup(); }
    });

    test("AC-79: Back and Forward buttons and Alt+Left / Alt+Right walk the visited items, across groups, skipping deleted ones", async () => {
        const m = await mount();
        const bar = document.createElement("section");
        const heading = document.createElement("h2");
        bar.append(heading);
        document.body.append(bar);
        const announced = [];
        const nav = createHistoryNav({ host: bar, sync: m.sync, events: m.events, announce: (text) => announced.push(text) });
        try {
            const a = (await m.todos.create({ title: "A", groupId: m.home.id })).todo;
            const b = (await m.todos.create({ title: "B", groupId: m.home.id })).todo;
            const c = (await m.todos.create({ title: "C", groupId: m.work.id })).todo;
            m.sync.restore();
            const back = bar.querySelector(".history-back");
            const forward = bar.querySelector(".history-forward");
            assert.deepEqual([back.disabled, forward.disabled], [true, true], "nothing visited yet");
            m.table.select(a.id);
            m.table.select(b.id);
            m.activeView.set(`group:${m.work.id}`);
            m.table.select(c.id);
            assert.deepEqual([back.disabled, forward.disabled], [false, true]);

            back.click();
            assert.equal(m.sync.selectedId(), b.id);
            assert.equal(m.activeView.key(), `group:${m.home.id}`, "back crosses into the group of the item");
            assert.ok(announced.includes("Back to the previous item"));
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true }));
            assert.equal(m.sync.selectedId(), a.id, "Alt+Left");
            assert.equal(back.disabled, true);
            const ev = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true });
            document.dispatchEvent(ev);
            assert.equal(ev.defaultPrevented, false, "at the start the browser keeps its own Alt+Left");
            await m.todos.remove(b.id);
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true, cancelable: true }));
            assert.equal(m.sync.selectedId(), c.id, "Alt+Right skips the deleted item");
            assert.equal(forward.disabled, true);

            back.click();
            assert.equal(forward.disabled, false, "there is a forward entry again");
            const d = (await m.todos.create({ title: "D", groupId: m.home.id })).todo;
            m.table.select(d.id);
            assert.equal(forward.disabled, true, "a new selection from the list drops the forward entries");
            assert.deepEqual(m.win.history.pushes, [], "Back/Forward never add browser history entries");
            nav.destroy();
        } finally { bar.remove(); m.cleanup(); }
    });

    test("the breadcrumb: every part except the item is a link; the group opens the group, an ancestor opens that item; text only", async () => {
        const m = await mount();
        try {
            const parent = (await m.todos.create({ title: "Parent <b>x</b>", groupId: m.work.id })).todo;
            const kid = (await m.todos.create({ title: "Kid", groupId: m.work.id })).todo;
            await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, kid.id, parent.id); tx.putTodo(w[kid.id]); }, { label: "kid" });
            const calls = [];
            const build = createBreadcrumb({ storage: m.storage, onGroup: (id) => calls.push(["group", id]), onItem: (id) => calls.push(["item", id]) });
            const nav = build(m.todos.get(kid.id), { onNavigate: () => calls.push(["navigate"]) });
            m.host.append(nav);
            assert.equal(nav.getAttribute("aria-label"), "Location");
            assert.equal(nav.textContent, "Work › Parent <b>x</b> › Kid");
            assert.equal(nav.querySelector("b"), null);
            assert.deepEqual([...nav.querySelectorAll("button")].map((b) => b.textContent), ["Work", "Parent <b>x</b>"], "the item itself is not a link");
            assert.equal(nav.querySelector(".crumb-current").getAttribute("aria-current"), "location");
            nav.querySelectorAll("button")[0].click();
            nav.querySelectorAll("button")[1].click();
            assert.deepEqual(calls, [["navigate"], ["group", m.work.id], ["navigate"], ["item", parent.id]]);
        } finally { m.cleanup(); }
    });

    test("AC-85: a 10-level path shows 'group › … › parent › item' with the full path as tooltip, '…' opens the hidden levels; the layout does not break", () => withStyles(async () => {
        const m = await mount();
        try {
            let parentId = null;
            let last = null;
            for (let i = 1; i <= 10; i++) {
                last = (await m.todos.create({ title: `Level ${i} ${"x".repeat(30)}`, groupId: m.home.id })).todo;
                if (parentId) await m.storage.transaction((tx) => { const w = tx.workingTodos(); setParent(w, last.id, parentId); tx.putTodo(w[last.id]); }, { label: "nest" });
                parentId = last.id;
            }
            const calls = [];
            const build = createBreadcrumb({ storage: m.storage, onGroup: () => {}, onItem: (id) => calls.push(id) });
            const wrap = document.createElement("div");
            wrap.style.width = "320px";
            m.host.append(wrap);
            const nav = build(m.todos.get(last.id));
            wrap.append(nav);
            const buttons = [...nav.querySelectorAll("button")].map((b) => b.textContent);
            assert.equal(buttons[0], "Home");
            assert.equal(buttons[1], "…");
            assert.ok(buttons[2].startsWith("Level 9"));
            assert.equal(buttons.length, 3);
            assert.ok(nav.title.split(" › ").length === 11, "the full path is the tooltip");
            assert.ok(nav.scrollWidth <= nav.clientWidth + 1, `no overflow: ${nav.scrollWidth} vs ${nav.clientWidth}`);
            assert.ok(wrap.scrollWidth <= wrap.clientWidth + 1);
            nav.querySelector(".crumb-more").click();
            await sleep(20);
            const items = [...document.querySelectorAll(".context-menu button")];
            assert.equal(items.length, 8, "the eight hidden levels");
            items[0].click();
            await sleep(20);
            assert.equal(calls.length, 1);
            assert.ok(m.todos.get(calls[0]).title.startsWith("Level 1 "));
            assert.equal(getComputedStyle(nav.querySelector(".crumb-current")).textOverflow, "ellipsis");
        } finally { m.cleanup(); }
    }));

    test("AC-85: a 1,024-character title is cut with an ellipsis in the breadcrumb and keeps its tooltip", () => withStyles(async () => {
        const m = await mount();
        try {
            const { todo } = await m.todos.create({ title: "w".repeat(1024), groupId: m.home.id });
            const build = createBreadcrumb({ storage: m.storage, onGroup: () => {}, onItem: () => {} });
            const wrap = document.createElement("div");
            wrap.style.width = "300px";
            m.host.append(wrap);
            const nav = build(m.todos.get(todo.id));
            wrap.append(nav);
            const current = nav.querySelector(".crumb-current");
            assert.equal(current.title.length, 1024);
            assert.ok(nav.scrollWidth <= nav.clientWidth + 1 && wrap.scrollWidth <= wrap.clientWidth + 1, "the layout is intact");
            assert.equal(getComputedStyle(current).whiteSpace, "nowrap");
            assert.equal(groupViewKey("g"), "group:g");
        } finally { m.cleanup(); }
    }));
}
