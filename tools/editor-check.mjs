// Development-only: the editing flow in real Edge (features 2.1-2.5), in a throw-away profile: + New TODO, the editor with
// title, state, priority, color, comments and links, Save, reload, and Undo with an unsaved edit.
// Usage: node tools/editor-check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-editor-"));
if (outDir) mkdirSync(outDir, { recursive: true });
const port = 9343;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
async function waitFor(fn, ms = 20000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(150); }
    return null;
}
function connect(url) {
    return new Promise((res, rej) => {
        const ws = new WebSocket(url); let id = 0; const pending = new Map();
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
        ws.onopen = () => res({ send: (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), close: () => ws.close() });
        ws.onerror = rej;
    });
}
let failed = false;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`); if (!ok) failed = true; };

const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1280,700", "about:blank"], { stdio: "ignore" });
try {
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 700, deviceScaleFactor: 1, mobile: false });
    const evaluate = async (expression) => (await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    const shot = async (name) => { if (!outDir) return; const r = await c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(outDir, name), Buffer.from(r.result.data, "base64")); };

    const stored = () => evaluate(`(async () => { const d = await chrome.storage.local.get(null); return JSON.stringify({ todos: Object.values(d.todos ?? {}), undo: (d.undoHistory ?? []).length }); })()`).then(JSON.parse);
    const ui = () => evaluate(`(() => { const title = document.getElementById("editor-title"); return JSON.stringify({
        rows: [...document.querySelectorAll(".todo-body .item-row")].map((r) => r.querySelector(".item-title").textContent),
        selection: document.getElementById("app-body").dataset.selection,
        title: title ? title.value : null, focused: document.activeElement ? document.activeElement.id : null,
        selected: title ? [title.selectionStart, title.selectionEnd] : null,
        indicator: document.querySelector(".save-indicator") ? document.querySelector(".save-indicator").textContent : null,
        status: document.getElementById("save-status").textContent, count: document.getElementById("status-counts").textContent,
        toast: document.querySelector(".toast-text") ? document.querySelector(".toast-text").textContent : null,
        newDisabled: document.getElementById("new-todo").disabled }); })()`).then(JSON.parse);
    const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
    const type = (selector, value) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);

    await waitFor(async () => String((await ui()).count).startsWith("0 items"));
    let v = await ui();
    check("the New TODO button is enabled and the list is empty", v.newDisabled === false && v.rows.length === 0 && v.selection === "none");

    await click("#new-todo");
    await waitFor(async () => (await ui()).rows.length === 1);
    await sleep(200);
    v = await ui();
    check("+ New TODO creates the item, selects it and selects the title text", v.rows[0] === "New TODO" && v.selection === "item" && v.focused === "editor-title" && v.selected[0] === 0 && v.selected[1] === 8, JSON.stringify([v.focused, v.selected]));
    check("the toast says where it was created", v.toast === "Created in Inbox", v.toast);
    check("the browser tab title shows the open item", (await evaluate(`document.title`)) === "New TODO — My TODO List", await evaluate(`document.title`));
    let d = await stored();
    check("the item is stored with state opened, color null, equal timestamps and one undo step", d.todos.length === 1 && d.todos[0].state === "opened" && d.todos[0].color === null && d.todos[0].createdAt === d.todos[0].modifiedAt && d.undo === 1);
    await shot("editor-new.png");

    await type("#editor-title", "Write report");
    await type("#editor-comments", "line 1\nline 2");
    await evaluate(`(() => { const s = document.getElementById("editor-priority"); s.value = "3"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    await click('[data-color="#fff3b0"]');
    await type(".url-add-form .url-input", "example.com");
    await click(".url-add");
    v = await ui();
    check("edits show 'Unsaved changes' and are not written yet", /^Unsaved changes — saves automatically in \d:\d\d$/.test(v.indicator) && v.status === "Unsaved changes" && (await stored()).todos[0].title === "New TODO", v.indicator);

    check("unsaved changes put the dot in front of the tab title", (await evaluate(`document.title`)) === "● Write report — My TODO List", await evaluate(`document.title`));
    await click(".editor-save");
    await waitFor(async () => (await ui()).indicator === "All changes saved");
    check("after saving the dot is gone", (await evaluate(`document.title`)) === "Write report — My TODO List", await evaluate(`document.title`));
    d = await stored();
    const todo = d.todos[0];
    check("Save writes every field", todo.title === "Write report" && todo.comments === "line 1\nline 2" && todo.priority === 3 && todo.color === "#fff3b0" && todo.urls.length === 1 && todo.urls[0].url === "https://example.com", JSON.stringify(todo));
    check("modifiedAt moved and the edit is one more undo step", todo.modifiedAt > todo.createdAt && d.undo === 2);
    await shot("editor-saved.png");

    await c.send("Page.reload");
    await waitFor(async () => (await ui()).rows.length === 1);
    v = await ui();
    check("after a reload the item is listed", v.rows[0] === "Write report" && String(v.count).startsWith("1 item"), JSON.stringify(v.rows));
    await click(".todo-body .item-row");
    await waitFor(async () => (await ui()).selection === "item");
    v = await ui();
    check("a click on the row opens the editor with the saved values", v.title === "Write report");

    await type("#editor-title", "Unsaved edit");
    await click("#undo");
    await waitFor(async () => (await ui()).title === "Write report");
    await sleep(300);
    d = await stored();
    check("Undo saved the open edit first (a step of its own) and undid exactly that step", d.todos[0].title === "Write report" && d.undo === 2, `title=${d.todos[0].title} undo=${d.undo}`);
    check("the editor shows the value after the undo", (await ui()).title === "Write report");

    await click(".editor-delete");
    await waitFor(async () => evaluate(`document.querySelector("dialog[open]") !== null`));
    const dialog = await evaluate(`JSON.stringify({ text: document.querySelector("dialog[open]").textContent, focus: document.activeElement.textContent })`).then(JSON.parse);
    check("Delete asks for a confirmation first and the focus is on Cancel", dialog.text.includes("“Write report” will be deleted") && dialog.focus === "Cancel", JSON.stringify(dialog));
    check("nothing is deleted before the answer", (await stored()).todos.length === 1);
    await evaluate(`[...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Delete").click(); true`);
    await waitFor(async () => (await stored()).todos.length === 0);
    await sleep(200);
    v = await ui();
    check("after confirming the item is gone, the editor is closed and the toast offers Undo", v.rows.length === 0 && v.selection === "none" && v.toast === "Deleted “Write report”" && String(v.count).startsWith("0 items"), JSON.stringify([v.rows, v.selection, v.toast]));
    await click(".toast-action");
    await waitFor(async () => (await stored()).todos.length === 1);
    await sleep(200);
    v = await ui();
    check("Undo from the toast brings the item back", v.rows[0] === "Write report" && (await stored()).todos[0].comments === "line 1\nline 2");

    await click(".todo-body .item-row");
    await waitFor(async () => (await ui()).selection === "item");
    await type("#editor-comments", "edited right before duplicating");
    await click(".editor-duplicate");
    await waitFor(async () => (await ui()).rows.length === 2);
    await sleep(300);
    v = await ui();
    d = await stored();
    const original = d.todos.find((x) => x.title === "Write report");
    const copy = d.todos.find((x) => x.title === "Copy of Write report");
    check("Duplicate saved the open edit first, then copied: the copy is New, in the same group, after the original", original.comments === "edited right before duplicating" && copy && copy.state === "new" && copy.groupId === original.groupId && copy.sortOrder > original.sortOrder && copy.comments === original.comments && copy.linkedItemIds.length === 0, JSON.stringify(v.rows));
    check("the copy is selected with its title selected and the toast offers Undo", v.title === "Copy of Write report" && v.selected[0] === 0 && v.selected[1] === "Copy of Write report".length && v.toast === "Duplicated as New", JSON.stringify([v.title, v.selected, v.toast]));
    await click(".toast-action");
    await waitFor(async () => (await stored()).todos.length === 1);
    check("Undo removes only the copy", (await stored()).todos[0].title === "Write report");

    // --- sidebar (feature 3.2): groups, views, counts, collapse
    const side = () => evaluate(`JSON.stringify({ tree: document.querySelector('[role="tree"]') !== null, nav: document.getElementById("area-sidebar").tagName,
        entries: [...document.querySelectorAll(".sidebar-item")].map((e) => [e.querySelector(".sidebar-name").textContent, e.querySelector(".sidebar-count").textContent, e.getAttribute("aria-selected")]),
        collapsed: document.getElementById("app-body").dataset.sidebar, title: document.title })`).then(JSON.parse);
    let sb = await side();
    check("the sidebar is a navigation with a tree: four views and the Inbox group with counts; the Inbox is selected", sb.tree && sb.nav === "NAV" && JSON.stringify(sb.entries) === JSON.stringify([["All Items", "1", "false"], ["Opened", "1", "false"], ["New", "0", "false"], ["Done", "0", "false"], ["Inbox", "1", "true"]]), JSON.stringify(sb.entries));
    await click(".sidebar-add");
    await waitFor(async () => evaluate(`document.querySelector(".sidebar-rename") !== null`));
    await type(".sidebar-rename", "Work");
    await evaluate(`document.querySelector(".sidebar-rename").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); true`);
    await waitFor(async () => (await side()).entries.some((e) => e[0] === "Work" && e[2] === "true"));
    sb = await side();
    check("+ Add Group creates a group, selects it and the rename field takes the name (the tab title follows)", sb.entries.length === 6 && sb.title.startsWith("Work") || sb.title === "Work — My TODO List", sb.title);
    await click("#new-todo");
    await waitFor(async () => (await stored()).todos.length === 2);
    await sleep(200);
    d = await stored();
    const groupsStored = await evaluate(`chrome.storage.local.get("groups").then((g) => JSON.stringify(Object.values(g.groups).map((x) => [x.id, x.name])))`).then(JSON.parse);
    const workId = groupsStored.find((g) => g[1] === "Work")[0];
    check("+ New TODO in a group view creates the item in that group", d.todos.some((x) => x.groupId === workId) && (await ui()).rows.length === 1, JSON.stringify((await ui()).rows));
    await evaluate(`[...document.querySelectorAll(".sidebar-item")].find((e) => e.querySelector(".sidebar-name").textContent === "Inbox").click(); true`);
    await sleep(200);
    check("selecting the Inbox shows only its items", JSON.stringify((await ui()).rows) === '["Write report"]', JSON.stringify((await ui()).rows));
    await evaluate(`[...document.querySelectorAll(".sidebar-item")].find((e) => e.querySelector(".sidebar-name").textContent === "All Items").click(); true`);
    await sleep(200);
    check("All Items shows every item", (await ui()).rows.length === 2);
    await shot("sidebar.png");
    await click(".sidebar-toggle");
    await sleep(1500);                                              // uiState is written after a pause of one second
    await c.send("Page.reload");
    await waitFor(async () => (await side()).collapsed !== undefined);
    sb = await side();
    check("the collapsed sidebar and the selected view are remembered after a reload", sb.collapsed === "collapsed" && sb.entries.find((e) => e[2] === "true")[0] === "All Items", JSON.stringify(sb));
    await shot("sidebar-collapsed.png");

    // --- settings dialog (feature 3.5)
    await evaluate(`document.getElementById("settings").click(); true`);
    await waitFor(async () => evaluate(`document.querySelector("dialog.settings-dialog[open]") !== null`));
    await shot("settings.png");
    const sections = await evaluate(`JSON.stringify([...document.querySelectorAll(".settings-section h3")].map((h) => h.textContent))`).then(JSON.parse);
    check("the gear opens the Settings dialog with its sections", JSON.stringify(sections) === '["General","Editor","Undo","Views","Appearance","Data","About","Keyboard shortcuts"]', JSON.stringify(sections));
    await evaluate(`(() => { const s = document.querySelector('[data-setting="defaultPriority"] select'); s.value = "3"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    await evaluate(`(() => { const i = document.querySelector('[data-setting="autosaveDebounceMs"] input'); i.value = "3"; i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    await sleep(300);
    const prefs = await evaluate(`chrome.storage.local.get("settings").then((d) => JSON.stringify([d.settings.defaultPriority, d.settings.autosaveDebounceMs]))`).then(JSON.parse);
    const refused = await evaluate(`document.querySelector('[data-setting="autosaveDebounceMs"] .field-error').textContent`);
    check("a valid setting is saved at once; an out-of-range one is refused inline and not saved", prefs[0] === 3 && prefs[1] === 300000 && refused === "Enter a time between 5 seconds and 60 minutes.", JSON.stringify([prefs, refused]));
    await evaluate(`(() => { const s = document.querySelector('[data-setting="theme"] select'); s.value = "dark"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    await sleep(300);
    const dark = await evaluate(`JSON.stringify([document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor])`).then(JSON.parse);
    check("the theme setting forces the dark theme at once (data-theme and the real page color)", dark[0] === "dark" && dark[1] === "rgb(28, 28, 28)", JSON.stringify(dark));
    await shot("theme-dark.png");
    await evaluate(`(() => { const s = document.querySelector('[data-setting="theme"] select'); s.value = "light"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    await sleep(300);
    check("and the light theme even when the system is dark", (await evaluate(`getComputedStyle(document.body).backgroundColor`)) === "rgb(255, 255, 255)");

    // --- export (feature 3.7): capture the download link the page creates and read the file it points to
    await evaluate(`window.__dl = null; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute("download")) { window.__dl = { name: this.download, href: this.href }; return; } return click.call(this); }; true`);
    await evaluate(`document.querySelector(".settings-export").click(); true`);
    await waitFor(async () => evaluate(`window.__dl !== null`));
    const dl = await evaluate(`(async () => { const text = await (await fetch(window.__dl.href)).text(); const data = JSON.parse(text); return JSON.stringify({ name: window.__dl.name, keys: Object.keys(data), todos: Object.keys(data.todos).length, groups: Object.keys(data.groups).length, view: data.settings.virtualViews !== undefined, text: text.includes('"undoHistory"') || text.includes('"uiState"') || text.includes('"recovery"') }); })()`).then(JSON.parse);
    const countsNow = await evaluate(`chrome.storage.local.get(["todos", "groups", "meta"]).then((d) => JSON.stringify({ todos: Object.keys(d.todos).length, groups: Object.keys(d.groups).length, last: d.meta.lastExportedAt }))`).then(JSON.parse);
    check("Export downloads my-todo-backup-YYYY-MM-DD-HHmm.json with exactly the documented keys and all items and groups", /^my-todo-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(dl.name) && JSON.stringify(dl.keys) === '["schemaVersion","appVersion","exportedAt","todos","groups","settings"]' && dl.todos === countsNow.todos && dl.groups === countsNow.groups && !dl.text, JSON.stringify(dl));
    await sleep(300);
    const statusExport = await evaluate(`JSON.stringify([document.querySelector("#status-export button").textContent, document.querySelector("#status-export button").dataset.state])`).then(JSON.parse);
    check("the status bar shows the date of the last export (not due yet)", statusExport[0].startsWith("Last export: ") && statusExport[1] === "ok", JSON.stringify(statusExport));
    const lastText = await evaluate(`document.querySelector(".settings-data-last").textContent`);
    check("the export date is recorded and shown in Settings -> Data, and the toast names the file", countsNow.last !== null && lastText.startsWith("Last export:") && (await evaluate(`document.querySelector('.toast[data-key="backup"] .toast-text').textContent`)) === `Backup saved: ${dl.name}`, lastText);
    await evaluate(`document.querySelector("dialog.settings-dialog").dispatchEvent(new Event("cancel", { cancelable: true })); true`);
    await sleep(200);
    check("Escape closes the dialog and the focus returns to the gear", (await evaluate(`document.querySelector("dialog[open]") === null && document.activeElement.id === "settings"`)) === true);

    // --- import (features 3.8, 3.9) against the real chrome.storage: export -> Replace import -> identical data, backup kept -> restore
    const trip = await evaluate(`(async () => {
        const { StorageManager } = await import("./managers/storage-manager.js");
        const { createChromeAdapter } = await import("./core/chrome-adapter.js");
        const { ImportExportManager } = await import("./managers/import-export-manager.js");
        const storage = new StorageManager(createChromeAdapter("check-writer"), { writerId: "check-writer" });
        await storage.load();
        const manager = new ImportExportManager(storage);
        const read = async () => JSON.stringify(await chrome.storage.local.get(["todos", "groups"]));
        const text = manager.buildExport().text;
        const before = await read();
        const prepared = manager.prepareImport(text);
        const result = await manager.applyImport(prepared.prepared, { mode: "replace", importSettings: true });
        const after = await read();
        const info = manager.backupInfo();
        const restored = await manager.restoreBackup();
        const restoredData = await read();
        const bad = manager.prepareImport("{ not json");
        return JSON.stringify({ ok: result.ok, repairs: result.report.length, same: before === after, counts: result.counts, backup: info && info.counts, restored: restored.ok, restoredSame: before === restoredData, rejected: bad.ok === false && bad.reason });
    })()`).then(JSON.parse);
    check("a real export imported with Replace gives identical data without repairs, the pre-import backup is kept, and Restore puts it back", trip.ok === true && trip.repairs === 0 && trip.same && trip.counts.removed === 0 && trip.backup.todos === trip.counts.overwritten && trip.restored === true && trip.restoredSame && trip.rejected === "notJson", JSON.stringify(trip));

    // --- the result dialog (feature 3.10) in the real page, after an import with broken values (merge, so nothing is lost)
    const shownResult = await evaluate(`(async () => {
        const { StorageManager } = await import("./managers/storage-manager.js");
        const { SettingsManager } = await import("./managers/settings-manager.js");
        const { TodoManager } = await import("./managers/todo-manager.js");
        const { GroupManager } = await import("./managers/group-manager.js");
        const { createChromeAdapter } = await import("./core/chrome-adapter.js");
        const { ImportExportManager } = await import("./managers/import-export-manager.js");
        const { openImportResultDialog } = await import("./components/import-result-dialog.js");
        const storage = new StorageManager(createChromeAdapter("check-writer-2"), { writerId: "check-writer-2" });
        await storage.load();
        const manager = new ImportExportManager(storage);
        const data = manager.buildData();
        const first = Object.values(data.todos)[0];
        const broken = { ...first, id: "11111111-1111-4111-8111-111111111111", title: "Broken import item", color: "tomato", linkedItemIds: ["22222222-2222-4222-8222-222222222222"], urls: [{ id: "33333333-3333-4333-8333-333333333333", label: "", url: "example.org" }] };
        data.todos[broken.id] = broken;
        const prepared = manager.prepareImport(JSON.stringify(data));
        const outcome = await manager.applyImport(prepared.prepared, { mode: "merge" });
        const settings = new SettingsManager(storage);
        openImportResultDialog({ outcome, todos: new TodoManager(storage, settings), groups: new GroupManager(storage), restoreFlow: null });
        await new Promise((r) => setTimeout(r, 200));
        const d = document.querySelector("dialog[open]");
        return JSON.stringify({ ok: outcome.ok, title: d.querySelector("h2").textContent, counts: d.querySelector(".import-preview").textContent, notes: [...d.querySelectorAll(".import-notes li")].map((li) => li.textContent) });
    })()`).then(JSON.parse);
    await shot("import-result.png");
    // --- About and the privacy page (feature 3.12), real values
    await evaluate(`document.querySelector("dialog[open]")?.querySelector(".settings-dialog")?.close?.(); true`);
    await evaluate(`document.querySelectorAll("dialog[open]").forEach((d) => d.dispatchEvent(new Event("cancel", { cancelable: true }))); true`);
    await sleep(200);
    await evaluate(`document.getElementById("settings").click(); true`);
    await waitFor(async () => evaluate(`document.querySelector("dialog.settings-dialog[open] .about-version") !== null`));
    const about = await evaluate(`JSON.stringify({ version: document.querySelector(".about-version").textContent, items: document.querySelector(".about-items").textContent, size: document.querySelector(".about-size").textContent, link: document.querySelector(".about-privacy").href, shortcuts: document.querySelectorAll(".shortcut-list kbd").length })`).then(JSON.parse);
    check("Settings -> About shows the real version, counts, size and the privacy link; the shortcuts are listed", about.version === "1.0.0" && /^\d+$/.test(about.items) && /(B|KB|MB)$/.test(about.size) && about.link.endsWith("/app/privacy.html") && about.shortcuts > 15, JSON.stringify(about));
    await shot("settings-about.png");
    await evaluate(`document.querySelectorAll("dialog[open]").forEach((d) => d.dispatchEvent(new Event("cancel", { cancelable: true }))); true`);
    const privacyUrl = url.replace("/app/index.html", "/app/privacy.html");
    await fetch(`http://127.0.0.1:${port}/json/new?${privacyUrl}`, { method: "PUT" });
    const privacyTab = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === privacyUrl));
    const pc = await connect(privacyTab.webSocketDebuggerUrl);
    await sleep(800);
    const privacy = await pc.send("Runtime.evaluate", { expression: `JSON.stringify({ title: document.title, text: document.body.innerText })`, returnByValue: true }).then((r) => JSON.parse(r.result.result.value));
    pc.close();
    check("the privacy page opens inside the extension with its statements", privacy.title === "Privacy" && privacy.text.includes("No data leaves your device") && privacy.text.includes("30 days") && privacy.text.includes("no access to websites"), JSON.stringify(privacy).slice(0, 160));
    // --- tile view (feature 4.2) in the real page
    await evaluate(`document.querySelector(".mode-tiles").click(); true`);
    await sleep(300);
    const tilesState = await evaluate(`JSON.stringify({ cards: document.querySelectorAll(".tile").length, role: document.querySelector(".todo-tiles").getAttribute("role"), tableHidden: document.querySelector(".todo-table").parentElement.hidden, slider: !document.querySelector(".toolbar-size-wrap").hidden })`).then(JSON.parse);
    await shot("tiles.png");
    check("the tile mode shows the items as cards in a listbox, hides the table and shows the size slider", tilesState.cards >= 2 && tilesState.role === "listbox" && tilesState.tableHidden && tilesState.slider, JSON.stringify(tilesState));
    await evaluate(`document.querySelector(".mode-list").click(); true`);
    await sleep(200);
    check("and the list again", (await evaluate(`document.querySelector(".todo-tiles").parentElement.hidden && !document.querySelector(".todo-table").parentElement.hidden`)) === true);
    check("the result dialog lists every repair of the file in plain words", shownResult.ok && shownResult.title === "Import finished" && shownResult.notes.length >= 3 && shownResult.notes.some((n) => n.includes("“tomato”")) && shownResult.notes.some((n) => n.includes("“example.org” became “https://example.org”")) && shownResult.notes.some((n) => n.includes("does not exist was dropped")), JSON.stringify(shownResult));
    c.close();
} catch (error) {
    console.log("FAIL ", error.message);
    failed = true;
} finally {
    proc.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
