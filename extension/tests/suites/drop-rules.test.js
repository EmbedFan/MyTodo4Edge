// The rules of drag and drop (features 6.1, 6.5, 6.7): what a drop would do and why it is refused. Pure, so Node and Edge. AC-12, AC-25, AC-92.
import { assert, suite, test } from "../lib/harness.js";
import { OPS, evaluateDrop, relationChoices } from "../../app/core/drop-rules.js";
import { placeBefore } from "../../app/core/sort-order.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("DropRules");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mk = (n, fields = {}) => createTodo({ groupId: "g1", title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: `2026-11-01T10:${String(n % 60).padStart(2, "0")}:00.000Z` });
const world = (...items) => ({ todos: Object.fromEntries(items.map((x) => [x.id, x])), groups: { g1: { id: "g1", sortOrder: 1 }, g2: { id: "g2", sortOrder: 2 } }, canReorder: true });
const item = (n) => ({ type: "item", id: uuid(n) });

test("sort positions: the midpoint between neighbours, the end, the start; only the placed item is written", () => {
    const siblings = [{ id: "a", sortOrder: 1024 }, { id: "b", sortOrder: 2048 }, { id: "c", sortOrder: 3072 }];
    assert.deepEqual(placeBefore(siblings, "b"), { order: 1536, renumber: null });
    assert.deepEqual(placeBefore(siblings, "a"), { order: 512, renumber: null }, "before the first one: half of its position");
    assert.deepEqual(placeBefore(siblings, null), { order: 4096, renumber: null }, "at the end: one step after the last");
    assert.deepEqual(placeBefore([], null), { order: 1024, renumber: null });
    assert.deepEqual(placeBefore(siblings, "gone"), { order: 4096, renumber: null }, "an unknown neighbour means the end");
});

test("sort positions: no integer gap left -> the siblings are renumbered with step 1024 and the placed item takes its slot", () => {
    const tight = [{ id: "a", sortOrder: 10 }, { id: "b", sortOrder: 11 }, { id: "c", sortOrder: 12 }];
    const result = placeBefore(tight, "b");
    assert.equal(result.order, 2048, "second slot");
    assert.deepEqual([...result.renumber.entries()], [["a", 1024], ["b", 3072], ["c", 4096]]);
    const first = placeBefore([{ id: "a", sortOrder: 1 }, { id: "b", sortOrder: 2 }], "a");
    assert.equal(first.order, 1024);
    assert.deepEqual([...first.renumber.entries()], [["a", 2048], ["b", 3072]], "no room before position 1");
    const same = placeBefore([{ id: "a", sortOrder: 1024 }, { id: "b", sortOrder: 2048 }], null);
    assert.equal(same.renumber, null);
});

test("AC-23: dropping an item on a group moves it (with its subtree); a lone subitem is refused 'subitemMove'; the same group and virtual views are refused", () => {
    const root = mk(1);
    const kid = mk(2, { parentId: root.id });
    const ctx = world(root, kid, mk(3));
    assert.deepEqual(evaluateDrop(item(1), { kind: "group", groupId: "g2" }, ctx), { ok: true, op: OPS.MOVE_GROUP, groupId: "g2" });
    assert.deepEqual(evaluateDrop(item(2), { kind: "group", groupId: "g2" }, ctx), { ok: false, reason: "subitemMove" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "group", groupId: "g1" }, ctx), { ok: false, reason: "sameGroup" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "virtual" }, ctx), { ok: false, reason: "virtualTarget" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "group", groupId: "nope" }, ctx), { ok: false, reason: "notFound" });
});

test("AC-24 / AC-25: a drop on the middle of an item offers the menu with the two choices; each carries its own refusal", () => {
    const a = mk(1);
    const b = mk(2);
    const other = mk(3, { groupId: "g2" });
    const ctx = world(a, b, other);
    const result = evaluateDrop(item(1), { kind: "item", id: uuid(2), zone: "middle" }, ctx);
    assert.equal(result.ok, true);
    assert.equal(result.op, OPS.MENU);
    assert.deepEqual(result.choices, { subitem: { ok: true }, link: { ok: true } });
    const across = evaluateDrop(item(1), { kind: "item", id: uuid(3), zone: "middle" }, ctx);
    assert.deepEqual([across.ok, across.choices.subitem, across.choices.link], [true, { ok: false, reason: "differentGroup" }, { ok: true }], "another group: linking is still possible");
});

test("AC-12: dropping an item on its own descendant, or on itself, is refused; a cycle leaves 'link' as the only choice", () => {
    const parent = mk(1);
    const kid = mk(2, { parentId: parent.id });
    const ctx = world(parent, kid);
    const cycle = evaluateDrop(item(1), { kind: "item", id: uuid(2), zone: "middle" }, ctx);
    assert.deepEqual([cycle.ok, cycle.choices.subitem.reason, cycle.choices.link.ok], [true, "cycle", true]);
    assert.deepEqual(evaluateDrop(item(1), { kind: "item", id: uuid(1), zone: "middle" }, ctx), { ok: false, reason: "self" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "editor-subitems", itemId: uuid(2) }, ctx), { ok: false, reason: "cycle" }, "the editor zone has no menu: refused with the reason");
    assert.deepEqual(evaluateDrop(item(1), { kind: "editor-subitems", itemId: uuid(1) }, ctx), { ok: false, reason: "self" });
});

test("AC-25: already linked / already a subitem / depth above 10 are refused with their reasons", () => {
    const a = { ...mk(1), linkedItemIds: [uuid(2)] };
    const b = { ...mk(2), linkedItemIds: [uuid(1)] };
    const ctx = world(a, b);
    const both = evaluateDrop(item(1), { kind: "item", id: uuid(2), zone: "middle" }, ctx);
    assert.deepEqual([both.choices.link.reason, both.choices.subitem.ok], ["duplicateLink", true]);
    assert.deepEqual(evaluateDrop(item(1), { kind: "editor-links", itemId: uuid(2) }, ctx), { ok: false, reason: "duplicateLink" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "editor-links", itemId: uuid(1) }, ctx), { ok: false, reason: "selfLink" });

    const chain = Array.from({ length: 10 }, (_, i) => mk(i + 10, { parentId: i === 0 ? null : uuid(i + 9) }));
    const loose = mk(1);
    const deep = world(loose, ...chain);
    assert.deepEqual(evaluateDrop(item(1), { kind: "editor-subitems", itemId: uuid(19) }, deep), { ok: false, reason: "tooDeep" });
    const onlyLink = evaluateDrop(item(1), { kind: "item", id: uuid(19), zone: "middle" }, deep);
    assert.deepEqual([onlyLink.ok, onlyLink.choices.subitem.reason, onlyLink.choices.link.ok], [true, "tooDeep", true]);
    const kid = mk(2, { parentId: uuid(1) });
    const refusedBoth = evaluateDrop(item(2), { kind: "item", id: uuid(1), zone: "middle" }, world(loose, kid));
    assert.equal(refusedBoth.ok, true, "already a subitem, but linking is possible");
    assert.equal(refusedBoth.choices.subitem.reason, "alreadyChild");
});

test("relationChoices answers both questions for the menu and the panel rows", () => {
    const a = mk(1);
    const b = mk(2);
    const { todos } = world(a, b);
    assert.deepEqual(relationChoices(todos, uuid(1), uuid(2)), { subitem: { ok: true }, link: { ok: true } });
    assert.deepEqual(relationChoices(todos, uuid(1), uuid(1)), { subitem: { ok: false, reason: "self" }, link: { ok: false, reason: "selfLink" } });
    assert.deepEqual(relationChoices(todos, uuid(1), uuid(99)).subitem, { ok: false, reason: "notFound" });
});

test("AC-92 / feature 6.5: the edges of an item reorder (top: before it, bottom: before the next one), only where an order exists", () => {
    const ctx = world(mk(1), mk(2), mk(3));
    assert.deepEqual(evaluateDrop(item(3), { kind: "item", id: uuid(1), zone: "top" }, ctx), { ok: true, op: OPS.REORDER, parentId: null, beforeId: uuid(1), zone: "top" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "item", id: uuid(3), zone: "bottom" }, ctx), { ok: true, op: OPS.REORDER, parentId: null, beforeId: null, zone: "bottom" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "item", id: uuid(2), zone: "bottom" }, ctx), { ok: true, op: OPS.REORDER, parentId: null, beforeId: uuid(3), zone: "bottom" });
    assert.deepEqual(evaluateDrop(item(2), { kind: "item", id: uuid(1), zone: "bottom" }, ctx), { ok: false, reason: "samePlace" }, "directly behind it already");
    assert.deepEqual(evaluateDrop(item(2), { kind: "item", id: uuid(2), zone: "top" }, ctx), { ok: false, reason: "samePlace" });
    assert.deepEqual(evaluateDrop(item(1), { kind: "item", id: uuid(2), zone: "top" }, ctx), { ok: false, reason: "samePlace" }, "the position is the same");
    const noOrder = { ...ctx, canReorder: false };
    const asMiddle = evaluateDrop(item(3), { kind: "item", id: uuid(1), zone: "top" }, noOrder);
    assert.equal(asMiddle.op, OPS.MENU, "without an order an edge acts like the middle");
    const otherGroup = world(mk(1), mk(2, { groupId: "g2" }));
    assert.deepEqual(evaluateDrop(item(1), { kind: "item", id: uuid(2), zone: "top" }, otherGroup), { ok: false, reason: "reorderOtherGroup" });
});

test("AC-92: the children area of an expanded parent reorders and reparents at once; cycles and depth are refused; no manual order refuses", () => {
    const parent = mk(1);
    const k1 = mk(2, { parentId: parent.id });
    const k2 = mk(3, { parentId: parent.id });
    const loose = mk(4);
    const ctx = world(parent, k1, k2, loose);
    assert.deepEqual(evaluateDrop(item(4), { kind: "children", parentId: uuid(1), beforeId: uuid(3) }, ctx), { ok: true, op: OPS.REORDER_PARENT, parentId: uuid(1), beforeId: uuid(3), zone: null });
    assert.deepEqual(evaluateDrop(item(4), { kind: "children", parentId: uuid(1), beforeId: null }, ctx).op, OPS.REORDER_PARENT);
    assert.deepEqual(evaluateDrop(item(3), { kind: "children", parentId: uuid(1), beforeId: uuid(2) }, ctx).op, OPS.REORDER, "inside the same parent it only reorders");
    assert.deepEqual(evaluateDrop(item(1), { kind: "children", parentId: uuid(2), beforeId: null }, ctx), { ok: false, reason: "cycle" });
    assert.deepEqual(evaluateDrop(item(4), { kind: "children", parentId: uuid(1), beforeId: null }, { ...ctx, canReorder: false }), { ok: false, reason: "reorderNotAllowed" });
    assert.deepEqual(evaluateDrop(item(2), { kind: "item", id: uuid(4), zone: "top" }, ctx).op, OPS.REORDER_PARENT, "a subitem dropped at the edge of a root item becomes a root item at that place");
});

test("AC-23 (groups): a group can be dropped between groups; the same place, virtual views and items as targets are refused", () => {
    const ctx = { todos: {}, groups: { a: { id: "a", sortOrder: 1 }, b: { id: "b", sortOrder: 2 }, c: { id: "c", sortOrder: 3 } }, canReorder: true };
    assert.deepEqual(evaluateDrop({ type: "group", id: "c" }, { kind: "group-order", beforeId: "a" }, ctx), { ok: true, op: OPS.REORDER_GROUPS, beforeId: "a" });
    assert.deepEqual(evaluateDrop({ type: "group", id: "a" }, { kind: "group-order", beforeId: null }, ctx), { ok: true, op: OPS.REORDER_GROUPS, beforeId: null });
    assert.deepEqual(evaluateDrop({ type: "group", id: "b" }, { kind: "group-order", beforeId: "c" }, ctx), { ok: false, reason: "samePlace" });
    assert.deepEqual(evaluateDrop({ type: "group", id: "b" }, { kind: "group-order", beforeId: "b" }, ctx), { ok: false, reason: "samePlace" });
    assert.deepEqual(evaluateDrop({ type: "group", id: "b" }, { kind: "virtual" }, ctx), { ok: false, reason: "virtualTarget" });
    assert.deepEqual(evaluateDrop({ type: "group", id: "b" }, { kind: "item", id: "x", zone: "middle" }, ctx), { ok: false, reason: "groupOnly" });
    assert.deepEqual(evaluateDrop({ type: "group", id: "zzz" }, { kind: "group-order", beforeId: null }, ctx), { ok: false, reason: "notFound" });
});
