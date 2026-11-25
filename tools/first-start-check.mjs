// Development-only: checks the first start in real Edge (AC-65), in a throw-away profile:
// empty state + one-time hint strip + default group and settings + no sample data; "Got it" is remembered after a reload.
// Usage: node tools/first-start-check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = process.env.EXT_DIR ? resolve(process.env.EXT_DIR) : resolve(import.meta.dirname, "..", "extension");          // EXT_DIR: e.g. the unzipped release package
const profile = mkdtempSync(join(tmpdir(), "todo-first-"));
if (outDir) mkdirSync(outDir, { recursive: true });
const port = 9342;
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
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 500, deviceScaleFactor: 1, mobile: false });
    const evaluate = async (expression) => (await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    const shot = async (name) => { if (!outDir) return; const r = await c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(outDir, name), Buffer.from(r.result.data, "base64")); };
    const state = () => evaluate(`(async () => {
        const d = await chrome.storage.local.get(null);
        const strip = document.getElementById("hint-strip");
        return JSON.stringify({
            strip: strip ? { role: strip.getAttribute("role"), text: strip.querySelector(".banner-text").textContent, button: strip.querySelector("button").textContent } : null,
            workspace: document.querySelector("#area-workspace .empty-state p")?.textContent, status: document.getElementById("status-counts").textContent,
            groups: Object.values(d.groups ?? {}).map((g) => g.name), todos: Object.keys(d.todos ?? {}).length, hintsDismissed: d.settings?.hintsDismissed, schemaVersion: d.schemaVersion
        });
    })()`).then(JSON.parse);

    await waitFor(async () => (await state()).status.startsWith("0 items"));
    const first = await state();
    check("the first start created the Inbox group, schema version and settings, and no sample data", JSON.stringify(first.groups) === '["Inbox"]' && first.todos === 0 && first.schemaVersion === 1 && first.hintsDismissed === false);
    check("the empty state is shown", first.workspace === "No items yet. Create your first TODO with the + New TODO button." && first.status.startsWith("0 items"), `${first.workspace} / status: ${JSON.stringify(first.status)}`);
    check("the one-time hint strip is shown", first.strip !== null && first.strip.role === "status" && first.strip.button === "Got it" && first.strip.text.startsWith("Create your first TODO."), first.strip?.text);
    await shot("first-start-light.png");
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await sleep(300);
    await shot("first-start-dark.png");

    await c.send("Page.reload");
    await sleep(1500);
    check("a reload before 'Got it' shows the strip again", (await state()).strip !== null);

    await evaluate(`document.querySelector("#hint-strip button").click(); true`);
    await waitFor(async () => (await state()).hintsDismissed === true, 5000);
    const after = await state();
    check("Got it saves the choice and removes the strip", after.hintsDismissed === true && after.strip === null);
    await c.send("Page.reload");
    await sleep(1500);
    const reloaded = await state();
    check("after a reload the strip does not come back", reloaded.strip === null && reloaded.hintsDismissed === true);
    check("and still no sample data", reloaded.todos === 0 && JSON.stringify(reloaded.groups) === '["Inbox"]');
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
