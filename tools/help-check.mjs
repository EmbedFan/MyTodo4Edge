// Development-only: FEAT-0001 in REAL Edge (headless, throw-away profile, real chrome.storage.local): the Help button and F1 open the
// help page in a new tab; on the help page "Add this example to my TODOs" writes the example into the data; the application tab shows
// the new group at once (live sync); Undo in the application takes the whole example back; adding again gives "(2)".
// Usage: node tools/help-check.mjs [screenshotDir]      Exit code 1 on any failed check.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
if (outDir) mkdirSync(outDir, { recursive: true });
const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = process.env.EXT_DIR ? resolve(process.env.EXT_DIR) : resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-help-"));
const port = 9390;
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
const evaluate = async (c, expression) => {
    const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result.result.value;
};
let failed = false;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`); if (!ok) failed = true; };

const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1280,800", "about:blank"], { stdio: "ignore" });
try {
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    const base = `chrome-extension://${new URL(sw.url).host}/app/`;
    await fetch(`http://127.0.0.1:${port}/json/new?${base}index.html`, { method: "PUT" });
    const appTarget = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url.startsWith(`${base}index.html`)));
    const app = await connect(appTarget.webSocketDebuggerUrl);
    await app.send("Page.enable"); await app.send("Runtime.enable");
    await waitFor(async () => evaluate(app, `document.getElementById("new-todo")?.disabled === false`));
    const helpTabs = async () => (await json("/json")).filter((t) => t.type === "page" && t.url === `${base}help.html`);

    // 1. the Help button, and F1
    check("the header has a Help button with the name 'Help'", (await evaluate(app, `document.getElementById("help")?.getAttribute("aria-label")`)) === "Help");
    await evaluate(app, `document.getElementById("help").click(); true`);
    const first = await waitFor(async () => (await helpTabs())[0]);
    check("the Help button opens the help page in a new tab of the extension", !!first);
    await app.send("Page.bringToFront");
    await app.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "F1", code: "F1", windowsVirtualKeyCode: 112, nativeVirtualKeyCode: 112 });
    await app.send("Input.dispatchKeyEvent", { type: "keyUp", key: "F1", code: "F1", windowsVirtualKeyCode: 112, nativeVirtualKeyCode: 112 });
    const second = await waitFor(async () => (await helpTabs()).length >= 2);
    check("F1 opens the help page too", !!second, `${(await helpTabs()).length} help tabs`);

    // 2. the help page: guide, contents, examples
    const help = await connect(first.webSocketDebuggerUrl);
    await help.send("Page.enable"); await help.send("Runtime.enable");
    await help.send("Page.bringToFront");
    await help.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => evaluate(help, `document.querySelectorAll("#help-examples article").length === 5`));
    const page = JSON.parse(await evaluate(help, `JSON.stringify({ title: document.title, h1: document.querySelector("h1").textContent, sections: document.querySelectorAll("main > section").length, toc: document.querySelectorAll(".help-toc a").length, back: document.querySelector(".help-bar a")?.textContent, examples: [...document.querySelectorAll("#help-examples article h4")].map((h) => h.textContent), counts: document.querySelector("#help-examples .help-example-counts")?.textContent, raw: !!document.body.innerText.match(/\\[help[A-Za-z]+\\]/) })`));
    check("the help page shows the guide with its contents, the back link and no raw message keys", page.h1 === "My TODO List — User guide" && page.sections === 16 && page.toc > 30 && page.back === "Back to My TODO List" && !page.raw, JSON.stringify({ sections: page.sections, toc: page.toc, back: page.back }));
    check("the five example lists are offered with their numbers", page.examples.join("|") === "Getting started|Website project|Weekly plan|Reading and shopping lists|Release checklist" && page.counts === "1 group, 8 items", `${page.examples.join(", ")}; first: ${page.counts}`);
    if (outDir) {
        for (const scheme of ["light", "dark"]) {
            await help.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
            await sleep(300);
            const shot = await help.send("Page.captureScreenshot", { format: "png" });
            writeFileSync(join(outDir, `help-${scheme}.png`), Buffer.from(shot.result.data, "base64"));
        }
        await evaluate(help, `document.getElementById("help-examples").scrollIntoView(); true`); await sleep(300);
        writeFileSync(join(outDir, "help-examples.png"), Buffer.from((await help.send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    }

    // 3. add an example: the data, the live sync into the application tab, one Undo
    const stored = () => evaluate(help, `chrome.storage.local.get(["groups", "todos"]).then((d) => JSON.stringify({ groups: Object.values(d.groups ?? {}).map((g) => g.name), todos: Object.keys(d.todos ?? {}).length }))`).then(JSON.parse);
    const before = await stored();
    await evaluate(help, `document.querySelector("#help-examples article button").click(); true`);
    await waitFor(async () => (await evaluate(help, `document.querySelector(".help-example-status").textContent`)) !== "");
    const status = await evaluate(help, `document.querySelector(".help-example-status").textContent`);
    const after = await stored();
    check("Add writes the example group and its 8 items; the Inbox is untouched", after.todos === before.todos + 8 && after.groups.includes("Example – Getting started") && after.groups.includes("Inbox") && after.groups.length === before.groups.length + 1, JSON.stringify(after));
    check("the help page announces the result", status === "Added “Example – Getting started” with 8 items. Open My TODO List to see it; Undo there takes it back.", status);
    const inSidebar = await waitFor(async () => evaluate(app, `[...document.querySelectorAll(".sidebar-item")].some((b) => b.textContent.includes("Example – Getting started"))`));
    check("the application tab shows the new group at once (live sync)", !!inSidebar);
    const undoLabel = await evaluate(app, `document.getElementById("undo")?.title ?? document.getElementById("undo")?.getAttribute("aria-label") ?? ""`);
    check("the Undo button names the step", undoLabel.includes("Add the example “Getting started”"), undoLabel);
    await app.send("Page.bringToFront");
    await evaluate(app, `document.getElementById("undo").click(); true`);
    await waitFor(async () => (await stored()).todos === before.todos);
    const undone = await stored();
    check("one Undo takes the whole example back", undone.todos === before.todos && !undone.groups.includes("Example – Getting started") && undone.groups.length === before.groups.length, JSON.stringify(undone));

    // 4. adding twice: the second group is named (2); nothing is overwritten
    for (let i = 0; i < 2; i++) { await evaluate(help, `document.querySelectorAll("#help-examples article button")[1].click(); true`); await sleep(700); }
    const twice = await stored();
    check("adding the same example twice gives a second group named '(2)' and no overwriting", twice.groups.includes("Example – Website project") && twice.groups.includes("Example – Website project (2)") && twice.todos === before.todos + 12, JSON.stringify(twice));
    help.close(); app.close();
} catch (error) {
    console.log("FAIL ", error.message);
    failed = true;
} finally {
    proc.kill();
    await sleep(800);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(failed ? "RESULT: failed" : "RESULT: all checks pass");
process.exit(failed ? 1 : 0);
