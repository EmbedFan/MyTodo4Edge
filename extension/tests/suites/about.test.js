// About, diagnostics, shortcuts and the privacy page (feature 3.12): AC-89. Node (static checks, pure functions) and Edge (the sections).
import { assert, isBrowser, messages, MemoryStorageAdapter, readText, suite, test } from "../lib/harness.js";
import { approximateBytes, buildDiagnostics, collectCompat, edgeVersion, formatBytes } from "../../app/core/diagnostics.js";
import { SHORTCUT_GROUPS } from "../../app/core/shortcuts.js";

suite("About");

test("the platform checks run live: all ok in a capable environment, missing ones are reported (never thrown)", () => {
    const env = {
        chrome: { runtime: { getManifest: () => ({ manifest_version: 3 }) }, storage: { local: { get() {} } } },
        navigator: { locks: { request() {} } }, Intl, crypto: { randomUUID() {} }, CSS: { supports: () => true }, matchMedia: () => ({ media: "(prefers-color-scheme: dark)" })
    };
    assert.deepEqual(collectCompat(env).map((c) => c.ok), [true, true, true, true, true, true, true]);
    assert.deepEqual(collectCompat(env).map((c) => c.id), ["manifestV3", "webLocks", "pluralRules", "randomUUID", "focusVisible", "colorScheme", "storageLocal"]);
    const poor = collectCompat({ chrome: { runtime: { getManifest: () => { throw new Error("gone"); } } } });
    assert.equal(poor.every((c) => c.ok === false), true, "everything missing, nothing thrown");
    assert.equal(collectCompat({}).length, 7);
});

test("the Edge version, byte counts and sizes in readable form", () => {
    assert.equal(edgeVersion("Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36 Edg/158.0.4370.33"), "Edg/158.0.4370.33");
    assert.equal(edgeVersion("Firefox"), "unknown");
    assert.equal(approximateBytes({ a: "é" }), JSON.stringify({ a: "é" }).length + 1, "bytes, not characters");
    assert.deepEqual([formatBytes(500), formatBytes(2048), formatBytes(3 * 1024 * 1024)], ["500 B", "2.0 KB", "3.00 MB"]);
});

test("AC-89: the diagnostics text has version, browser, counts, size, checks and errors, and nothing else", () => {
    const text = buildDiagnostics({
        version: "1.0.0", edge: "Edg/158.0.4370.33", todos: 12, groups: 3, bytes: 20480, lastExportedAt: null,
        compat: [{ id: "webLocks", ok: true }, { id: "randomUUID", ok: false }],
        errors: [{ at: "2026-11-25T10:00:00.000Z", kind: "error", name: "TypeError", message: "x is not a function", count: 3, where: ["main.js:10"] }]
    });
    assert.equal(text, [
        "My TODO List diagnostics", "Version: 1.0.0", "Browser: Edg/158.0.4370.33", "Items: 12", "Groups: 3", "Stored data: 20.0 KB", "Last export: never",
        "Platform checks:", "  webLocks: ok", "  randomUUID: MISSING", "Errors (last 1):",
        "1. 2026-11-25T10:00:00.000Z error TypeError: x is not a function (x3)", "     at main.js:10"
    ].join("\n"));
});

test("shortcuts: every row has a message and keys; the keys that exist in the application are listed", () => {
    for (const group of SHORTCUT_GROUPS) {
        assert.ok(messages[group.title]?.message, group.title);
        for (const row of group.rows) { assert.ok(messages[row.action]?.message, row.action); assert.ok(row.keys.length > 0); }
    }
    const all = SHORTCUT_GROUPS.flatMap((g) => g.rows.map((r) => r.keys.join("+")));
    for (const expected of ["Ctrl+S", "Ctrl+Z", "Esc", "F2", "Shift+F10", "Menu", "Home+End", "Enter+Space"]) assert.ok(all.includes(expected), expected);
});

test("the privacy page: static, local, no scripts but its own module, no external addresses, and every text exists", async () => {
    const html = await readText(new URL("../../app/privacy.html", import.meta.url));
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), "no inline script");
    assert.deepEqual([...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]), ["privacy.js"], "only its own module");
    assert.ok(!/https?:\/\//.test(html), "no external address");
    assert.ok(!/<(iframe|object|embed|form|img)\b/i.test(html));
    const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(keys.length >= 9);
    for (const key of keys) assert.ok(messages[key]?.message, key);
    const statements = keys.map((k) => messages[k].message).join(" ");
    for (const must of ["No data leaves your device", "Nothing is collected", "30 days", "no access to websites", "loads no code from the internet"]) assert.ok(statements.toLowerCase().includes(must.toLowerCase()), must);
});

test("the manifest keeps the promises of the privacy page: only storage permissions, no host access, a strict CSP", async () => {
    const manifest = JSON.parse(await readText(new URL("../../manifest.json", import.meta.url)));
    assert.deepEqual(manifest.permissions.sort(), ["storage", "unlimitedStorage"]);
    for (const key of ["host_permissions", "optional_host_permissions", "content_scripts", "externally_connectable", "web_accessible_resources", "optional_permissions"]) assert.ok(!(key in manifest), key);
    const csp = manifest.content_security_policy.extension_pages;
    assert.equal(csp, "script-src 'self'; object-src 'self'");
    assert.ok(!/unsafe|http/.test(csp));
});

test("no application page loads anything from the network", async () => {
    for (const name of ["index.html", "privacy.html"]) {
        const html = await readText(new URL(`../../app/${name}`, import.meta.url));
        assert.ok(!/(src|href)="https?:\/\//.test(html), `${name} has no external resource`);
        assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), `${name} has no inline script`);
    }
});

if (!isBrowser) {
    test.skip("the About and Shortcuts sections", "needs a DOM; runs on the test pages in Edge");
} else {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    test("AC-89: Settings -> About shows the version, counts and size; Copy diagnostics copies text without titles, comments, URLs or group names", async () => {
        const { createEventBus } = await import("../../app/core/event-bus.js");
        const { StorageManager } = await import("../../app/managers/storage-manager.js");
        const { SettingsManager } = await import("../../app/managers/settings-manager.js");
        const { TodoManager } = await import("../../app/managers/todo-manager.js");
        const { GroupManager } = await import("../../app/managers/group-manager.js");
        const { createAboutSections } = await import("../../app/components/about-section.js");
        const { openSettingsDialog } = await import("../../app/components/settings-dialog.js");
        const { createGroup } = await import("../../app/models/group-model.js");

        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const inbox = createGroup({ name: "SECRET-GROUP-NAME", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        await todos.create({ title: "SECRET-TITLE one", comments: "SECRET-COMMENT text", urls: [{ id: "11111111-1111-4111-8111-111111111111", label: "SECRET-LABEL", url: "https://secret.example/path" }] });
        await todos.create({ title: "SECRET-TITLE two" });
        const copied = [];
        const announced = [];
        let failing = false;
        const errors = { getErrors: () => [{ at: "2026-11-25T10:00:00.000Z", kind: "error", name: "RangeError", message: "bad value", count: 1, where: ["app/main.js:1"] }] };
        const sections = createAboutSections({ storage, errors, version: () => "9.9.9", clipboard: { writeText: async (text) => { if (failing) throw new Error("denied"); copied.push(text); } }, env: globalThis });
        const opener = document.createElement("button");
        document.body.append(opener);
        const dialog = openSettingsDialog({ settings, groups: new GroupManager(storage, { events }), events, announce: (x) => announced.push(x), opener, extraSections: sections });
        try {
            const titles = [...dialog.element.querySelectorAll(".settings-section h3")].map((h3) => h3.textContent);
            assert.deepEqual(titles.slice(-2), ["About", "Keyboard shortcuts"]);
            const q = (selector) => dialog.element.querySelector(selector);
            assert.equal(q(".about-version").textContent, "9.9.9");
            assert.equal(q(".about-items").textContent, "2");
            assert.equal(q(".about-groups").textContent, "1");
            assert.ok(/^\d+(\.\d)? (B|KB)$/.test(q(".about-size").textContent), q(".about-size").textContent);
            const link = q(".about-privacy");
            assert.deepEqual([link.getAttribute("href"), link.target, link.rel], ["privacy.html", "_blank", "noopener noreferrer"]);

            q(".settings-copy-diagnostics").click();
            await sleep(40);
            assert.equal(copied.length, 1);
            const text = copied[0];
            assert.ok(text.startsWith("My TODO List diagnostics\nVersion: 9.9.9\n"), text);
            assert.ok(text.includes("Items: 2") && text.includes("Groups: 1") && text.includes("webLocks: ok") && text.includes("RangeError: bad value"));
            for (const secret of ["SECRET-TITLE", "SECRET-COMMENT", "secret.example", "SECRET-LABEL", "SECRET-GROUP-NAME"]) assert.ok(!text.includes(secret), `${secret} must not be in the diagnostics`);
            assert.ok(announced.includes("Diagnostics copied to the clipboard."));

            failing = true;
            q(".settings-copy-diagnostics").click();
            await sleep(40);
            assert.ok(announced.includes("Could not copy the diagnostics."));

            const groupsShown = [...dialog.element.querySelectorAll(".shortcut-group h4")].map((h) => h.textContent);
            assert.deepEqual(groupsShown, ["Everywhere", "Groups and views (sidebar)", "Items (list and tiles)", "Editor and layout", "Menus"]);
            assert.ok([...dialog.element.querySelectorAll(".shortcut-list dt")].some((dt) => dt.textContent.replace(/\s+/g, "") === "CtrlS"));
            assert.ok(dialog.element.querySelectorAll(".shortcut-list kbd").length > 15, "keys are shown as keys");
        } finally { dialog.close(); opener.remove(); document.querySelectorAll("dialog").forEach((d) => d.remove()); }
    });
}
