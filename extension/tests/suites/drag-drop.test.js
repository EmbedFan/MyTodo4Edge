// The drag-and-drop base (feature 6.1): zones (Node and Edge) and the wrapper with its feedback (Edge). AC-12 (from drag and drop).
import { assert, isBrowser, suite, test } from "../lib/harness.js";
import { EDGE_FRACTION, zoneOfPosition } from "../../app/core/drop-zones.js";

suite("DragDrop");

test("zones: the outer quarters of an item are its edges (reorder), the middle half is the item itself", () => {
    assert.equal(EDGE_FRACTION, 0.25);
    assert.deepEqual([0, 7, 8, 16, 24, 25, 31, 32].map((y) => zoneOfPosition(y, 32)), ["top", "top", "middle", "middle", "middle", "bottom", "bottom", "bottom"]);
    assert.equal(zoneOfPosition(5, 0), "middle", "an element without height is never an edge");
});

if (!isBrowser) {
    test.skip("the drag-and-drop wrapper", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createDragDrop, reasonText, zoneOf, DROP_TYPE } = await import("../../app/components/drag-drop.js");

    // A real DataTransfer cannot be driven by script (its effects only exist during a real drag), so a small stand-in is used.
    class FakeTransfer {
        constructor() { this.data = {}; this.dropEffect = "none"; this.effectAllowed = "none"; }
        setData(type, value) { this.data[type] = value; }
        getData(type) { return this.data[type] ?? ""; }
    }
    const drag = (type, element, { transfer, x = 10, y = 10, related = null } = {}) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: transfer, clientX: x, clientY: y, relatedTarget: related });
        element.dispatchEvent(event);
        return event;
    };

    function mount() {
        const root = document.createElement("div");
        root.innerHTML = `<div id="a" style="height:40px">source</div><div id="b" style="height:40px">target</div><input id="field">`;
        document.body.append(root);
        const announced = [];
        const dnd = createDragDrop({ announce: (text) => announced.push(text) });
        return { root, a: root.querySelector("#a"), b: root.querySelector("#b"), field: root.querySelector("#field"), dnd, announced, cleanup: () => { dnd.cancel(); root.remove(); } };
    }
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    test("the source becomes semi-transparent while it is dragged; the payload travels in the transfer; the state is cleaned up at the end", async () => {
        const m = mount();
        try {
            m.dnd.draggable(m.a, () => ({ type: "item", id: "item-1" }));
            assert.equal(m.a.draggable, true);
            const transfer = new FakeTransfer();
            drag("dragstart", m.a, { transfer });
            await sleep(10);
            assert.equal(m.a.classList.contains("is-dragging"), true);
            assert.equal(transfer.getData(DROP_TYPE), "item-1");
            assert.deepEqual(m.dnd.current(), { type: "item", id: "item-1" });
            assert.equal(document.body.classList.contains("is-dragging-item"), true);
            drag("dragend", m.a, { transfer });
            assert.deepEqual([m.a.classList.contains("is-dragging"), m.dnd.current(), document.body.classList.contains("is-dragging-item")], [false, null, false]);
        } finally { m.cleanup(); }
    });

    test("a source without a payload (or an input inside it) does not start a drag", () => {
        const m = mount();
        try {
            m.dnd.draggable(m.a, () => null);
            const started = drag("dragstart", m.a, { transfer: new FakeTransfer() });
            assert.equal(started.defaultPrevented, true);
            assert.equal(m.dnd.isDragging(), false);
        } finally { m.cleanup(); }
    });

    test("a valid target is highlighted, shows the operation label near the pointer and accepts the drop; the manager callback gets the payload", () => {
        const m = mount();
        try {
            const dropped = [];
            m.dnd.draggable(m.a, () => ({ type: "item", id: "item-1" }));
            m.dnd.target(m.b, { describe: (payload) => ({ ok: true, label: `Move ${payload.id} here`, zone: "top" }), drop: (payload, event, verdict) => dropped.push([payload.id, verdict.zone]) });
            const transfer = new FakeTransfer();
            drag("dragstart", m.a, { transfer });
            const over = drag("dragover", m.b, { transfer, x: 100, y: 80 });
            assert.equal(over.defaultPrevented, true, "dropping is allowed");
            assert.equal(transfer.dropEffect, "move");
            assert.equal(m.b.classList.contains("drop-valid"), true);
            assert.equal(m.b.dataset.dropZone, "top");
            const hint = document.querySelector(".drop-hint");
            assert.equal(hint.textContent, "Move item-1 here");
            assert.equal(hint.getAttribute("aria-hidden"), "true");
            assert.deepEqual([hint.style.left, hint.style.top], ["114px", "94px"]);
            drag("drop", m.b, { transfer });
            assert.deepEqual(dropped, [["item-1", "top"]]);
            assert.equal(m.b.classList.contains("drop-valid"), false, "the highlight is gone after the drop");
        } finally { m.cleanup(); }
    });

    test("AC-12: an invalid target shows the prohibited cursor and the reason, accepts nothing, and a refused drop is announced politely", () => {
        const m = mount();
        try {
            let called = 0;
            m.dnd.draggable(m.a, () => ({ type: "item", id: "item-1" }));
            m.dnd.target(m.b, { describe: () => ({ ok: false, reason: "cycle" }), drop: () => { called++; } });
            const transfer = new FakeTransfer();
            drag("dragstart", m.a, { transfer });
            const over = drag("dragover", m.b, { transfer });
            assert.equal(transfer.dropEffect, "none", "the prohibited cursor");
            assert.equal(over.defaultPrevented, true);
            assert.equal(m.b.classList.contains("drop-invalid"), true);
            assert.equal(document.querySelector(".drop-hint").textContent, "An item cannot be placed under one of its own subitems.");
            assert.equal(document.querySelector(".drop-hint").dataset.ok, "false");
            drag("drop", m.b, { transfer });
            assert.equal(called, 0, "no manager is called");
            assert.deepEqual(m.announced, ["An item cannot be placed under one of its own subitems."]);
        } finally { m.cleanup(); }
    });

    test("a drag that ends over an invalid target without a drop announces the reason once", () => {
        const m = mount();
        try {
            m.dnd.draggable(m.a, () => ({ type: "item", id: "item-1" }));
            m.dnd.target(m.b, { describe: () => ({ ok: false, reason: "virtualTarget" }), drop: () => {} });
            const transfer = new FakeTransfer();
            drag("dragstart", m.a, { transfer });
            drag("dragover", m.b, { transfer });
            transfer.dropEffect = "none";
            drag("dragend", m.a, { transfer });
            assert.deepEqual(m.announced, ["Drop on a group to move the item"]);
            drag("dragstart", m.a, { transfer: new FakeTransfer() });
            drag("dragend", m.a, { transfer: new FakeTransfer() });
            assert.equal(m.announced.length, 1, "nothing new without a refusal");
        } finally { m.cleanup(); }
    });

    test("drags from elsewhere (files, text, another tab) are ignored: no highlight, nothing accepted", () => {
        const m = mount();
        try {
            let called = 0;
            m.dnd.target(m.b, { describe: () => ({ ok: true, label: "x" }), drop: () => { called++; } });
            const transfer = new FakeTransfer();
            transfer.setData("text/plain", "from outside");
            const over = drag("dragover", m.b, { transfer });
            assert.equal(over.defaultPrevented, false);
            drag("drop", m.b, { transfer });
            assert.equal(called, 0);
            assert.equal(m.b.classList.contains("drop-valid"), false);
        } finally { m.cleanup(); }
    });

    test("a target can decline a drag (describe returns null): it is neither highlighted nor prohibited", () => {
        const m = mount();
        try {
            m.dnd.draggable(m.a, () => ({ type: "item", id: "item-1" }));
            m.dnd.target(m.b, { describe: () => null, drop: () => {} });
            const transfer = new FakeTransfer();
            drag("dragstart", m.a, { transfer });
            const over = drag("dragover", m.b, { transfer });
            assert.deepEqual([over.defaultPrevented, m.b.classList.contains("drop-valid"), m.b.classList.contains("drop-invalid")], [false, false, false]);
        } finally { m.cleanup(); }
    });

    test("leaving a target removes the highlight; the zone of the pointer is computed from the element", () => {
        const m = mount();
        try {
            m.dnd.draggable(m.a, () => ({ type: "item", id: "i" }));
            m.dnd.target(m.b, { describe: (payload, event) => ({ ok: true, label: zoneOf(event, m.b), zone: zoneOf(event, m.b) }), drop: () => {} });
            const transfer = new FakeTransfer();
            drag("dragstart", m.a, { transfer });
            const rect = m.b.getBoundingClientRect();
            drag("dragover", m.b, { transfer, x: rect.left + 5, y: rect.top + 2 });
            assert.equal(m.b.dataset.dropZone, "top");
            drag("dragover", m.b, { transfer, x: rect.left + 5, y: rect.top + rect.height / 2 });
            assert.equal(m.b.dataset.dropZone, "middle");
            drag("dragover", m.b, { transfer, x: rect.left + 5, y: rect.bottom - 2 });
            assert.equal(m.b.dataset.dropZone, "bottom");
            drag("dragleave", m.b, { transfer, related: m.root });
            assert.deepEqual([m.b.classList.contains("drop-valid"), m.b.dataset.dropZone], [false, undefined]);
        } finally { m.cleanup(); }
    });

    test("every refusal code has its sentence; an unknown code still gives a text", () => {
        for (const reason of ["self", "cycle", "differentGroup", "tooDeep", "subitemMove", "selfLink", "duplicateLink", "notFound", "alreadyChild", "sameGroup", "virtualTarget", "reorderNotAllowed", "samePlace", "reorderOtherGroup", "groupOnly"]) {
            assert.ok(reasonText(reason).length > 5 && !reasonText(reason).includes("undefined"), reason);
        }
        assert.equal(reasonText("cycle"), "An item cannot be placed under one of its own subitems.");
        assert.equal(reasonText("tooDeep"), "The hierarchy can be at most 10 levels deep.");
        assert.equal(reasonText("virtualTarget"), "Drop on a group to move the item");
        assert.equal(reasonText("martian"), "Not allowed");
    });
}
