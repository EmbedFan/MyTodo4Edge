// core/relationship-rules.js: parent/child, groups, links, Done cascade, delete, consistency.
import { assert, messages, suite, test } from "../lib/harness.js";
import {
    REASONS, CHILD_MODES, addLink, ancestorsOf, checkMoveToGroup, checkParent, checkStateChange, childrenOf, clearStaleMarkers,
    deleteItem, depthOf, descendantsOf, detach, findProblems, moveSubtreeToGroup, reasonMessageKey, removeLink, scrubReferences,
    setParent, setState, subtreeHeight
} from "../../app/core/relationship-rules.js";

suite("Relationship rules");

const NOW = "2026-11-24T10:00:00.000Z";
const LATER = "2026-11-24T11:00:00.000Z";

function todo(id, { parent = null, group = "g1", state = "new", links = [] } = {}) {
    return {
        id, title: id, createdAt: NOW, modifiedAt: NOW, doneAt: state === "done" ? NOW : null,
        closedByParentId: null, stateBeforeClose: null, comments: "", priority: 0, color: null, urls: [],
        linkedItemIds: [...links], parentId: parent, groupId: group, state, sortOrder: 1024
    };
}
const world = (...items) => Object.fromEntries(items.map((t) => [t.id, t]));
const snapshot = (todos) => structuredClone(todos);
const ids = (set) => [...set].sort();
function refused(result, reason, todos, before) {
    assert.equal(result.ok, false, "should be refused");
    assert.equal(result.reason, reason);
    assert.deepEqual(todos, before, "a refused change must leave the data untouched");
}

test("queries", () => {
    //  a
    //  ├─ b
    //  │  └─ d
    //  └─ c
    const w = world(todo("a"), todo("b", { parent: "a" }), todo("c", { parent: "a" }), todo("d", { parent: "b" }), todo("x"));
    assert.deepEqual(childrenOf(w, "a").sort(), ["b", "c"]);
    assert.deepEqual(descendantsOf(w, "a").sort(), ["b", "c", "d"]);
    assert.deepEqual(descendantsOf(w, "x"), []);
    assert.equal(subtreeHeight(w, "a"), 3);
    assert.equal(subtreeHeight(w, "c"), 1);
    assert.deepEqual(ancestorsOf(w, "d"), ["b", "a"]);
    assert.deepEqual(ancestorsOf(w, "a"), []);
    assert.equal(depthOf(w, "a"), 1);
    assert.equal(depthOf(w, "d"), 3);
    assert.deepEqual(ancestorsOf(w, "missing"), []);
    // damaged data must not loop forever
    const cyc = world(todo("p", { parent: "q" }), todo("q", { parent: "p" }));
    assert.deepEqual(descendantsOf(cyc, "p"), ["q"]);
    assert.equal(subtreeHeight(cyc, "p"), 2);
    assert.deepEqual(ancestorsOf(cyc, "p"), ["q"]);
    assert.deepEqual(findProblems(cyc).map((p) => p.code).sort(), ["parentCycle", "parentCycle"]);
    // ids that look like Object.prototype members are not items
    assert.equal(checkParent(w, "a", "constructor").reason, REASONS.NOT_FOUND);
    assert.equal(checkParent(w, "__proto__", "a").reason, REASONS.NOT_FOUND);
});

test("AC-12: self and cycles", () => {
    const w = world(todo("a"), todo("b", { parent: "a" }), todo("c", { parent: "b" }), todo("x"));
    const before = snapshot(w);
    refused(setParent(w, "a", "a"), REASONS.SELF, w, before);
    refused(setParent(w, "a", "b"), REASONS.CYCLE, w, before);   // under its child
    refused(setParent(w, "a", "c"), REASONS.CYCLE, w, before);   // under its grandchild
    refused(setParent(w, "b", "c"), REASONS.CYCLE, w, before);
    refused(setParent(w, "a", "zzz"), REASONS.NOT_FOUND, w, before);
    refused(setParent(w, "zzz", "a"), REASONS.NOT_FOUND, w, before);
    assert.equal(setParent(w, "x", "c").ok, true);                // unrelated item may go anywhere in the tree
    assert.equal(w.x.parentId, "c");
    assert.deepEqual(findProblems(w), []);
});

test("same group", () => {
    const w = world(todo("a"), todo("b", { group: "g2" }));
    const before = snapshot(w);
    refused(setParent(w, "b", "a"), REASONS.DIFFERENT_GROUP, w, before);
    refused(setParent(w, "a", "b"), REASONS.DIFFERENT_GROUP, w, before);
});

test("AC-40: depth 10, counting the moved subtree", () => {
    const chain = (n, prefix = "n") => {
        const items = [];
        for (let i = 1; i <= n; i++) items.push(todo(`${prefix}${i}`, { parent: i === 1 ? null : `${prefix}${i - 1}` }));
        return items;
    };
    const w = world(...chain(10), todo("leaf"), ...chain(3, "s"));
    assert.equal(depthOf(w, "n10"), 10);
    assert.deepEqual(findProblems(w), []);
    const before = snapshot(w);
    refused(setParent(w, "leaf", "n10"), REASONS.TOO_DEEP, w, before);           // would be level 11
    assert.equal(setParent(w, "leaf", "n9").ok, true);                            // level 10 is fine
    // subtree s1 > s2 > s3 has height 3: it may go under level 7 (3 + 7 = 10) but not under level 8
    const before2 = snapshot(w);
    refused(setParent(w, "s1", "n8"), REASONS.TOO_DEEP, w, before2);
    assert.equal(setParent(w, "s1", "n7").ok, true);
    assert.equal(depthOf(w, "s3"), 10);
    assert.deepEqual(findProblems(w), []);
    // the same limit is a problem when it shows up in stored data
    w.s1.parentId = "n9";
    assert.deepEqual(findProblems(w).map((p) => p.code), ["tooDeep", "tooDeep"]);   // s1 is level 10 (fine), s2 and s3 are 11 and 12
});

test("detach and markers", () => {
    const w = world(todo("a"), todo("b", { parent: "a" }), todo("x"));
    assert.deepEqual(ids(detach(w, "b").changed), ["b"]);
    assert.equal(w.b.parentId, null);
    assert.equal(detach(w, "b").changed.size, 0);                  // already a root: nothing changes
    assert.equal(setParent(w, "b", null).ok, true);
});

test("AC-47: groups", () => {
    const w = world(todo("a"), todo("b", { parent: "a" }), todo("c", { parent: "b" }), todo("x"));
    const before = snapshot(w);
    refused(moveSubtreeToGroup(w, "b", "g2"), REASONS.SUBITEM_MOVE, w, before);
    refused(moveSubtreeToGroup(w, "c", "g2"), REASONS.SUBITEM_MOVE, w, before);
    assert.equal(checkMoveToGroup(w, "c").reason, REASONS.SUBITEM_MOVE);
    assert.equal(checkMoveToGroup(w, "a").ok, true);
    const r = moveSubtreeToGroup(w, "a", "g2");
    assert.equal(r.ok, true);
    assert.deepEqual(ids(r.changed), ["a", "b", "c"]);
    assert.deepEqual(["a", "b", "c", "x"].map((id) => w[id].groupId), ["g2", "g2", "g2", "g1"]);
    assert.deepEqual(findProblems(w), []);
    assert.equal(moveSubtreeToGroup(w, "a", "g2").changed.size, 0);
    // a subitem whose parent was lost may move (it is effectively a root)
    const damaged = world(todo("o", { parent: "gone" }));
    assert.equal(moveSubtreeToGroup(damaged, "o", "g2").ok, true);
    // detaching first makes the move possible
    detach(w, "b");
    assert.equal(moveSubtreeToGroup(w, "b", "g1").ok, true);
    assert.deepEqual(["b", "c"].map((id) => w[id].groupId), ["g1", "g1"]);
});

test("links", () => {
    const w = world(todo("a"), todo("b"), todo("c", { group: "g2" }));
    assert.equal(addLink(w, "a", "a").reason, REASONS.SELF_LINK);
    assert.equal(addLink(w, "a", "zzz").reason, REASONS.NOT_FOUND);
    const r = addLink(w, "a", "c");                                      // links may cross groups
    assert.equal(r.ok, true);
    assert.deepEqual(ids(r.changed), ["a", "c"]);
    assert.deepEqual([w.a.linkedItemIds, w.c.linkedItemIds], [["c"], ["a"]]);
    const before = snapshot(w);
    refused(addLink(w, "a", "c"), REASONS.DUPLICATE_LINK, w, before);
    refused(addLink(w, "c", "a"), REASONS.DUPLICATE_LINK, w, before);
    // a one-sided link is completed instead of refused
    w.b.linkedItemIds.push("a");
    assert.equal(addLink(w, "a", "b").ok, true);
    assert.deepEqual([w.a.linkedItemIds, w.b.linkedItemIds], [["c", "b"], ["a"]]);
    assert.deepEqual(findProblems(w), []);
    // remove updates both sides
    assert.equal(removeLink(w, "c", "a").ok, true);
    assert.deepEqual([w.a.linkedItemIds, w.c.linkedItemIds], [["b"], []]);
    const before2 = snapshot(w);
    refused(removeLink(w, "a", "c"), REASONS.NOT_LINKED, w, before2);
    // scrub
    addLink(w, "b", "c");
    const changed = scrubReferences(w, ["b"]);
    assert.deepEqual(ids(changed), ["a", "c"]);
    assert.deepEqual([w.a.linkedItemIds, w.c.linkedItemIds], [[], []]);
    assert.equal(scrubReferences(w, ["nothing"]).size, 0);
});

test("Done cascade", () => {
    //  p (opened)
    //  ├─ c1 (new)
    //  ├─ c2 (done already)
    //  └─ c3 (opened)
    //     └─ g (new)
    const make = () => world(todo("p", { state: "opened" }), todo("c1", { parent: "p" }), todo("c2", { parent: "p", state: "done" }),
        todo("c3", { parent: "p", state: "opened" }), todo("g", { parent: "c3" }), todo("other"));
    const w = make();
    const r = setState(w, "p", "done", LATER);
    assert.equal(r.ok, true);
    assert.deepEqual(ids(r.changed), ["c1", "c3", "g", "p"]);             // c2 was already Done: untouched
    assert.deepEqual(["p", "c1", "c2", "c3", "g"].map((id) => w[id].state), ["done", "done", "done", "done", "done"]);
    assert.deepEqual(["p", "c1", "c2", "c3", "g"].map((id) => w[id].doneAt), [LATER, LATER, NOW, LATER, LATER]);
    assert.deepEqual(["c1", "c3", "g"].map((id) => w[id].closedByParentId), ["p", "p", "p"]);
    assert.deepEqual(["c1", "c3", "g"].map((id) => w[id].stateBeforeClose), ["new", "opened", "new"]);
    assert.equal(w.c2.closedByParentId, null);
    assert.equal(w.p.closedByParentId, null);
    assert.deepEqual(findProblems(w), []);

    // a cascaded child cannot be reopened while the parent stays Done
    const afterCascade = snapshot(w);
    refused(setState(w, "c1", "opened", LATER), REASONS.CLOSED_BY_PARENT, w, afterCascade);
    assert.equal(checkStateChange(w, "c1", "new").parentId, "p");
    assert.equal(checkStateChange(w, "c1", "done").ok, true);
    assert.equal(checkStateChange(w, "c2", "opened").ok, true);            // not cascaded: free
    assert.equal(setState(w, "c1", "done", LATER).changed.size, 0);        // same state: nothing to do

    // revert when the parent leaves Done (to any state)
    const r2 = setState(w, "p", "opened", "2026-11-24T12:00:00.000Z");
    assert.deepEqual(ids(r2.changed), ["c1", "c3", "g", "p"]);
    assert.deepEqual(["p", "c1", "c2", "c3", "g"].map((id) => w[id].state), ["opened", "new", "done", "opened", "new"]);
    assert.deepEqual(["p", "c1", "c3", "g"].map((id) => w[id].doneAt), [null, null, null, null]);
    assert.deepEqual(["c1", "c3", "g"].map((id) => [w[id].closedByParentId, w[id].stateBeforeClose]), [[null, null], [null, null], [null, null]]);
    assert.equal(w.c2.state, "done");                                      // was Done before: stays Done
    assert.deepEqual(findProblems(w), []);

    // leaving Done to New works the same
    const w2 = make();
    setState(w2, "p", "done", LATER);
    setState(w2, "p", "new", LATER);
    assert.deepEqual(["p", "c1", "c3", "g"].map((id) => w2[id].state), ["new", "new", "opened", "new"]);

    // detach clears the markers of the moved subtree; the child keeps Done
    const w3 = make();
    setState(w3, "p", "done", LATER);
    const d = detach(w3, "c3");
    assert.deepEqual(ids(d.changed), ["c3", "g"]);
    assert.deepEqual(["c3", "g"].map((id) => [w3[id].state, w3[id].closedByParentId, w3[id].stateBeforeClose]), [["done", null, null], ["done", null, null]]);
    assert.equal(w3.c1.closedByParentId, "p");
    assert.deepEqual(findProblems(w3), []);
    assert.equal(setState(w3, "c3", "opened", LATER).ok, true);            // free now
    setState(w3, "p", "opened", LATER);
    assert.equal(w3.c3.state, "opened");                                    // not touched by the parent any more

    // moving to another parent clears the markers too
    const w4 = make();
    setState(w4, "p", "done", LATER);
    assert.equal(setParent(w4, "c1", "other").ok, true);
    assert.deepEqual([w4.c1.state, w4.c1.closedByParentId, w4.c1.stateBeforeClose], ["done", null, null]);
    assert.deepEqual(findProblems(w4), []);

    // a subitem created or attached under a Done parent keeps its own state
    const w5 = world(todo("p", { state: "done" }), todo("n", { state: "new" }));
    assert.equal(setParent(w5, "n", "p").ok, true);
    assert.equal(w5.n.state, "new");
    assert.deepEqual(findProblems(w5), []);
    setState(w5, "p", "opened", LATER);
    assert.equal(w5.n.state, "new");

    // manual change of an item with stale markers clears them
    const w6 = world(todo("p", { state: "opened" }), todo("c", { parent: "p", state: "done" }));
    w6.c.closedByParentId = "p";
    w6.c.stateBeforeClose = "new";
    assert.deepEqual(findProblems(w6).map((p) => p.code), ["staleMarker"]);
    assert.equal(setState(w6, "c", "opened", LATER).ok, true);
    assert.deepEqual([w6.c.closedByParentId, w6.c.stateBeforeClose, w6.c.doneAt], [null, null, null]);

    assert.throws(() => setState(make(), "p", "waiting", LATER), TypeError);
    assert.equal(setState(make(), "nope", "done", LATER).reason, REASONS.NOT_FOUND);
});

test("delete", () => {
    //  p ── k1 ── k1a
    //   ├─ k2
    //   q (other root, same group)
    const make = () => world(todo("p", { links: ["q", "k1"] }), todo("k1", { parent: "p", links: ["p", "q"] }), todo("k1a", { parent: "k1" }),
        todo("k2", { parent: "p" }), todo("q", { links: ["p", "k1"] }), todo("z", { group: "g2" }));

    // detach
    const w = make();
    const r = deleteItem(w, "p", { children: CHILD_MODES.DETACH });
    assert.equal(r.ok, true);
    assert.deepEqual(r.removed, ["p"]);
    assert.deepEqual(ids(r.changed), ["k1", "k2", "q"]);
    assert.deepEqual(["k1", "k2", "k1a"].map((id) => w[id].parentId), [null, null, "k1"]);
    assert.deepEqual([w.q.linkedItemIds, w.k1.linkedItemIds], [["k1"], ["q"]]);   // links to p scrubbed
    assert.equal("p" in w, false);
    assert.deepEqual(findProblems(w), []);

    // reparent
    const w2 = make();
    const r2 = deleteItem(w2, "p", { children: CHILD_MODES.REPARENT, newParentId: "q" });
    assert.equal(r2.ok, true);
    assert.deepEqual(["k1", "k2"].map((id) => w2[id].parentId), ["q", "q"]);
    assert.deepEqual(findProblems(w2), []);
    // reparent to root
    const w2b = make();
    assert.equal(deleteItem(w2b, "p", { children: CHILD_MODES.REPARENT, newParentId: null }).ok, true);
    assert.deepEqual(["k1", "k2"].map((id) => w2b[id].parentId), [null, null]);

    // reparent refusals leave everything untouched
    const w3 = make();
    const before = snapshot(w3);
    assert.equal(deleteItem(w3, "p", { children: CHILD_MODES.REPARENT, newParentId: "k1a" }).reason, REASONS.INVALID_PARENT);
    assert.equal(deleteItem(w3, "p", { children: CHILD_MODES.REPARENT, newParentId: "p" }).reason, REASONS.INVALID_PARENT);
    assert.equal(deleteItem(w3, "p", { children: CHILD_MODES.REPARENT, newParentId: "z" }).reason, REASONS.DIFFERENT_GROUP);
    assert.equal(deleteItem(w3, "p", { children: CHILD_MODES.REPARENT, newParentId: "nope" }).reason, REASONS.NOT_FOUND);
    assert.deepEqual(w3, before);

    // reparent respects the depth limit (the whole subtree height counts)
    const deep = world(todo("del"), todo("kid", { parent: "del" }), todo("kid2", { parent: "kid" }));
    for (let i = 1; i <= 9; i++) deep[`c${i}`] = todo(`c${i}`, { parent: i === 1 ? null : `c${i - 1}` });
    const beforeDeep = snapshot(deep);
    const rd = deleteItem(deep, "del", { children: CHILD_MODES.REPARENT, newParentId: "c9" });   // c9 is level 9; kid + kid2 need 2 more
    assert.equal(rd.ok, false);
    assert.equal(rd.reason, REASONS.TOO_DEEP);
    assert.equal(rd.childId, "kid");
    assert.deepEqual(deep, beforeDeep);
    assert.equal(deleteItem(deep, "del", { children: CHILD_MODES.REPARENT, newParentId: "c8" }).ok, true);   // level 8 + 2 = 10
    assert.deepEqual(findProblems(deep), []);

    // delete descendants
    const w4 = make();
    const r4 = deleteItem(w4, "p", { children: CHILD_MODES.DELETE_DESCENDANTS });
    assert.equal(r4.ok, true);
    assert.deepEqual(r4.removed.sort(), ["k1", "k1a", "k2", "p"]);
    assert.deepEqual(Object.keys(w4).sort(), ["q", "z"]);
    assert.deepEqual(w4.q.linkedItemIds, []);
    assert.deepEqual(ids(r4.changed), ["q"]);
    assert.deepEqual(findProblems(w4), []);

    // a leaf, a missing item, a bad mode
    const w5 = make();
    assert.equal(deleteItem(w5, "k2").ok, true);
    assert.equal(deleteItem(w5, "k2").reason, REASONS.NOT_FOUND);
    assert.throws(() => deleteItem(w5, "p", { children: "explode" }), TypeError);

    // deleting a Done parent: the closed children keep Done but lose their markers
    const w6 = make();
    setState(w6, "p", "done", LATER);
    deleteItem(w6, "p", { children: CHILD_MODES.DETACH });
    assert.deepEqual(["k1", "k1a", "k2"].map((id) => [w6[id].state, w6[id].closedByParentId, w6[id].stateBeforeClose]),
        [["done", null, null], ["done", null, null], ["done", null, null]]);
    assert.deepEqual(findProblems(w6), []);
});

test("findProblems on damaged data", () => {
    const codes = (w) => findProblems(w).map((p) => p.code).sort();
    assert.deepEqual(codes(world(todo("a", { parent: "a" }))), ["selfParent"]);
    assert.deepEqual(codes(world(todo("a", { parent: "gone" }))), ["danglingParent"]);
    assert.deepEqual(codes(world(todo("a"), todo("b", { parent: "a", group: "g2" }))), ["differentGroupParent"]);
    assert.deepEqual(codes(world(todo("a", { links: ["a"] }))), ["selfLink"]);
    assert.deepEqual(codes(world(todo("a", { links: ["b", "b"] }), todo("b", { links: ["a"] }))), ["duplicateLink"]);
    assert.deepEqual(codes(world(todo("a", { links: ["gone"] }))), ["danglingLink"]);
    assert.deepEqual(codes(world(todo("a", { links: ["b"] }), todo("b"))), ["oneSidedLink"]);
    const half = world(todo("p", { state: "done" }), todo("c", { parent: "p", state: "done" }));
    half.c.closedByParentId = "p";                                           // stateBeforeClose missing
    assert.deepEqual(codes(half), ["staleMarker"]);
    const changed = clearStaleMarkers(half);
    assert.deepEqual(ids(changed), ["c"]);
    assert.deepEqual(findProblems(half), []);
});

function mulberry32(seed) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
test("random operation sequences (AC-91)", () => {
    let accepted = 0;
    let refusedCount = 0;
    const tally = {};
    for (let seed = 1; seed <= 40; seed++) {
        const rnd = mulberry32(seed);
        const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
        const w = {};
        let counter = 0;
        const groups = ["g1", "g2", "g3"];
        const addItem = () => {
            const id = `t${++counter}`;
            w[id] = todo(id, { group: pick(groups), state: pick(["new", "opened", "done"]) });
        };
        for (let i = 0; i < 12; i++) addItem();

        for (let step = 0; step < 400; step++) {
            const keys = Object.keys(w);
            if (keys.length < 3) { addItem(); continue; }
            const a = pick(keys);
            const b = pick(keys);
            const op = pick(["parent", "parent", "parent", "detach", "state", "state", "link", "unlink", "move", "delete", "add"]);
            let result;
            if (op === "parent") result = setParent(w, a, rnd() < 0.1 ? null : b);
            else if (op === "detach") result = detach(w, a);
            else if (op === "state") result = setState(w, a, pick(["new", "opened", "done"]), LATER);
            else if (op === "link") result = addLink(w, a, b);
            else if (op === "unlink") result = removeLink(w, a, b);
            else if (op === "move") result = moveSubtreeToGroup(w, a, pick(groups));
            else if (op === "delete") {
                const mode = pick(Object.values(CHILD_MODES));
                result = deleteItem(w, a, { children: mode, newParentId: mode === CHILD_MODES.REPARENT ? pick([null, b]) : null });
            } else { addItem(); continue; }

            tally[op] = (tally[op] ?? 0) + 1;
            if (result.ok) accepted++; else refusedCount++;
            const problems = findProblems(w);
            assert.deepEqual(problems, [], `seed ${seed} step ${step} op ${op} (${a}, ${b}) broke the data: ${JSON.stringify(problems)}`);
        }
    }
    assert.ok(accepted > 1000 && refusedCount > 200, `random run exercised too little: ${accepted} accepted, ${refusedCount} refused`);
    console.log(`random sequences: ${accepted} accepted, ${refusedCount} refused`, tally);
});

test("every reason code has a message", () => {
    for (const reason of Object.values(REASONS)) assert.ok(messages[reasonMessageKey(reason)], `no message for reason ${reason}`);
});

