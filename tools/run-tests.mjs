// Development-only: runs the test pages of extension/tests/ headless in Edge, with the extension
// loaded unpacked, and prints the results. Exit code 1 when a test fails.
// Usage: node tools/run-tests.mjs [page.html ...]   (default: test-runner.html todo-tests.html relationship-tests.html storage-tests.html)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const pages = process.argv.slice(2).length ? process.argv.slice(2)
    : ["test-runner.html", "todo-tests.html", "relationship-tests.html", "storage-tests.html"];
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-tests-"));
const port = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "about:blank"], { stdio: "ignore" });

const json = async (path, init) => (await fetch(`http://127.0.0.1:${port}${path}`, init)).json();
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

let failedTotal = 0;
try {
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const base = `chrome-extension://${new URL(sw.url).host}/tests/`;

    for (const name of pages) {
        const url = base + name;
        const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" })).json();
        const c = await connect(target.webSocketDebuggerUrl);
        // A page opened behind another tab gets throttled timers; the timer-heavy suites then crawl. Make it the visible, focused one.
        await c.send("Page.bringToFront");
        await c.send("Emulation.setFocusEmulationEnabled", { enabled: true });
        const value = await waitFor(async () => {
            const r = await c.send("Runtime.evaluate", { expression: "window.__testResults ? JSON.stringify(window.__testResults) : null", returnByValue: true });
            return r.result?.result?.value;
        }, 150000);
        const mode = await c.send("Runtime.evaluate", { expression: "document.querySelector('.test-mode')?.textContent ?? null", returnByValue: true });
        const tail = value ? null : await c.send("Runtime.evaluate", { expression: "'running: ' + (window.__currentTest ?? '(unknown)')", returnByValue: true });
        c.close();
        await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);

        if (!value) {
            console.log(`${name}: no result (page did not finish); the page ends with:\n${tail?.result?.result?.value ?? "(unreadable)"}`);
            failedTotal++; continue;
        }
        const data = JSON.parse(value);
        console.log(`${name} [${mode.result?.result?.value}]: ${data.passed} passed, ${data.failed} failed, ${data.skipped} skipped`);
        for (const r of data.results) if (r.status === "fail") { console.log(`  FAIL ${r.name}\n    ${r.message}`); }
        for (const r of data.results) if (r.status === "skip") console.log(`  skip ${r.name} (${r.reason})`);
        failedTotal += data.failed;
    }
} finally {
    proc.kill();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(failedTotal === 0 ? 0 : 1);
