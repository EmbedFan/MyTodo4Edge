// Development-only: measures the section 21 targets of the plan on the 1,000-item fixture in the REAL app page in headless Edge
// (real chrome.storage.local, throw-away profile, never your own profile): open the application, select an item, change group,
// search, a drag step, and how long the main thread is blocked. Prints a table and writes tools/measure-ui-result.json.
// Usage: node tools/measure-ui.mjs [items=1000] [runs=7]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const items = Number(process.argv[2] ?? 1000);
const runs = Number(process.argv[3] ?? 7);
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-ui-"));
const port = 9356;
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
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === "Runtime.exceptionThrown" || (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")) (globalThis.pageErrors ??= []).push(JSON.stringify(m.params).slice(0, 1500)); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
        ws.onopen = () => res({ send: (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), close: () => ws.close() });
        ws.onerror = rej;
    });
}
async function evaluate(c, expression) {
    const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout: 120000 });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result.result.value;
}

// Runs in the app page after the data is loaded. Every time is "until the next frame after the change is painted".
const measure = `(async () => {
    const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
    const stat = (list) => ({ median: +median(list).toFixed(1), max: +Math.max(...list).toFixed(1) });
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const until = async (fn, ms = 5000) => { const end = performance.now() + ms; while (performance.now() < end) { if (fn()) return true; await new Promise((r) => requestAnimationFrame(r)); } return false; };
    const rows = () => [...document.querySelectorAll("#area-workspace .item-row")].filter((r) => r.offsetParent !== null);
    const longTasks = []; new PerformanceObserver((l) => longTasks.push(...l.getEntries().map((e) => +e.duration.toFixed(0)))).observe({ type: "longtask", buffered: true });
    const result = { rowsInDom: rows().length, domNodes: document.getElementsByTagName("*").length };

    // select an item: click a row -> the editor shows its title
    const select = [], selectSync = [];
    for (let i = 0; i < ${runs}; i++) {
        const row = rows()[(10 + i * 7) % Math.min(50, rows().length)]; const id = row.dataset.id; const title = row.querySelector(".item-title").textContent;
        const start = performance.now(); row.click(); selectSync.push(performance.now() - start);
        await frame();
        select.push(performance.now() - start);
    }
    result.selectItem = stat(select); result.selectItemSyncPart = stat(selectSync);

    // change group: click the other groups of the sidebar one after the other
    const groups = [...document.querySelectorAll(".sidebar-item")].filter((b) => b.dataset.key?.startsWith("group:"));
    const changeGroup = [];
    for (let i = 0; i < ${runs}; i++) {
        const button = groups[i % groups.length]; const before = rows().map((r) => r.dataset.id).join(",");
        const start = performance.now(); button.click();
        await frame();
        changeGroup.push(performance.now() - start);
    }
    result.changeGroup = stat(changeGroup);

    // all items view, then search
    const all = [...document.querySelectorAll(".sidebar-item")].find((b) => b.dataset.key && !b.dataset.key.startsWith("group:"));
    all?.click(); await frame();
    const input = document.getElementById("search"); const search = [];
    for (const word of ["arviz", "report", "alma", "meeting", "xq", "test", "doc"].slice(0, ${runs})) {
        input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); await frame();
        const start = performance.now(); input.value = word; input.dispatchEvent(new Event("input", { bubbles: true }));
        await frame(); search.push(performance.now() - start);
    }
    result.search = stat(search);
    input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); await frame();

    // a drag step: dragstart and 20 dragover events on other rows (the time of the handlers, then the next frame)
    const drag = [];
    for (let i = 0; i < ${runs}; i++) {
        const list = rows(); const from = list[5 + i]; const dt = new DataTransfer();
        const start = performance.now();
        from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
        for (let k = 0; k < 20; k++) list[30 + k].dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: 200, clientY: 10 }));
        const handlers = performance.now() - start; await frame();
        from.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: dt }));
        drag.push(handlers);
    }
    result.dragStartAnd20Overs = stat(drag);

    result.longTasksMs = longTasks;
    result.rowsAfter = rows().length;
    return JSON.stringify(result);
})()`;

const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1400,900", "about:blank"], { stdio: "ignore" });
let exit = 0;
try {
    const version = await waitFor(() => json("/json/version"));
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    let page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    let c = await connect(page.webSocketDebuggerUrl);
    await c.send("Page.enable");
    await c.send("Runtime.enable");

    console.error("loaded the app page");
    // 1. seed the fixture through the app's own origin
    await evaluate(c, `(async () => {
        const { generateFixture, fixtureToStored } = await import("../tests/fixtures/generate-fixture.js");
        const area = chrome.storage.local;
        for (let i = 0; i < 100; i++) { const s = await area.get("schemaVersion"); if (s.schemaVersion) break; await new Promise((r) => setTimeout(r, 50)); }
        await area.clear(); await area.set(fixtureToStored(generateFixture({ seed: 1, items: ${items} }))); return true; })()`);

    console.error("seeded");
    // 2. open the application: from the navigation to the moment every row is in the DOM and painted
    await c.send("Page.navigate", { url }); await sleep(4000);
    console.error("ERRORS", (globalThis.pageErrors ?? []).join("\n")); console.error("DEBUG", await evaluate(c, `JSON.stringify({rows: document.querySelectorAll(".item-row").length, newDisabled: document.getElementById("new-todo")?.disabled, body: document.body.innerText.slice(0,400)})`));
    const opens = [];
    for (let i = 0; i < Math.min(runs, 5); i++) {
        await c.send("Page.navigate", { url: "about:blank" }); await sleep(300);
        await c.send("Page.navigate", { url });
        await waitFor(async () => (await evaluate(c, "document.readyState")) === "complete");
        opens.push(await evaluate(c, `(async () => { const end = performance.now() + 20000; while (performance.now() < end) { if (document.querySelectorAll(".item-row").length > 0 && document.getElementById("new-todo")?.disabled === false) break; await new Promise((r) => requestAnimationFrame(r)); } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now(); })()`));
    }
    const sorted = [...opens].sort((a, b) => a - b);
    const data = { items, runs, openApplication: { median: +sorted[Math.floor(sorted.length / 2)].toFixed(0), max: +Math.max(...opens).toFixed(0) } };

    console.error("opened", JSON.stringify(opens));
    if (process.env.PROBE) { for (const [name, expr] of [["dom", `JSON.stringify({ws: document.querySelectorAll("#area-workspace .item-row").length, vis: [...document.querySelectorAll("#area-workspace .item-row")].filter(r=>r.offsetParent!==null).length, any: document.querySelectorAll(".item-row").length, tiles: document.querySelectorAll(".tile").length, cls: [...new Set([...document.querySelectorAll(".item-row")].map(r=>r.parentElement.className))]})`],["clickRow", `(()=>{const r=document.querySelectorAll(".item-row")[10];const s=performance.now();r.click();return performance.now()-s})()`],["clickGroup", `(()=>{const b=[...document.querySelectorAll(".sidebar-item")][5];const s=performance.now();b.click();return performance.now()-s})()`],["search", `(()=>{const i=document.getElementById("search");const s=performance.now();i.value="arviz";i.dispatchEvent(new Event("input",{bubbles:true}));return performance.now()-s})()`]]) console.error("PROBE", name, await evaluate(c, expr)); }
    // 3. the interactions on the loaded page
    Object.assign(data, JSON.parse(await evaluate(c, measure)));
    data.edge = version.Browser;
    data.measuredAt = new Date().toISOString();
    const targets = { openApplication: 1000, selectItem: 100, changeGroup: 200, search: 200 };
    console.log(`Edge ${data.edge}, ${data.items} items, ${data.rowsInDom} rows in the DOM, ${data.domNodes} nodes (ms; median of ${runs}):`);
    for (const key of ["openApplication", "selectItem", "selectItemSyncPart", "changeGroup", "search", "dragStartAnd20Overs"]) {
        const v = data[key]; const target = targets[key];
        console.log(`  ${key.padEnd(22)} median ${String(v.median).padStart(7)}   max ${String(v.max).padStart(7)}${target ? `   target ${target}  ${v.median <= target ? "OK" : "OVER"}` : ""}`);
    }
    console.log(`  long tasks (>50 ms): ${JSON.stringify(data.longTasksMs)}`);
    writeFileSync(join(import.meta.dirname, "measure-ui-result.json"), JSON.stringify(data, null, 2));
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
