// Development-only: AC-30 (feature 7.4). Runs the real app in headless Edge (throw-away profile) with the network disabled and
// checks that: (1) the shipped code has no network API and no remote origin in the manifest (static scan), (2) the app starts, shows
// the 1,000-item fixture, creates an item and keeps it after a reload, (3) not one request leaves the extension (every request
// seen by the DevTools Network domain is a chrome-extension:// or data: URL), and (4) nothing failed to load.
// Usage: node tools/offline-check.mjs     Exit code 1 on any finding. Writes tools/offline-check-result.json.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-offline-"));
const port = 9370;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
async function waitFor(fn, ms = 30000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(150); }
    return null;
}
const events = [];
function connect(url) {
    return new Promise((res, rej) => {
        const ws = new WebSocket(url); let id = 0; const pending = new Map();
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) events.push(m); };
        ws.onopen = () => res({ send: (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), close: () => ws.close() });
        ws.onerror = rej;
    });
}
async function evaluate(c, expression) {
    const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout: 120000 });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result.result.value;
}

// ---- (1) static scan of the shipped code
const findings = [];
const files = [];
(function walk(dir) { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) { if (name !== "tests") walk(p); } else files.push(p); } })(extDir);
const code = files.filter((f) => /\.(js|html|css|json)$/.test(f));
const apiPattern = /\b(fetch\s*\(|XMLHttpRequest|new WebSocket|sendBeacon|importScripts\s*\(|new EventSource)/;
const remote = /(?:src|href)\s*=\s*["']https?:|url\(\s*["']?https?:|@import\s+["']?https?:|import\s[^;]*from\s+["']https?:/;
for (const f of code) {
    const text = readFileSync(f, "utf8");
    const rel = f.slice(extDir.length + 1).replaceAll("\\", "/");
    text.split(/\r?\n/).forEach((line, i) => {
        const bare = line.replace(/^\s*\/\/.*$/, "");
        if (f.endsWith(".js") && apiPattern.test(bare)) findings.push(`${rel}:${i + 1} network API: ${line.trim().slice(0, 80)}`);
        if (remote.test(line)) findings.push(`${rel}:${i + 1} remote resource: ${line.trim().slice(0, 80)}`);
    });
}
const manifest = JSON.parse(readFileSync(join(extDir, "manifest.json"), "utf8"));
for (const key of ["host_permissions", "optional_host_permissions", "externally_connectable", "web_accessible_resources", "content_scripts"]) if (manifest[key]) findings.push(`manifest.json has ${key}`);
if ((manifest.permissions ?? []).some((p) => !["storage", "unlimitedStorage"].includes(p))) findings.push(`manifest.json permissions: ${manifest.permissions.join(", ")}`);
if (/(https?:)/.test(JSON.stringify(manifest.content_security_policy ?? {}))) findings.push("the CSP names a remote origin");
console.log(`static scan: ${code.length} shipped files; findings: ${findings.length}`);
for (const f of findings) console.log("   ", f);

// ---- (2)-(4) the run with the network disabled
const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1400,900", "about:blank"], { stdio: "ignore" });
let exit = 0;
const result = { checkedAt: new Date().toISOString(), staticFindings: findings };
try {
    await waitFor(() => json("/json/version"));
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Network.enable");
    await c.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await evaluate(c, `(async () => {
        const { generateFixture, fixtureToStored } = await import("../tests/fixtures/generate-fixture.js");
        const area = chrome.storage.local;
        for (let i = 0; i < 100; i++) { const s = await area.get("schemaVersion"); if (s.schemaVersion) break; await new Promise((r) => setTimeout(r, 50)); }
        await area.clear(); await area.set(fixtureToStored(generateFixture({ seed: 1, items: 1000 }))); return true; })()`);
    events.length = 0;                                      // only what the app itself does from here on
    await c.send("Page.navigate", { url });
    const started = await waitFor(async () => evaluate(c, `document.querySelectorAll(".item-row").length > 0 && document.getElementById("new-todo")?.disabled === false`));
    const count = async () => Number((await evaluate(c, `document.getElementById("status-counts")?.textContent ?? ""`)).match(/\d+/)?.[0] ?? -1);
    const before = await count();
    await evaluate(c, `document.getElementById("new-todo").click()`);
    await sleep(1500);
    const afterCreate = await count();
    await c.send("Page.navigate", { url });                 // a reload: the new item must still be there
    await waitFor(async () => evaluate(c, `document.querySelectorAll(".item-row").length > 0 && document.getElementById("new-todo")?.disabled === false`));
    await sleep(800);
    const afterReload = await count();
    const banner = await evaluate(c, `document.body.innerText.includes("Something went wrong")`);

    const requests = events.filter((e) => e.method === "Network.requestWillBeSent").map((e) => e.params.request.url);
    const outside = [...new Set(requests.filter((u) => !/^(chrome-extension|data|blob|about):/.test(u)))];
    const failed = events.filter((e) => e.method === "Network.loadingFailed" && !e.params.canceled).map((e) => e.params.errorText);
    Object.assign(result, { started: !!started, itemsBefore: before, itemsAfterCreate: afterCreate, itemsAfterReload: afterReload, errorBanner: banner, requests: requests.length, requestsOutsideTheExtension: outside, failedLoads: failed });
    console.log(`offline run: started=${!!started}; items ${before} -> ${afterCreate} after New TODO -> ${afterReload} after a reload; error banner=${banner}`);
    console.log(`requests seen: ${requests.length}; outside the extension: ${outside.length}${outside.length ? " " + outside.join(", ") : ""}; failed loads: ${failed.length}${failed.length ? " " + failed.join(", ") : ""}`);
    if (!started) findings.push("the app did not start offline");
    if (!(afterCreate === before + 1)) findings.push(`New TODO did not add an item (${before} -> ${afterCreate})`);
    if (afterReload !== afterCreate) findings.push(`the new item did not survive a reload (${afterCreate} -> ${afterReload})`);
    if (banner) findings.push("the error banner appeared");
    if (outside.length) findings.push("requests outside the extension");
    if (failed.length) findings.push("failed loads");
    c.close();
} catch (error) {
    findings.push(`run failed: ${error.message}`);
    console.log("FAIL ", error.message);
} finally {
    proc.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
result.findings = findings.length;
writeFileSync(join(import.meta.dirname, "offline-check-result.json"), JSON.stringify(result, null, 2));
console.log(findings.length === 0 ? "RESULT: no findings" : `RESULT: ${findings.length} finding(s)`);
process.exit(findings.length === 0 ? 0 : 1);
