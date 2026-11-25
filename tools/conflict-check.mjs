// Development-only: conflicts between two real tabs (feature 2.10, AC-48), in a throw-away profile with the real
// chrome.storage.local and its onChanged events: a change in tab B while tab A has unsaved edits shows the banner;
// Keep my version / Load their version / Compare; and a deletion in tab B offers Restore with my text.
// Usage: node tools/conflict-check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-conflict-"));
if (outDir) mkdirSync(outDir, { recursive: true });
const port = 9344;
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

// A handle on one app tab.
// Tabs with the same URL are told apart by their target id: the list order of /json is not stable.
const knownTabs = new Set();
async function openApp(url) {
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url && !knownTabs.has(t.id)));
    knownTabs.add(page.id);
    const c = await connect(page.webSocketDebuggerUrl);
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 700, deviceScaleFactor: 1, mobile: false });
    await c.send("Page.bringToFront");
    const evaluate = async (expression) => (await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    return {
        evaluate,
        click: (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`),
        type: (selector, value) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`),
        ui: () => evaluate(`JSON.stringify({ title: document.getElementById("editor-title") ? document.getElementById("editor-title").value : null,
            comments: document.getElementById("editor-comments") ? document.getElementById("editor-comments").value : null,
            selection: document.getElementById("app-body").dataset.selection, rows: [...document.querySelectorAll(".todo-body .item-row .item-title")].map((e) => e.textContent),
            banner: document.querySelector('.banner[data-id="edit-conflict"]') ? [...document.querySelectorAll('.banner[data-id="edit-conflict"] button')].map((b) => b.textContent) : null,
            saveHidden: document.querySelector(".editor-save") ? document.querySelector(".editor-save").hidden : null,
            indicator: document.querySelector(".save-indicator") ? document.querySelector(".save-indicator").textContent : null,
            toasts: [...document.querySelectorAll(".toast")].map((t) => t.textContent) })`).then(JSON.parse),
        shot: async (name) => { if (!outDir) return; const r = await c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(outDir, name), Buffer.from(r.result.data, "base64")); },
        close: () => c.close()
    };
}

try {
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    const A = await openApp(url);
    await waitFor(async () => (await A.evaluate(`document.getElementById("new-todo") && !document.getElementById("new-todo").disabled`)));
    await A.click("#new-todo");
    await waitFor(async () => (await A.ui()).rows.length === 1);
    await A.type("#editor-title", "Shared item");
    await A.click(".editor-save");
    await waitFor(async () => (await A.ui()).indicator === "All changes saved");

    const B = await openApp(url);
    await waitFor(async () => (await B.ui()).rows.length === 1);
    await B.click(".todo-body .item-row");
    await waitFor(async () => (await B.ui()).title === "Shared item");

    // --- 1. A changed item without unsaved edits in A is simply shown
    await B.type("#editor-comments", "note from B");
    await B.click(".editor-save");
    await waitFor(async () => (await A.ui()).comments === "note from B", 8000);
    let a = await A.ui();
    check("a change in tab B shows up in tab A at once when A has no unsaved edits (no banner)", a.comments === "note from B" && a.banner === null);

    // --- 2. unsaved edits in A + a change in B = conflict
    await A.type("#editor-title", "Title typed in A");
    await B.type("#editor-title", "Title typed in B");
    await B.click(".editor-save");
    await waitFor(async () => (await A.ui()).banner !== null, 8000);
    a = await A.ui();
    check("the banner offers the three choices, Save is replaced, and the indicator says so", JSON.stringify(a.banner) === '["Keep my version","Load their version","Compare"]' && a.saveHidden === true && a.indicator === "Changed in another tab — choose how to continue", JSON.stringify(a));
    check("my unsaved text is still in tab A", a.title === "Title typed in A");
    await A.shot("conflict-banner.png");
    const stored = await A.evaluate(`chrome.storage.local.get("todos").then((d) => Object.values(d.todos)[0].title)`);
    check("nothing of tab A was written while the conflict waits", stored === "Title typed in B", stored);

    // --- 3. Load their version
    await A.click(".conflict-load");
    await waitFor(async () => (await A.ui()).banner === null);
    a = await A.ui();
    check("Load their version drops my edits, shows tab B's title and removes the banner", a.title === "Title typed in B" && a.saveHidden === false, JSON.stringify(a));

    // --- 4. Keep my version
    await A.type("#editor-title", "Mine wins");
    await B.type("#editor-comments", "B changes again");
    await B.click(".editor-save");
    await waitFor(async () => (await A.ui()).banner !== null, 8000);
    await A.click(".conflict-keep");
    await waitFor(async () => (await A.evaluate(`chrome.storage.local.get("todos").then((d) => Object.values(d.todos)[0].title)`)) === "Mine wins", 8000);
    const kept = await A.evaluate(`chrome.storage.local.get("todos").then((d) => JSON.stringify(Object.values(d.todos)[0]))`).then(JSON.parse);
    check("Keep my version writes my edits over theirs", kept.title === "Mine wins" && kept.comments === "note from B", JSON.stringify([kept.title, kept.comments]));
    await waitFor(async () => (await B.ui()).title === "Mine wins", 8000);
    check("and tab B follows", (await B.ui()).title === "Mine wins");

    // --- 5. deleted in B while A has unsaved text
    await A.type("#editor-comments", "words that must not be lost");
    await B.click(".editor-delete");
    await waitFor(async () => B.evaluate(`document.querySelector("dialog[open]") !== null`));
    await B.evaluate(`[...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Delete").click(); true`);
    await waitFor(async () => (await A.ui()).selection === "none", 8000);
    a = await A.ui();
    check("the deletion in tab B closes the editor in tab A and offers Restore with my text", a.toasts.some((t) => t.includes("This item was deleted in another tab") && t.includes("Restore with my text")), JSON.stringify(a.toasts));
    await A.shot("conflict-deleted.png");
    await A.evaluate(`document.querySelector('.toast[data-key="deleted-elsewhere"] .toast-action').click(); true`);
    await waitFor(async () => (await A.ui()).title === "Mine wins");
    a = await A.ui();
    check("Restore with my text creates the item again with my text and opens it", a.comments === "words that must not be lost" && a.rows.length === 1, JSON.stringify([a.title, a.comments, a.rows]));
    await waitFor(async () => (await B.ui()).rows.length === 1, 8000);
    check("tab B sees the restored item", (await B.ui()).rows[0] === "Mine wins");

    // --- 6. recovery entries (feature 2.11): a conflict that is never decided leaves the text behind, offered at the next start
    const metaRecovery = () => A.evaluate(`chrome.storage.local.get("meta").then((d) => JSON.stringify((d.meta && d.meta.recovery) || []))`).then(JSON.parse);
    await A.click(".todo-body .item-row");
    await waitFor(async () => (await A.ui()).title === "Mine wins");
    await B.click(".todo-body .item-row");
    await waitFor(async () => (await B.ui()).title === "Mine wins");
    await A.type("#editor-comments", "text typed in A during a conflict");
    await B.type("#editor-comments", "text typed in B");
    await B.click(".editor-save");
    await waitFor(async () => (await A.ui()).banner !== null, 8000);
    await waitFor(async () => (await metaRecovery()).length === 1, 8000);
    let entries = await metaRecovery();
    check("the conflict banner is shown with a recovery entry holding my text", entries.length === 1 && entries[0].reason === "conflict" && entries[0].fields.comments === "text typed in A during a conflict", JSON.stringify(entries.map((e) => [e.reason, e.fields.comments])));
    await A.evaluate(`location.reload(); true`);                      // the tab is closed without choosing
    await sleep(1500);
    const offer = await waitFor(async () => {
        const state = JSON.parse(await A.evaluate(`JSON.stringify({ banners: [...document.querySelectorAll('.banner[data-id^="recovery-"]')].map((b) => ({ text: b.querySelector(".banner-text").textContent, buttons: [...b.querySelectorAll("button")].map((x) => x.textContent) })) })`));
        return state.banners.length > 0 ? state : null;
    }, 10000);
    check("at the next start the text is offered; the item changed since, so there is no plain Restore", offer !== null && offer.banners[0].text.includes("Recovered unsaved text for “Mine wins”") && offer.banners[0].text.includes("changed since") && JSON.stringify(offer.banners[0].buttons) === '["Restore as a new item","Copy text","Discard"]', JSON.stringify(offer));
    await A.shot("recovery-offer.png");
    await A.evaluate(`document.querySelector('.banner[data-id^="recovery-"] button').click(); true`);
    await waitFor(async () => (await A.ui()).rows.length === 2, 8000);
    const finalState = await A.evaluate(`chrome.storage.local.get(["todos", "meta"]).then((d) => JSON.stringify({ comments: Object.values(d.todos).map((t) => t.comments).sort(), recovery: d.meta.recovery.length }))`).then(JSON.parse);
    check("Restore as a new item keeps the changed item and creates a new one with my text; the entry is gone", finalState.recovery === 0 && finalState.comments.includes("text typed in A during a conflict") && finalState.comments.includes("text typed in B"), JSON.stringify(finalState));
    A.close(); B.close();
} catch (error) {
    console.log("FAIL ", error.message);
    failed = true;
} finally {
    proc.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
