// Development-only: drives the real safe-mode screen in Edge (AC-64), in a throw-away profile.
// It stores damaged data, reloads the app page, checks the screen, takes screenshots, exports the raw data,
// starts with empty data, and checks that the app opens normally with a backup copy kept.
// Usage: node tools/safe-mode-check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-safe-"));
const downloads = join(profile, "dl");
mkdirSync(downloads);
if (outDir) mkdirSync(outDir, { recursive: true });
const port = 9337;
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
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1280,800", "about:blank"], { stdio: "ignore" });
try {
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const url = `chrome-extension://${new URL(sw.url).host}/app/index.html`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    const browser = await connect((await json("/json/version")).webSocketDebuggerUrl);
    await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    const evaluate = async (expression) => (await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    const reload = async () => { await c.send("Page.reload"); await sleep(1200); };
    const shot = async (name) => { if (!outDir) return; const r = await c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(outDir, name), Buffer.from(r.result.data, "base64")); };
    const waitUntil = (expression, ms = 8000) => waitFor(async () => (await evaluate(expression)) === true, ms);

    // 1. The first start happened; put data in, then damage it.
    await waitUntil(`(async () => { const s = await chrome.storage.local.get("schemaVersion"); return s.schemaVersion === 1; })()`);
    await evaluate(`(async () => {
        const g = await chrome.storage.local.get(["groups", "meta"]);
        const groupId = Object.keys(g.groups)[0];
        const id = crypto.randomUUID();
        const todo = { id, title: "My precious item", createdAt: "2026-11-24T09:00:00.000Z", modifiedAt: "2026-11-24T09:00:00.000Z", doneAt: null, closedByParentId: null, stateBeforeClose: null,
            comments: "do not lose this", priority: 99, color: null, urls: [], linkedItemIds: [], parentId: null, groupId, state: "new", sortOrder: 1024 };
        await chrome.storage.local.set({ todos: { [id]: todo }, meta: { ...g.meta, revision: g.meta.revision + 1 } });
    })()`);
    const before = JSON.parse(await evaluate(`chrome.storage.local.get(null).then((d) => JSON.stringify(d))`));
    await reload();

    // 2. The safe-mode screen.
    const screen = JSON.parse(await evaluate(`JSON.stringify({
        role: document.querySelector(".safe-mode")?.getAttribute("role"),
        modal: document.querySelector(".safe-mode")?.getAttribute("aria-modal"),
        title: document.getElementById("safe-title")?.textContent,
        focused: document.activeElement?.classList.contains("safe-mode"),
        buttons: [...document.querySelectorAll(".safe-mode-actions button")].map((b) => b.textContent),
        details: document.querySelector("details")?.textContent ?? ""
    })`));
    check("invalid data opens the safe-mode screen", screen.role === "alertdialog" && screen.modal === "true" && screen.title === "Your data could not be opened", JSON.stringify(screen.title));
    check("focus is inside the dialog", screen.focused === true);
    check("export and start-empty are offered, restore is not (no backup)", JSON.stringify(screen.buttons) === JSON.stringify(["Export the raw data", "Start with empty data (keeps a copy)"]), screen.buttons.join(" | "));
    check("the problem is listed", screen.details.includes("priority"), screen.details.slice(0, 80));
    const untouched = JSON.parse(await evaluate(`chrome.storage.local.get(null).then((d) => JSON.stringify(d))`));
    check("nothing was changed or deleted by opening safe mode", JSON.stringify(untouched.todos) === JSON.stringify(before.todos) && untouched.meta.revision === before.meta.revision);
    await shot("safe-mode-light.png");
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await sleep(300);
    await shot("safe-mode-dark.png");
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });

    // 3. Export the raw data: a file with every key, unchanged.
    await evaluate(`document.querySelector(".safe-mode-actions button").click()`);
    const file = await waitFor(() => readdirSync(downloads).find((f) => f.startsWith("my-todo-raw-data-") && f.endsWith(".json")), 5000);
    check("raw export wrote a dated file", Boolean(file), file ?? "");
    if (file) {
        const raw = JSON.parse(readFileSync(join(downloads, file), "utf8"));
        check("the raw file has every stored key and the damaged item as it was", Object.keys(raw).sort().join() === Object.keys(untouched).sort().join() && JSON.stringify(raw.todos) === JSON.stringify(before.todos));
    }

    // 4. Start empty: asks first; confirming keeps a copy and the app opens normally.
    await evaluate(`document.querySelectorAll(".safe-mode-actions button")[1].click()`);
    const asked = JSON.parse(await evaluate(`JSON.stringify({ visible: !document.querySelector(".safe-mode-confirm").hidden, focus: document.activeElement.textContent, text: document.querySelector(".safe-mode-confirm p").textContent })`));
    check("start empty asks for a confirmation first, Cancel has the focus", asked.visible && asked.focus === "Cancel", asked.text.slice(0, 60));
    await shot("safe-mode-confirm.png");
    const stillThere = JSON.parse(await evaluate(`chrome.storage.local.get("todos").then((d) => JSON.stringify(d))`));
    check("nothing is deleted before the confirmation", JSON.stringify(stillThere.todos) === JSON.stringify(before.todos));
    await evaluate(`[...document.querySelectorAll(".safe-mode-confirm button")].find((b) => b.textContent === "Yes, continue").click()`);
    await sleep(1800);                                                   // the page reloads itself
    const after = JSON.parse(await evaluate(`chrome.storage.local.get(null).then((d) => JSON.stringify(d))`));
    check("the app opens normally after start empty", String(await evaluate(`document.querySelector(".safe-mode") === null && document.getElementById("status-counts").textContent`)).startsWith("0 items"));
    check("a copy of the old data is kept in backup", after.backup?.reason === "start-empty" && JSON.stringify(after.backup.data.todos) === JSON.stringify(before.todos));
    check("the working data is fresh: one group, no items", Object.keys(after.todos).length === 0 && Object.keys(after.groups).length === 1);
    await shot("after-start-empty.png");

    // 5. With the backup, safe mode offers the restore button, and restoring brings the data back (it is invalid again, so safe mode returns).
    await evaluate(`(async () => { const d = await chrome.storage.local.get("meta"); await chrome.storage.local.set({ todos: { broken: 1 }, meta: { ...d.meta, revision: d.meta.revision + 1 } }); })()`);
    await reload();
    const buttons2 = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll(".safe-mode-actions button")].map((b) => b.textContent))`));
    check("restore is offered when a backup exists", buttons2[0] === "Restore from the last backup", buttons2.join(" | "));
    await evaluate(`document.querySelector(".safe-mode-actions button").click()`);
    await evaluate(`[...document.querySelectorAll(".safe-mode-confirm button")].find((b) => b.textContent === "Yes, continue").click()`);
    await sleep(1800);
    const restored = JSON.parse(await evaluate(`chrome.storage.local.get(null).then((d) => JSON.stringify(d))`));
    check("restore replaced the data with the backup copy", JSON.stringify(restored.todos) === JSON.stringify(before.todos) && restored.backup?.reason === "start-empty");
    c.close(); browser.close();
} catch (error) {
    console.log("FAIL ", error.message);
    failed = true;
} finally {
    proc.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
