// The reasons of a refused drop (feature 6.7): AC-12 and AC-25. Every refusal has a sentence in messages.json, shown near the pointer and
// announced; the reasons come from the rules and the managers (Node, from the files).
import { assert, isBrowser, suite, test } from "../lib/harness.js";
import { evaluateDrop } from "../../app/core/drop-rules.js";
import { REASONS } from "../../app/core/relationship-rules.js";
import { REASON_KEYS, reasonText } from "../../app/components/drag-drop.js";
import { createTodo } from "../../app/models/todo-model.js";

suite("DropReasons");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mk = (n, fields = {}) => createTodo({ groupId: "g1", title: `Item ${n}`, sortOrder: n * 1024, ...fields }, { id: uuid(n), now: "2026-11-01T10:00:00.000Z" });
const world = (items, canReorder = true) => ({ todos: Object.fromEntries(items.map((x) => [x.id, x])), groups: { g1: { id: "g1", sortOrder: 1 }, g2: { id: "g2", sortOrder: 2 } }, canReorder });
const item = (n) => ({ type: "item", id: uuid(n) });

test("AC-12 / AC-25: every refusal listed in the feature has its own sentence", () => {
    const parent = mk(1);
    const kid = mk(2, { parentId: parent.id });
    const stranger = mk(3, { groupId: "g2" });
    const linkedA = { ...mk(4), linkedItemIds: [uuid(5)] };
    const linkedB = { ...mk(5), linkedItemIds: [uuid(4)] };
    const chain = Array.from({ length: 10 }, (_, i) => mk(i + 10, { parentId: i === 0 ? null : uuid(i + 9) }));
    const ctx = world([parent, kid, stranger, linkedA, linkedB, mk(6), ...chain]);
    const cases = {
        "cycle": evaluateDrop(item(1), { kind: "editor-subitems", itemId: uuid(2) }, ctx),
        "tooDeep": evaluateDrop(item(6), { kind: "editor-subitems", itemId: uuid(19) }, ctx),
        "differentGroup": evaluateDrop(item(3), { kind: "editor-subitems", itemId: uuid(1) }, ctx),
        "duplicateLink": evaluateDrop(item(4), { kind: "editor-links", itemId: uuid(5) }, ctx),
        "subitemMove": evaluateDrop(item(2), { kind: "group", groupId: "g2" }, ctx),
        "virtualTarget": evaluateDrop(item(6), { kind: "virtual" }, ctx),
        "reorderNotAllowed": evaluateDrop(item(6), { kind: "children", parentId: uuid(1), beforeId: null }, { ...ctx, canReorder: false }),
        "sameGroup": evaluateDrop(item(1), { kind: "group", groupId: "g1" }, ctx),
        "samePlace": evaluateDrop(item(1), { kind: "item", id: uuid(1), zone: "top" }, ctx),
        "self": evaluateDrop(item(1), { kind: "editor-subitems", itemId: uuid(1) }, ctx),
        "selfLink": evaluateDrop(item(1), { kind: "editor-links", itemId: uuid(1) }, ctx),
        "alreadyChild": evaluateDrop(item(2), { kind: "editor-subitems", itemId: uuid(1) }, ctx),
        "reorderOtherGroup": evaluateDrop(item(1), { kind: "item", id: uuid(3), zone: "top" }, ctx),
        "groupOnly": evaluateDrop({ type: "group", id: "g1" }, { kind: "item", id: uuid(1), zone: "middle" }, ctx)
    };
    const sentences = new Set();
    for (const [expected, verdict] of Object.entries(cases)) {
        assert.deepEqual([verdict.ok, verdict.reason], [false, expected], expected);
        const text = reasonText(expected);
        assert.ok(text.length > 8 && !text.includes("undefined") && text !== reasonText("martian"), `${expected}: ${text}`);
        sentences.add(text);
    }
    assert.ok(sentences.size >= 12, "the sentences differ from each other");
});

test("the reasons come from the managers' refusal codes: every code of the relationship rules has a drop sentence", () => {
    for (const code of Object.values(REASONS)) assert.ok(REASON_KEYS[code], `a sentence for ${code}`);
});

test("every drop-reason key exists in messages.json (the strings are localizable)", async () => {
    const url = new URL("../../_locales/en/messages.json", import.meta.url);
    const messages = isBrowser ? await (await fetch(url)).json() : JSON.parse((await import("node:fs")).readFileSync(url, "utf8"));
    for (const key of Object.values(REASON_KEYS)) assert.ok(messages[key]?.message, key);
});

test("the sentences say what to do: the key ones", () => {
    assert.equal(reasonText("cycle"), "An item cannot be placed under one of its own subitems.");
    assert.equal(reasonText("tooDeep"), "The hierarchy can be at most 10 levels deep.");
    assert.equal(reasonText("differentGroup"), "A parent and its subitems must be in the same group.");
    assert.equal(reasonText("duplicateLink"), "These items are already linked.");
    assert.equal(reasonText("subitemMove"), "A subitem cannot be moved to another group on its own. Detach it first.");
    assert.equal(reasonText("virtualTarget"), "Drop on a group to move the item");
    assert.equal(reasonText("reorderNotAllowed"), "Reordering needs manual order inside one group");
});
