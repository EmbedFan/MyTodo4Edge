// Development-only: runs the six Phase 1 compatibility checks (plan 2.2) in a real Edge
// with extension/ loaded unpacked, driving it over the DevTools protocol. Nothing is shipped.
// Usage: node tools/compat-check.mjs [path-to-msedge.exe]
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const edge = process.argv[2] || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-compat-"));
const downloads = join(profile, "dl");
mkdirSync(downloads);
const port = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edge, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch",
    "--no-first-run", "--allow-file-access-from-files", "about:blank"
], { stdio: "ignore" });

async function json(path) { return (await fetch(`http://127.0.0.1:${port}${path}`)).json(); }
async function waitFor(fn, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(250); }
    return null;
}
function connect(url) {
    return new Promise((res, rej) => {
        const ws = new WebSocket(url); let id = 0; const pending = new Map();
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
        ws.onopen = () => res({
            send: (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }),
            close: () => ws.close()
        });
        ws.onerror = rej;
    });
}
async function evaluate(client, expression) {
    const r = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description || "exception" };
    return r.result?.result?.value;
}

const results = {};
try {
    const version = await waitFor(() => json("/json/version"));
    results.edgeVersion = version.Browser;
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("extension service worker not found (extension did not load)");
    const extId = new URL(sw.url).host;
    const appUrl = `chrome-extension://${extId}/app/index.html`;
    results.extensionId = extId;

    // Open the application page (extension origin) and the service worker session.
    const browser = await connect(version.webSocketDebuggerUrl);
    await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, eventsEnabled: true });
    await fetch(`http://127.0.0.1:${port}/json/new?${appUrl}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === appUrl));
    const pc = await connect(page.webSocketDebuggerUrl);
    const swc = await connect(sw.webSocketDebuggerUrl);

    // Check 1: APIs used by the plan are present (installed Edge; the 110 floor is from MDN data).
    results.check1 = await evaluate(pc, `(() => ({
        manifestV3: chrome.runtime.getManifest().manifest_version === 3,
        locks: typeof navigator.locks?.request === "function",
        pluralRules: typeof Intl.PluralRules === "function",
        randomUUID: typeof crypto.randomUUID === "function",
        focusVisible: CSS.supports("selector(:focus-visible)"),
        colorScheme: typeof matchMedia("(prefers-color-scheme: dark)").matches === "boolean"
    }))()`);

    // Check 2: tab lookup without the tabs permission (same calls as the service worker).
    results.check2 = await evaluate(swc, `(async () => {
        const url = chrome.runtime.getURL("app/index.html");
        const tabs = await chrome.tabs.query({ url });
        const withUrl = tabs.filter((t) => t.url === url).length;
        let focused = false;
        if (tabs[0]) { await chrome.tabs.update(tabs[0].id, { active: true }); await chrome.windows.update(tabs[0].windowId, { focused: true }); focused = true; }
        return { found: tabs.length, urlVisible: withUrl, focused, permissions: chrome.runtime.getManifest().permissions };
    })()`);

    // Check 3: file: link from an extension page.
    const before = (await json("/json")).length;
    results.check3 = await evaluate(pc, `(() => {
        const a = document.createElement("a"); a.href = "file:///C:/Windows/win.ini"; a.target = "_blank"; a.rel = "noopener";
        document.body.append(a); a.click(); a.remove(); return "clicked";
    })()`);
    await sleep(1500);
    const after = await json("/json");
    const fileTab = after.find((t) => t.url.startsWith("file:"));
    results.check3 = { clicked: results.check3, newTargets: after.length - before, fileTabOpened: !!fileTab, urls: after.map((t) => t.url) };

    // Check 4: navigator.locks in the extension page (exclusive, plus mutual exclusion between two requests).
    results.check4 = await evaluate(pc, `(async () => {
        const order = [];
        const a = navigator.locks.request("compat", async () => { order.push("a-start"); await new Promise((r) => setTimeout(r, 200)); order.push("a-end"); });
        const b = navigator.locks.request("compat", async () => { order.push("b"); });
        await Promise.all([a, b]); return order;
    })()`);

    // Check 5: export through Blob + anchor download.
    await evaluate(pc, `(() => {
        const blob = new Blob([JSON.stringify({ test: true })], { type: "application/json" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "compat-export.json";
        document.body.append(a); a.click(); a.remove(); return true;
    })()`);
    const downloaded = await waitFor(() => readdirSync(downloads).filter((f) => f === "compat-export.json").length > 0, 8000);
    results.check5 = { fileWritten: !!downloaded, content: downloaded ? readFileSync(join(downloads, "compat-export.json"), "utf8") : null };

    // Check 6: storage.onChanged in the writing tab.
    results.check6 = await evaluate(pc, `(async () => {
        const fired = new Promise((resolve) => {
            const t = setTimeout(() => resolve("no event within 2 s"), 2000);
            chrome.storage.onChanged.addListener((changes, area) => { if (changes.compatProbe) { clearTimeout(t); resolve("fired in writer, area=" + area); } });
        });
        await chrome.storage.local.set({ compatProbe: Date.now() });
        const r = await fired; await chrome.storage.local.remove("compatProbe"); return r;
    })()`);

    pc.close(); swc.close(); browser.close();
} catch (e) {
    results.fatal = String(e);
} finally {
    proc.kill();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(JSON.stringify(results, null, 2));
writeFileSync(join(import.meta.dirname, "compat-check-result.json"), JSON.stringify(results, null, 2));
