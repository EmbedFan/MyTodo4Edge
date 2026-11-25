// Development-only: checks the error handler in real Edge (AC-88, AC-87), in a throw-away profile.
//  1. an uncaught error and an unhandled rejection show the "Something went wrong" banner and change no stored data
//  2. the extension is reloaded while the app tab is open: the tab shows the "updated" banner and disables editing
// Usage: node tools/error-check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-error-"));
if (outDir) mkdirSync(outDir, { recursive: true });
const port = 9341;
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
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1280,500", "about:blank"], { stdio: "ignore" });
try {
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const extId = new URL(sw.url).host;
    const url = `chrome-extension://${extId}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 500, deviceScaleFactor: 1, mobile: false });
    const withTimeout = (promise, ms = 5000) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), ms))]);
    const evaluate = async (expression) => (await withTimeout(c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })))?.result?.result?.value;
    const shot = async (name) => { if (!outDir) return; const r = await c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(outDir, name), Buffer.from(r.result.data, "base64")); };
    const banners = () => evaluate(`JSON.stringify([...document.querySelectorAll("#banners .banner[data-id]")].map((b) => ({ id: b.dataset.id, role: b.getAttribute("role"), text: b.querySelector(".banner-text").textContent, buttons: [...b.querySelectorAll("button")].map((x) => x.textContent) })))`).then(JSON.parse);
    await waitFor(async () => (await evaluate(`document.getElementById("status-counts").textContent`)).startsWith("0 items"));
    const stored = () => evaluate(`chrome.storage.local.get(null).then((d) => JSON.stringify(d))`);
    const before = await stored();
    check("no error banner while everything works (the first-start hint strip is not an error banner)", (await banners()).length === 0);

    // 1. unexpected errors
    await evaluate(`setTimeout(() => { throw new Error("boom \\"private title\\" https://example.com/x"); }, 0); true`);
    const first = await waitFor(async () => (await banners()).find((b) => b.id === "unexpected-error"));
    check("an uncaught error shows the banner (role alert, Reload / Copy details / Dismiss)", Boolean(first) && first.role === "alert" && first.text === "Something went wrong. Your data is safe." && first.buttons.join() === "Reload,Copy details,Dismiss", JSON.stringify(first));
    await shot("error-banner.png");
    await evaluate(`Promise.reject(new Error("rejected")); true`);
    await sleep(300);
    check("an unhandled rejection keeps one banner", (await banners()).filter((b) => b.id === "unexpected-error").length === 1);
    check("no data was written by the error path", (await stored()) === before);
    check("the app is still usable (status bar intact)", (await evaluate(`document.getElementById("status-counts").textContent`)).startsWith("0 items"));
    await evaluate(`document.querySelector("#banners [data-id=unexpected-error] button:last-child").click(); true`);
    check("Dismiss removes the banner", (await banners()).length === 0);

    // 2. (not automated) The extension reloading under an open tab cannot be reproduced here: Edge closes the extension's own
    //    tabs when chrome.runtime.reload() runs, so there is no tab left with an invalid context to look at. The update banner is
    //    covered by the stub tests, the real-DOM tests in extension/tests/suites/error-handler.test.js and the manual checklist (AC-87).
    console.log("SKIP  the update banner needs a real extension update; see the manual checklist (AC-87)");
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
