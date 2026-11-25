// Development-only: measures the cost of the safe write path on the 1,000-item fixture in real Edge, with the real
// chrome.storage.local, in a throw-away profile (plan 14.4 "Performance of the single key" and the section 21 targets
// as far as they exist in Phase 1). Prints a table and writes tools/measure-fixture-result.json.
// Usage: node tools/measure-fixture.mjs [items=1000] [runs=7]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const items = Number(process.argv[2] ?? 1000);
const runs = Number(process.argv[3] ?? 7);
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-measure-"));
const port = 9340;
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

const script = `
    const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
    const time = async (fn, runs) => { const t = []; for (let i = 0; i < runs; i++) { const s = performance.now(); await fn(i); t.push(performance.now() - s); } return { median: +median(t).toFixed(1), max: +Math.max(...t).toFixed(1) }; };
    const { createChromeAdapter } = await import("./core/chrome-adapter.js");
    const { StorageManager } = await import("./managers/storage-manager.js");
    const { UndoManager } = await import("./managers/undo-manager.js");
    const { runIntegrityCheck } = await import("./core/integrity-check.js");
    const { normalizeText, matchesPrefix } = await import("./utils/text-utils.js");
    const { findProblems, deleteItem } = await import("./core/relationship-rules.js");
    const { generateFixture, fixtureToStored, describeFixture } = await import("../tests/fixtures/generate-fixture.js");

    const area = chrome.storage.local;
    const fixture = generateFixture({ seed: 1, items: ${items} });
    const stored = fixtureToStored(fixture);
    const info = describeFixture(fixture);
    const result = { items: info.items, megabytes: +(info.bytes / 1048576).toFixed(2), runs: ${runs} };

    // wait for the app's own first start, then replace everything with the fixture
    for (let i = 0; i < 100; i++) { const s = await area.get("schemaVersion"); if (s.schemaVersion) break; await new Promise((r) => setTimeout(r, 50)); }
    await area.clear();
    // chrome.storage skips a write whose value did not change, so the honest cost needs a changed value each time
    result.rawSetUnchangedValue = await time(() => area.set({ todos: stored.todos }), ${runs});
    const copy = structuredClone(stored.todos);
    const firstId = Object.keys(copy)[0];
    result.rawSetChangedValue = await time((i) => { copy[firstId].comments = "raw " + i; return area.set({ todos: copy }); }, ${runs});
    await area.set(stored);

    const adapter = createChromeAdapter("measure");
    const manager = new StorageManager(adapter);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    result.firstLoad = await time(async () => { await new StorageManager(createChromeAdapter("measure")).load(); }, ${runs});
    await manager.load();
    const ids = Object.keys(manager.getAllTodos());
    const undo = new UndoManager(manager);

    result.editOneItem = await time((i) => manager.transaction((tx) => tx.putTodo({ ...tx.getTodo(ids[i * 7]), comments: "edited " + i }), { label: "edit" }), ${runs});
    // the same edit without the live-sync listener, to see what the onChanged event of a 2 MB key costs
    adapter.onChanged.removeListener(manager.onChangedListener);
    await sleep(500);
    result.editOneItemWithoutListener = await time((i) => manager.transaction((tx) => tx.putTodo({ ...tx.getTodo(ids[i * 7 + 3]), comments: "quiet " + i }), { label: "edit" }), ${runs});
    adapter.onChanged.addListener(manager.onChangedListener);
    await sleep(500);
    // where the time of one edit goes: the adapter calls versus the rest (planning, validation, freezing the cache)
    {
        const phases = { set: 0, get: 0 };
        const realSet = adapter.set; const realGet = adapter.get;
        adapter.set = async (x) => { const s = performance.now(); try { return await realSet(x); } finally { phases.set += performance.now() - s; } };
        adapter.get = async (x) => { const s = performance.now(); try { return await realGet(x); } finally { phases.get += performance.now() - s; } };
        const total = await time((i) => manager.transaction((tx) => tx.putTodo({ ...tx.getTodo(ids[i * 7 + 5]), comments: "phase " + i }), { label: "edit" }), ${runs});
        adapter.set = realSet; adapter.get = realGet;
        result.editBreakdown = { totalMedian: total.median, setAvgPerEdit: +(phases.set / ${runs}).toFixed(1), getAvgPerEdit: +(phases.get / ${runs}).toFixed(1) };
    }
    result.workingTodosClone = await time(() => manager.transaction((tx) => { tx.workingTodos(); }, { label: "clone" }), ${runs});
    result.undoOneStep = await time(async () => { await undo.undo(); }, ${runs});
    result.integrityCheckForced = await time(() => runIntegrityCheck(manager, { force: true }), ${runs});
    result.findProblemsAll = await time(() => { findProblems(manager.getAllTodos()); }, ${runs});
    result.deleteManyAndUndo = await time(async (i) => {
        // about 200 items deleted with their subtrees, links scrubbed: one user action, validated and written once
        await manager.transaction((tx) => {
            const working = tx.workingTodos();
            for (const id of ids.slice(100 + i * 60, 160 + i * 60)) {
                if (!working[id]) continue;
                const r = deleteItem(working, id, { children: "deleteDescendants" });
                for (const gone of r.removed) tx.deleteTodo(gone);
                for (const changed of r.changed) if (working[changed]) tx.putTodo(working[changed]);
            }
        }, { label: "delete many", lockTimeoutMs: 20000 });
        await undo.undo();
    }, 3);
    const todos = Object.values(manager.getAllTodos());
    result.searchPrefixAllFields = await time(() => { let n = 0; for (const t of todos) if (matchesPrefix(t.title, "arviz") || matchesPrefix(t.comments, "arviz") || t.urls.some((u) => matchesPrefix(u.url, "arviz"))) n++; return n; }, ${runs});
    result.normalizeAllTitlesAndComments = await time(() => { for (const t of todos) { normalizeText(t.title); normalizeText(t.comments); } }, ${runs});
    const ui = performance.now();
    await new Promise((r) => requestAnimationFrame(() => r()));
    result.frameAfterWork = +(performance.now() - ui).toFixed(1);
    result.storageBytesInUse = await area.getBytesInUse(null);
    return JSON.stringify(result);
`;

const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "about:blank"], { stdio: "ignore" });
let exit = 0;
try {
    const version = await waitFor(() => json("/json/version"));
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    const r = await c.send("Runtime.evaluate", { expression: `(async () => { ${script} })()`, awaitPromise: true, returnByValue: true, timeout: 300000 });
    c.close();
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "script failed");
    const data = JSON.parse(r.result.result.value);
    data.edge = version.Browser;
    data.measuredAt = new Date().toISOString();
    console.log(`Edge ${data.edge}, ${data.items} items, ${data.megabytes} MB of data, median of ${data.runs} runs (ms):`);
    for (const [name, value] of Object.entries(data)) if (value && typeof value === "object" && typeof value.median === "number") console.log(`  ${name.padEnd(30)} median ${String(value.median).padStart(7)}   max ${String(value.max).padStart(7)}`);
    console.log(`  edit breakdown (avg ms per edit): ${JSON.stringify(data.editBreakdown)}`);
    console.log(`  frame after the work: ${data.frameAfterWork} ms; bytes in use: ${data.storageBytesInUse}`);
    writeFileSync(join(import.meta.dirname, "measure-fixture-result.json"), JSON.stringify(data, null, 2));
} catch (error) {
    console.log("FAIL ", error.message);
    exit = 1;
} finally {
    proc.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(exit);
