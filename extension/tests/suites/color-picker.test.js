// Color picker (feature 2.4): palette and storage rules (Node and Edge), the picker component (Edge). AC-07, AC-60, AC-82.
import { assert, isBrowser, messages, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { PRESET_COLORS, parseHexInput, presetFor } from "../../app/core/palette.js";
import { describeColor, textColorFor } from "../../app/core/theme.js";

suite("Color picker");

test("AC-82: 12 presets (6 pastel, 6 stronger), all different, each with a text name in messages.json", () => {
    assert.equal(PRESET_COLORS.length, 12);
    assert.equal(new Set(PRESET_COLORS.map((p) => p.hex)).size, 12);
    assert.equal(new Set(PRESET_COLORS.map((p) => p.nameKey)).size, 12);
    for (const preset of PRESET_COLORS) {
        assert.ok(/^#[0-9a-f]{6}$/.test(preset.hex), preset.hex);
        assert.ok(messages[preset.nameKey]?.message, `name of ${preset.id}`);
    }
    assert.equal(messages.colorSoftYellow.message, "Soft yellow");
});

test("AC-82: every preset is readable with its automatic text color and stands out from both page backgrounds enough to see", () => {
    for (const preset of PRESET_COLORS) {
        for (const page of ["#ffffff", "#1c1c1c"]) {
            const info = describeColor(preset.hex, page);
            assert.ok(info.meetsText, `${preset.id}: text contrast ${info.ratio.toFixed(2)} on its own color`);
        }
        const textColor = textColorFor(preset.hex);
        assert.ok(textColor === "#000000" || textColor === "#ffffff");
    }
    // A preset must not vanish in at least one theme: every one is visible against the light or the dark page.
    for (const preset of PRESET_COLORS) {
        const visible = ["#ffffff", "#1c1c1c"].some((page) => !describeColor(preset.hex, page).blendsIntoPage);
        assert.ok(visible, `${preset.id} is visible in some theme`);
    }
});

test("hex input: #RRGGBB in any letter case, a missing # is added, everything else is refused", () => {
    assert.equal(parseHexInput("#AABBCC"), "#AABBCC");
    assert.equal(parseHexInput("  aabbcc "), "#aabbcc");
    for (const bad of ["", "#abc", "#abcdef0", "red", "#gggggg", "rgb(1,2,3)", "#12 456", "javascript:1"]) assert.equal(parseHexInput(bad), null, bad);
    assert.equal(presetFor("#F8D7DA").id, "softRed", "letter case does not matter");
    assert.equal(presetFor("#123456"), null);
    assert.equal(presetFor(null), null);
});

test("AC-07 / AC-60: a new item has color null; a picked color is stored as hex and survives a reload; Use default color restores null", async () => {
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const adapter = new MemoryStorageAdapter();
    const storage = new StorageManager(adapter);
    await storage.load();
    const group = createGroup({ name: "Inbox", sortOrder: 1024 });
    await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, new SettingsManager(storage));

    const { todo } = await todos.create({ title: "Colorful" });
    assert.equal(todo.color, null, "a new item follows the theme palette");
    assert.equal((await todos.update(todo.id, { color: "#FFD700" })).todo.color, "#FFD700");
    const reloaded = new StorageManager(adapter);
    await reloaded.load();
    assert.equal(reloaded.getTodo(todo.id).color, "#FFD700");
    assert.equal(describeColor("#FFD700", "#ffffff").textColor, "#000000", "readable text on gold");
    assert.equal((await todos.update(todo.id, { color: null })).todo.color, null, "Use default color");

    for (const bad of ["red", "#fff", "#12345G", "url(x)", "#1234567", 255]) {
        assert.equal((await todos.update(todo.id, { color: bad })).ok, false, String(bad));
    }
    assert.equal(storage.getTodo(todo.id).color, null, "nothing invalid was stored");
});

if (!isBrowser) {
    test.skip("the color picker component and the colored list row", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createColorPicker } = await import("../../app/components/color-picker.js");

    function mount({ page = "#ffffff" } = {}) {
        const host = document.createElement("div");
        document.body.append(host);
        const changes = [];
        const picker = createColorPicker({ host, pageBackground: () => page, onChange: (color) => changes.push(color), idPrefix: `test-${Math.random().toString(36).slice(2, 7)}` });
        return { host, picker, changes, cleanup: () => host.remove() };
    }
    const typeHex = (host, text) => {
        const input = host.querySelector(".color-hex");
        input.value = text;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return input;
    };

    test("AC-82: the picker shows the Default swatch first, 12 presets with text names, a hex field and Custom", () => {
        const { host, cleanup } = mount();
        try {
            const swatches = [...host.querySelectorAll(".color-swatch")];
            assert.equal(swatches.length, 13);
            assert.equal(swatches[0].getAttribute("aria-label"), "Default");
            assert.deepEqual(swatches.slice(1, 4).map((s) => s.getAttribute("aria-label")), ["Soft red", "Soft orange", "Soft yellow"]);
            assert.ok(swatches.every((s) => s.getAttribute("aria-label") !== ""), "every swatch has a text name");
            assert.equal(host.querySelector('[role="radiogroup"]') !== null, true);
            assert.equal(host.querySelector(".color-hex") !== null && host.querySelector(".color-custom").textContent === "Custom…", true);
            assert.equal(host.querySelector(".color-use-default").textContent, "Use default color");
            assert.equal(swatches[0].getAttribute("aria-checked"), "true", "Default is checked at the start");
            assert.equal(swatches[0].textContent, "✓", "a check mark shows the chosen swatch");
        } finally { cleanup(); }
    });

    test("AC-07: picking a swatch reports the hex, shows a check mark and the contrast; Use default color reports null", () => {
        const { host, changes, cleanup } = mount();
        try {
            host.querySelector('[data-color="#fff3b0"]').click();
            assert.deepEqual(changes, ["#fff3b0"]);
            assert.equal(host.querySelector('[data-color="#fff3b0"]').getAttribute("aria-checked"), "true");
            assert.equal(host.querySelector('[data-color="#fff3b0"]').textContent, "✓");
            assert.equal(host.querySelector(".color-swatch-default").textContent, "", "the check moved away from Default");
            assert.ok(/^Contrast \d+\.\d:1 ✓$/.test(host.querySelector(".color-result").textContent), host.querySelector(".color-result").textContent);
            assert.equal(host.querySelector(".color-hex").value, "#fff3b0");
            host.querySelector(".color-use-default").click();
            assert.deepEqual(changes, ["#fff3b0", null]);
            assert.equal(host.querySelector(".color-hex").value, "");
            assert.equal(host.querySelector(".color-result").textContent, "The default color follows the theme.");
        } finally { cleanup(); }
    });

    test("the hex field validates as you type: only a complete #RRGGBB is accepted; an unfinished one is marked invalid", () => {
        const { host, changes, cleanup } = mount();
        try {
            const input = typeHex(host, "#12");
            assert.equal(input.getAttribute("aria-invalid"), "true");
            assert.deepEqual(changes, []);
            typeHex(host, "#123456");
            assert.equal(input.hasAttribute("aria-invalid"), false);
            assert.deepEqual(changes, ["#123456"]);
            assert.equal(host.querySelector('[role="radio"][aria-checked="true"]'), null, "a custom color checks no preset");
            typeHex(host, "red");
            input.dispatchEvent(new Event("blur"));
            assert.equal(host.querySelector(".field-error").hidden, false);
            assert.equal(host.querySelector(".field-error").textContent, "Enter a color like #FFCC00.");
            assert.deepEqual(changes, ["#123456"], "an invalid entry changes nothing");
        } finally { cleanup(); }
    });

    test("the contrast result warns about low text contrast and about a color that blends into the page", () => {
        const dark = mount({ page: "#1c1c1c" });
        try {
            typeHex(dark.host, "#1d1d1d");
            const text = dark.host.querySelector(".color-result").textContent;
            assert.ok(text.includes("very close to the page background"), text);
            assert.equal(dark.host.querySelector(".color-result").dataset.level, "warn");
        } finally { dark.cleanup(); }
        const light = mount({ page: "#ffffff" });
        try {
            typeHex(light.host, "#777777");
            assert.ok(/^Contrast \d+\.\d:1 ✓$/.test(light.host.querySelector(".color-result").textContent), "mid grey is still readable with white or black text, no blend warning");
        } finally { light.cleanup(); }
    });

    test("arrow keys move through the swatches and pick them; the result is announced in a status region", () => {
        const { host, changes, cleanup } = mount();
        try {
            const first = host.querySelector(".color-swatch");
            first.focus();
            first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
            assert.deepEqual(changes, [PRESET_COLORS[0].hex]);
            assert.equal(document.activeElement.dataset.color, PRESET_COLORS[0].hex);
            assert.equal(host.querySelector(".color-result").getAttribute("role"), "status");
            assert.equal(host.querySelectorAll('.color-swatch[tabindex="0"]').length, 1, "one Tab stop in the group");
        } finally { cleanup(); }
    });

    test("a colored list row shows the validated color with readable text; an item without color has no inline style", async () => {
        const { createEventBus } = await import("../../app/core/event-bus.js");
        const { StorageManager } = await import("../../app/managers/storage-manager.js");
        const { SettingsManager } = await import("../../app/managers/settings-manager.js");
        const { TodoManager } = await import("../../app/managers/todo-manager.js");
        const { createItemList } = await import("../../app/components/item-list.js");
        const { createGroup } = await import("../../app/models/group-model.js");
        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const group = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, new SettingsManager(storage, { events }), { events });
        const host = document.createElement("div");
        document.body.append(host);
        try {
            createItemList({ host, todos, storage, events });
            await todos.create({ title: "Plain" });
            await todos.create({ title: "Gold", color: "#ffd700" });
            const rows = host.querySelectorAll(".item-row");
            assert.equal(rows[0].getAttribute("style"), null);
            assert.equal(rows[1].style.backgroundColor, "rgb(255, 215, 0)");
            assert.equal(rows[1].style.color, "rgb(0, 0, 0)", "dark text on a light color");
        } finally { host.remove(); }
    });
}
