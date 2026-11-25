// Development-only: checks the REAL storage path in Edge (core/chrome-adapter.js + StorageManager on
// chrome.storage.local), including AC-26: data written in one Edge run is still there after Edge is closed
// and started again. It uses a throw-away browser profile in the temp folder, never your own profile.
// Usage: node tools/persistence-check.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-persist-"));
const port = 9336;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
async function waitFor(fn, ms = 20000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(200); }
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

// Starts Edge on the profile, runs `script` (async function body source) in the app page, returns its value, closes Edge.
async function run(script) {
    const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
        `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "about:blank"], { stdio: "ignore" });
    try {
        const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
        if (!sw) throw new Error("the extension did not load");
        const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
        await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
        const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
        const c = await connect(page.webSocketDebuggerUrl);
        const r = await c.send("Runtime.evaluate", { expression: `(async () => { ${script} })()`, awaitPromise: true, returnByValue: true });
        c.close();
        if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "script failed");
        return r.result.result.value;
    } finally {
        proc.kill();
        await sleep(1500);
    }
}

const header = `
    const { createChromeAdapter } = await import("./core/chrome-adapter.js");
    const { StorageManager } = await import("./managers/storage-manager.js");
    const { createGroup } = await import("./models/group-model.js");
    const { createTodo } = await import("./models/todo-model.js");
    const manager = new StorageManager(createChromeAdapter("persistence-check"));
    // The app page runs its own startup (first start, integrity check) when it opens; wait until it is done.
    const settle = async () => {
        for (let i = 0; i < 100; i++) {
            const { meta, schemaVersion } = await chrome.storage.local.get(["meta", "schemaVersion"]);
            if (schemaVersion && meta && meta.checkedRevision === meta.revision) return;
            await new Promise((r) => setTimeout(r, 50));
        }
    };
    await settle();
`;

let failed = false;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`); if (!ok) failed = true; };

try {
    // Run 1: first start, write data through the real adapter, two transactions, a failed validation.
    const first = JSON.parse(await run(`${header}
        const firstStart = await chrome.storage.local.get(null);      // what the app's own first start wrote
        const { empty } = await manager.load();
        const startRevision = manager.getRevision();
        const group = createGroup({ name: "Persisted group", sortOrder: 2048 });
        const todo = createTodo({ groupId: group.id, title: "Persisted item", comments: "survives a restart", sortOrder: 1024 });
        await manager.transaction((tx) => { tx.putGroup(group); tx.putTodo(todo); tx.setSetting("defaultView", "tiles"); }, { label: "seed" });
        await manager.transaction((tx) => { const t = tx.getTodo(todo.id); t.title = "Persisted item (edited)"; tx.putTodo(t); }, { label: "edit" });
        let code = null;
        try { await manager.transaction((tx) => { const t = tx.getTodo(todo.id); t.title = ""; tx.putTodo(t); }); } catch (e) { code = e.code; }
        const stored = await chrome.storage.local.get(null);
        return JSON.stringify({ empty, startRevision, firstStart: { groups: Object.values(firstStart.groups ?? {}).map((g) => g.name), todos: Object.keys(firstStart.todos ?? {}).length,
            schemaVersion: firstStart.schemaVersion, defaultGroupOk: Object.hasOwn(firstStart.groups ?? {}, firstStart.settings?.defaultGroupId), hints: firstStart.settings?.hintsDismissed, undo: (firstStart.undoHistory ?? []).length },
            todoId: todo.id, groupId: group.id, revision: manager.getRevision(), code, keys: Object.keys(stored).sort(), history: stored.undoHistory.map((e) => e.label) });
    `));
    check("AC-65: the app's first start created the Inbox group, schema version and settings, and no sample data",
        first.empty === false && JSON.stringify(first.firstStart.groups) === JSON.stringify(["Inbox"]) && first.firstStart.todos === 0 && first.firstStart.schemaVersion === 1
        && first.firstStart.defaultGroupOk === true && first.firstStart.hints === false && first.firstStart.undo === 0, JSON.stringify(first.firstStart));
    check("two transactions each wrote one revision", first.revision === first.startRevision + 2, `revision ${first.startRevision} -> ${first.revision}`);
    check("a refused change is a VALIDATION error", first.code === "VALIDATION", first.code);
    check("stored keys", JSON.stringify(first.keys) === JSON.stringify(["groups", "meta", "schemaVersion", "settings", "todos", "undoHistory"]), first.keys.join(","));
    check("undo entries recorded", JSON.stringify(first.history) === JSON.stringify(["seed", "edit"]));

    // Run 2: Edge started again on the same profile (AC-26).
    const second = JSON.parse(await run(`${header}
        const { empty } = await manager.load();
        const todo = manager.getTodo(${JSON.stringify(first.todoId)});
        const lock = await navigator.locks.query();
        return JSON.stringify({ empty, title: todo?.title, comments: todo?.comments, group: manager.getGroup(${JSON.stringify(first.groupId)})?.name,
            view: manager.getSettings().defaultView, revision: manager.getRevision(), writer: manager.getMeta().writerId, held: lock.held.length });
    `));
    check("AC-26: data survives closing and reopening Edge", second.empty === false && second.title === "Persisted item (edited)" && second.comments === "survives a restart");
    check("AC-26: group and settings survive", second.group === "Persisted group" && second.view === "tiles");
    check("revision and writer id survive", second.revision >= first.revision && typeof second.writer === "string" && second.writer.length === 36, `revision ${second.revision}`);
    check("no lock is left held", second.held === 0);

    // Run 3: two tabs on the real storage. The second tab's write must reach the first without reload.
    const third = JSON.parse(await run(`${header}
        const { EVENTS } = await import("./core/constants.js");
        const { createEventBus } = await import("./core/event-bus.js");
        await manager.load();
        const eventsB = createEventBus();
        const seen = [];
        eventsB.on(EVENTS.STORAGE_SYNCED, (d) => seen.push(d));
        const tabB = new StorageManager(createChromeAdapter("tab-b"), { events: eventsB });
        await tabB.load();
        const id = ${JSON.stringify(first.todoId)};
        const revisionBefore = manager.getRevision();
        const started = performance.now();
        await manager.transaction((tx) => { const t = tx.getTodo(id); t.comments = "written by tab A"; tx.putTodo(t); }, { label: "A" });
        while (tabB.getTodo(id).comments !== "written by tab A" && performance.now() - started < 1500) await new Promise((r) => setTimeout(r, 10));
        const reached = tabB.getTodo(id).comments === "written by tab A";
        const ms = Math.round(performance.now() - started);
        // concurrent writes from both tabs: no lost update
        const bump = (m) => m.transaction((tx) => { const t = tx.getTodo(id); t.priority = Math.min(4, t.priority + 1); t.sortOrder += 1; tx.putTodo(t); }, { label: "bump" });
        await Promise.all([bump(manager), bump(tabB), bump(manager), bump(tabB)]);
        await new Promise((r) => setTimeout(r, 100));
        const stored = (await chrome.storage.local.get(["todos", "meta"]));
        return JSON.stringify({ revisionBefore, reached, ms, syncedA: manager.stats.remoteApplied, reloadsA: manager.stats.reloads, sortOrder: stored.todos[id].sortOrder, revision: stored.meta.revision, aSees: manager.getTodo(id).sortOrder, bSees: tabB.getTodo(id).sortOrder });
    `));
    check("a write in tab A reaches tab B without a reload", third.reached === true, `${third.ms} ms`);
    check("tab A did not reload its own write", third.reloadsA === 0 && third.syncedA >= 0);
    check("four concurrent writes from two tabs, none lost", third.sortOrder === 1024 + 4 && third.revision === third.revisionBefore + 5, `sortOrder ${third.sortOrder}, revision ${third.revisionBefore} -> ${third.revision} (1 + 4 writes)`);
    check("both tabs show the final value", third.aSees === third.sortOrder && third.bSees === third.sortOrder);
} catch (error) {
    console.log("FAIL ", error.message);
    failed = true;
} finally {
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
