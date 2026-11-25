// Core utilities: constants, event bus, text matching, i18n helpers, dates, ids, and the
// missing-message-key scan.
import { assert, isBrowser, messages, suite, test } from "../lib/harness.js";
import { EVENTS, LIMITS, STATES, PRIORITIES } from "../../app/core/constants.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { matchesPrefix, normalizeText, truncateWithEllipsis } from "../../app/utils/text-utils.js";
import { t, tPlural } from "../../app/utils/i18n.js";
import { isIsoDate, nowIso } from "../../app/utils/date-utils.js";
import { isUuid, newId } from "../../app/utils/id-utils.js";
import { append, clear, h } from "../../app/utils/dom-utils.js";

suite("Utilities");

test("constants", () => {
    assert.equal(LIMITS.TITLE_MAX, 1024);
    assert.equal(LIMITS.MAX_DEPTH, 10);
    assert.deepEqual(Object.values(STATES), ["new", "opened", "done"]);
    assert.equal(PRIORITIES.CRITICAL, 4);
    assert.equal(Object.values(EVENTS).length, 18);
    assert.equal(new Set(Object.values(EVENTS)).size, 18);
    assert.throws(() => { EVENTS.TODO_CREATED = "x"; }, TypeError);
});

test("event bus", () => {
    const bus = createEventBus();
    const seen = [];
    const off = bus.on(EVENTS.TODO_SELECTED, (detail) => seen.push(detail.todoId));
    bus.emit(EVENTS.TODO_SELECTED, { todoId: "a" });
    off();
    bus.emit(EVENTS.TODO_SELECTED, { todoId: "b" });
    assert.deepEqual(seen, ["a"]);
    assert.throws(() => bus.emit("todo:selectd"), /Unknown event name/);
    assert.throws(() => bus.on("nope", () => {}), /Unknown event name/);
});

test("AC-76: normalizeText", () => {
    assert.equal(normalizeText("Árvíztűrő"), normalizeText("arvizturo"));
    assert.equal(normalizeText("Árvíztűrő"), "arvizturo");
    for (const [a, b] of [["á", "a"], ["é", "e"], ["í", "i"], ["ó", "o"], ["ö", "o"], ["ő", "o"], ["ú", "u"], ["ü", "u"], ["ű", "u"],
        ["Á", "a"], ["Ő", "o"], ["Ű", "u"]]) assert.equal(normalizeText(a), b, a);
    assert.equal(normalizeText("  Hello   WORLD \n tab\t"), "hello world tab");
    assert.equal(normalizeText(null), "");
    assert.equal(normalizeText("é"), "e"); // decomposed input
    assert.equal(matchesPrefix("Árvíztűrő tükörfúrógép", "arvizturo"), true);
    assert.equal(matchesPrefix("Árvíztűrő tükörfúrógép", "TUKOR"), true);          // start of a word
    assert.equal(matchesPrefix("Árvíztűrő tükörfúrógép", "tukor", { wordStart: false }), false);
    assert.equal(matchesPrefix("Árvíztűrő tükörfúrógép", "árvíztűrő tük", { wordStart: false }), true);
    assert.equal(matchesPrefix("anything", ""), true);
});

test("truncateWithEllipsis", () => {
    assert.equal(truncateWithEllipsis("short", 10), "short");
    assert.equal(truncateWithEllipsis("abcdefghij", 5), "abcd…");
    assert.equal(Array.from(truncateWithEllipsis("x".repeat(2000), 1024)).length, 1024);
    assert.equal(truncateWithEllipsis("😀".repeat(10), 4), "😀😀😀…");
});

test("ids and dates", () => {
    assert.equal(isUuid(newId()), true);
    assert.equal(isUuid("not-a-uuid"), false);
    assert.notEqual(newId(), newId());
    assert.equal(isIsoDate(nowIso()), true);
    assert.equal(isIsoDate("2026-11-17T10:00:00Z"), true);
    assert.equal(isIsoDate("2026-13-01T00:00:00.000Z"), false);
    assert.equal(isIsoDate("2026-11-24"), false);
});

test("i18n helpers with the real English messages", () => {
    assert.equal(t("headerUndo"), "Undo");
    assert.equal(t("doesNotExist"), "[doesNotExist]");
    assert.equal(tPlural("itemCount", 1), "1 item");
    assert.equal(tPlural("itemCount", 0), "0 items");
    assert.equal(tPlural("itemCount", 42), "42 items");
});

if (isBrowser) {
    test("dom-utils builds text, never markup", () => {
        const evil = "<img src=x onerror=alert(1)>";
        const el = h("div", { class: "box", dataset: { id: "7" }, "aria-label": evil }, evil, h("b", {}, "bold"), [null, false, "x"]);
        assert.equal(el.className, "box");
        assert.equal(el.dataset.id, "7");
        assert.equal(el.getAttribute("aria-label"), evil);
        assert.equal(el.querySelectorAll("img").length, 0);
        assert.equal(el.childNodes[0].nodeType, Node.TEXT_NODE);
        assert.equal(el.textContent, `${evil}boldx`);
        let clicked = 0;
        const button = h("button", { type: "button", onclick: () => { clicked++; } }, "Go");
        button.click();
        assert.equal(clicked, 1);
        assert.equal(h("input", { disabled: true }).disabled, true);
        assert.equal(h("input", { disabled: false }).disabled, false);
        append(el, "more");
        assert.equal(el.lastChild.textContent, "more");
        assert.equal(clear(el).childNodes.length, 0);
    });
} else {
    test.skip("dom-utils builds text, never markup", "needs a DOM; runs on the test pages in Edge");
}

// Every message key used in code exists in messages.json, plural bases have One and Other,
// the manifest placeholders resolve. Needs the file system, so it runs in Node only.
if (isBrowser) {
    test.skip("every message key used in code exists in messages.json", "needs the file system; run node extension/tests/run-node.mjs");
} else {
    test("every message key used in code exists in messages.json", async () => {
        const { readdirSync, readFileSync, statSync } = await import("node:fs");
        const { join } = await import("node:path");
        const { fileURLToPath } = await import("node:url");
        const root = fileURLToPath(new URL("../..", import.meta.url));
        const walk = (dir) => readdirSync(dir).flatMap((name) => {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) return name === "tests" ? [] : walk(full);
            return /\.(js|html|json)$/.test(name) ? [full] : [];
        });
        const used = new Map();
        const note = (key, file) => { if (!used.has(key)) used.set(key, file); };
        for (const file of walk(root)) {
            if (file.includes("_locales")) continue;
            const src = readFileSync(file, "utf8");
            for (const m of src.matchAll(/\b(?:t|getMessage)\(\s*["']([A-Za-z][A-Za-z0-9]*)["']/g)) note(m[1], file);
            for (const m of src.matchAll(/\btPlural\(\s*["']([A-Za-z][A-Za-z0-9]*)["']/g)) { note(`${m[1]}One`, file); note(`${m[1]}Other`, file); }
            for (const m of src.matchAll(/data-i18n(?:-[a-z-]+)?="([A-Za-z][A-Za-z0-9]*)"/g)) note(m[1], file);
            for (const m of src.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) note(m[1], file);
        }
        const missing = [...used].filter(([key]) => !messages[key]);
        assert.deepEqual(missing, [], `message keys used in code but missing from messages.json: ${missing.map(([k, f]) => `${k} (${f})`).join(", ")}`);
        for (const key of Object.keys(messages)) assert.match(key, /^[a-z][A-Za-z0-9]*$/, `key ${key} is not lowerCamelCase`);
        assert.ok(used.size > 20, "the scan found suspiciously few keys");
    });
}
