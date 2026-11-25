// Development-only: makes the store screenshots of tools/store-listing.md (1280 x 800) from the 1,000-item fixture in the REAL app in
// headless Edge, throw-away profile. Writes tools/store-screenshots/*.png (not shipped).
// Usage: node tools/store-screenshots.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const outDir = join(import.meta.dirname, "store-screenshots");
mkdirSync(outDir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "todo-shots-"));
const port = 9380;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
async function waitFor(fn, ms = 30000) {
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
async function evaluate(c, expression) {
    const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result.result.value;
}

const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1280,800", "about:blank"], { stdio: "ignore" });
let exit = 0;
try {
    await waitFor(() => json("/json/version"));
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    await c.send("Page.enable"); await c.send("Runtime.enable");
    await c.send("Page.bringToFront");
    // a 1707 x 1067 layout captured at scale 0.75 gives exactly 1280 x 800 pixels, with more room for the table than a 1280 px layout
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1707, height: 1067, deviceScaleFactor: 0.75, mobile: false });
    // the data: the fixture, with the first-start hint already dismissed so it does not cover the screenshots
    await evaluate(c, `(async () => {
        const { generateFixture, fixtureToStored } = await import("../tests/fixtures/generate-fixture.js");
        const area = chrome.storage.local;
        for (let i = 0; i < 100; i++) { const s = await area.get("schemaVersion"); if (s.schemaVersion) break; await new Promise((r) => setTimeout(r, 50)); }
        const stored = fixtureToStored(generateFixture({ seed: 1, items: 1000 }));
        stored.settings = { ...stored.settings, hintsDismissed: true };
        await area.clear(); await area.set(stored); return true; })()`);
    const load = async () => { await c.send("Page.navigate", { url }); await waitFor(() => evaluate(c, `document.querySelectorAll(".item-row").length > 0 && document.getElementById("new-todo")?.disabled === false`)); await sleep(500); };
    const theme = (scheme) => c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    const shot = async (name) => { await sleep(500); const r = await c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(outDir, name), Buffer.from(r.result.data, "base64")); console.log("saved", name); };
    const click = (selector) => evaluate(c, `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.click(); return true; })()`);
    // an item that has subitems and links, so the editor and the panel show relationships
    const rich = await evaluate(c, `(async () => { const d = await chrome.storage.local.get("todos"); const list = Object.values(d.todos); const parent = list.filter((t) => list.some((k) => k.parentId === t.id) && t.linkedItemIds.length > 0).sort((a, b) => b.linkedItemIds.length - a.linkedItemIds.length)[0] ?? list[0]; return JSON.stringify({ id: parent.id, group: parent.groupId }); })()`).then(JSON.parse);
    const openRich = async () => {
        await click(`.sidebar-item[data-key="group:${rich.group}"]`); await sleep(500);
        await evaluate(c, `(() => { const r = document.querySelector('.todo-body .item-row[data-id="${rich.id}"]'); if (r) { r.scrollIntoView({ block: "center" }); r.click(); } return !!r; })()`);
        await sleep(600);
    };

    await theme("light"); await load();
    await openRich(); await shot("01-table-light.png");
    await evaluate(c, `(() => { document.querySelector(".mode-tiles")?.click(); return true; })()`); await sleep(400);
    await theme("dark"); await shot("02-tiles-dark.png");
    await evaluate(c, `(() => { document.querySelector(".mode-list")?.click(); return true; })()`); await sleep(300);
    await theme("light");
    await openRich();
    // expand the nested tree of the open item, if it has a toggle
    await evaluate(c, `(() => { const r = document.querySelector('.todo-body .item-row[data-id="${rich.id}"] .row-toggle'); if (r && r.textContent.trim() === "▸") r.click(); return true; })()`);
    await shot("03-tree-relationships.png");
    await click("#settings"); await shot("04-settings-light.png");
    await evaluate(c, `(() => { document.querySelector("dialog[open]")?.close(); return true; })()`);
    await theme("dark"); await load(); await openRich(); await shot("05-table-dark.png");
    c.close();
} catch (error) {
    console.log("FAIL ", error.message);
    exit = 1;
} finally {
    proc.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(exit);
