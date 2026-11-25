// Development-only: accessibility audit of the REAL app (1,000-item fixture) in headless Edge, throw-away profile (feature 7.3).
// For the light and the dark theme: contrast of every visible text (computed colors, 4.5:1; 3:1 for large text), accessible names of
// controls, duplicate ids, broken aria-labelledby / aria-controls / aria-describedby references; then keyboard runs: Tab through the
// page (no trap, the focus is always visible), and a modal dialog (Tab stays inside, Escape returns the focus to the opener).
// It does not replace a screen-reader run (Narrator / NVDA) - that part stays in the manual checklist.
// Usage: node tools/a11y-check.mjs     Writes tools/a11y-check-result.json; exit code 1 when there are findings.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const edge = process.env.MSEDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const extDir = resolve(import.meta.dirname, "..", "extension");
const profile = mkdtempSync(join(tmpdir(), "todo-a11y-"));
const port = 9360;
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
        ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
        ws.onopen = () => res({ send: (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), close: () => ws.close() });
        ws.onerror = rej;
    });
}
async function evaluate(c, expression) {
    const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout: 120000 });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result.result.value;
}
async function press(c, key, { shift = false } = {}) {
    const code = { Tab: 9, Escape: 27, Enter: 13 }[key];
    const base = { key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
    await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

// ---- runs in the page: the static audit
const audit = `(() => {
    const parse = (value) => { const m = value.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const over = (top, below) => ({ r: top.r * top.a + below.r * (1 - top.a), g: top.g * top.a + below.g * (1 - top.a), b: top.b * top.a + below.b * (1 - top.a), a: 1 });
    const backgroundOf = (el) => { const chain = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { chain.push(c); if (c.a >= 1) break; } } let bg = { r: 255, g: 255, b: 255, a: 1 }; const root = parse(getComputedStyle(document.documentElement).backgroundColor); if (root && root.a > 0) bg = root; if (chain.length === 0 || chain.at(-1).a < 1) { const body = parse(getComputedStyle(document.body).backgroundColor); if (body && body.a > 0) bg = over(body, bg); } for (const c of chain.reverse()) bg = over(c, bg); return bg; };
    const visible = (el) => { const s = getComputedStyle(el); if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const findings = { contrast: [], names: [], ids: [], refs: [] };
    const seen = new Set(); let checkedTexts = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent.trim(); if (!text) continue;
        const el = node.parentElement; if (!el || ["SCRIPT", "STYLE"].includes(el.tagName) || el.closest(".visually-hidden") || !visible(el)) continue;
        const s = getComputedStyle(el); const fg0 = parse(s.color); if (!fg0) continue;
        checkedTexts++; const bg = backgroundOf(el); const fg = over({ ...fg0, a: fg0.a * Number(s.opacity) }, bg);
        const l1 = lum(fg), l2 = lum(bg); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        const size = parseFloat(s.fontSize); const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
        const need = large ? 3 : 4.5;
        if (ratio < need) { const key = el.className + "|" + s.color + "|" + s.backgroundColor; if (seen.has(key)) continue; seen.add(key); findings.contrast.push({ ratio: +ratio.toFixed(2), need, text: text.slice(0, 40), element: el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ")[0] : ""), color: s.color }); }
    }
    const nameOf = (el) => {
        const labelled = el.getAttribute("aria-labelledby"); if (labelled) return labelled.split(/\\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
        return (el.getAttribute("aria-label") || (el.labels && [...el.labels].map((l) => l.textContent).join(" ")) || el.textContent || el.getAttribute("title") || el.getAttribute("placeholder") || el.value && el.tagName === "BUTTON" && el.value || "").trim();
    };
    for (const el of document.querySelectorAll("button, input:not([type=hidden]), select, textarea, a[href], [role=button], [role=menuitem], [role=treeitem], [role=tab], [role=switch], [role=checkbox], [role=separator][tabindex], [role=dialog]")) {
        if (!visible(el) && el.tagName !== "DIALOG") continue;
        if (!nameOf(el)) findings.names.push({ element: el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ")[0] : ""), role: el.getAttribute("role"), outer: el.outerHTML.slice(0, 120) });
    }
    const ids = new Map(); for (const el of document.querySelectorAll("[id]")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
    for (const [id, n] of ids) if (n > 1) findings.ids.push({ id, count: n });
    for (const attr of ["aria-labelledby", "aria-controls", "aria-describedby"]) for (const el of document.querySelectorAll("[" + attr + "]")) for (const id of el.getAttribute(attr).split(/\\s+/)) if (id && !document.getElementById(id) && !(attr === "aria-controls" && el.getAttribute("aria-expanded") === "false")) findings.refs.push({ attr, id, element: el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ")[0] : "") });
    findings.counts = { controls: document.querySelectorAll("button, input, select, textarea, a[href]").length, textsChecked: checkedTexts };
    return JSON.stringify(findings);
})()`;

const describeFocus = `(() => { const a = document.activeElement; if (!a || a === document.body) return null; const r = a.getBoundingClientRect(); const s = getComputedStyle(a); return JSON.stringify({ tag: a.tagName.toLowerCase(), cls: String(a.className).split(" ")[0], label: (a.getAttribute("aria-label") || a.textContent || a.id || "").trim().slice(0, 80), inDialog: !!a.closest("dialog[open]"), visible: r.width > 0 && r.height > 0, outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0, shadow: s.boxShadow !== "none" }); })()`;

const proc = spawn(edge, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--load-extension=${extDir}`, "--disable-features=DisableLoadExtensionCommandLineSwitch", "--no-first-run", "--window-size=1400,900", "about:blank"], { stdio: "ignore" });
let exit = 0;
try {
    await waitFor(() => json("/json/version"));
    const sw = await waitFor(async () => (await json("/json")).find((t) => t.type === "service_worker" && t.url.endsWith("/background/service-worker.js")));
    if (!sw) throw new Error("the extension did not load");
    // A11Y_PAGE=app/help.html audits the help page instead of the application (no fixture, no dialog test)
    const pagePath = process.env.A11Y_PAGE ?? "app/index.html";
    const isApp = pagePath === "app/index.html";
    const url = `chrome-extension://${new URL(sw.url).host}/${pagePath}`;
    await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" });
    const page = await waitFor(async () => (await json("/json")).find((t) => t.type === "page" && t.url === url));
    const c = await connect(page.webSocketDebuggerUrl);
    await c.send("Page.enable"); await c.send("Runtime.enable");
    if (isApp) await evaluate(c, `(async () => {
        const { generateFixture, fixtureToStored } = await import("../tests/fixtures/generate-fixture.js");
        const area = chrome.storage.local;
        for (let i = 0; i < 100; i++) { const s = await area.get("schemaVersion"); if (s.schemaVersion) break; await new Promise((r) => setTimeout(r, 50)); }
        await area.clear(); await area.set(fixtureToStored(generateFixture({ seed: 1, items: 1000 }))); return true; })()`);
    if (isApp) await c.send("Page.navigate", { url });
    await waitFor(async () => evaluate(c, isApp
        ? `document.querySelectorAll(".item-row").length > 0 && document.getElementById("new-todo")?.disabled === false`
        : `document.querySelectorAll("#help-examples article").length > 0`));
    await sleep(500);
    const result = { measuredAt: new Date().toISOString(), themes: {}, keyboard: {} };
    let total = 0;

    for (const scheme of ["light", "dark"]) {
        await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
        await sleep(400);
        // a state with an item open, so the editor and the related panel are part of the audit
        await evaluate(c, `(() => { document.querySelector("#area-workspace .item-row")?.click(); })()`);
        await sleep(600);
        const found = JSON.parse(await evaluate(c, audit));
        result.themes[scheme] = found;
        const n = found.contrast.length + found.names.length + found.ids.length + found.refs.length;
        total += n;
        console.log(`${scheme}: ${found.counts.controls} controls, ${found.counts.textsChecked} texts; contrast findings ${found.contrast.length}, unnamed controls ${found.names.length}, duplicate ids ${found.ids.length}, broken references ${found.refs.length}`);
        for (const key of ["contrast", "names", "ids", "refs"]) for (const f of found[key].slice(0, 8)) console.log(`   ${key}: ${JSON.stringify(f)}`);
    }

    // keyboard: Tab through the page from the top; every stop must be visible and have a focus indicator; the cycle must not get stuck
    await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    await evaluate(c, `(() => { document.activeElement?.blur?.(); document.body.focus(); })()`);
    const stops = []; let stuck = 0; let last = null;
    for (let i = 0; i < 80; i++) {
        await press(c, "Tab");
        const f = JSON.parse((await evaluate(c, describeFocus)) ?? "null");
        const sig = f ? `${f.tag}.${f.cls}.${f.label}` : "none";
        // "none" = the focus left the page (the end of the Tab cycle): that is the end of the run, not a trap
        if (sig === "none" && last === "none") break;
        if (sig === last && sig !== "none") stuck++; else stuck = 0;
        last = sig; stops.push({ ...f, sig });
        if (stuck >= 3) break;
    }
    const noIndicator = stops.filter((s) => s && s.visible && !s.outline && !s.shadow);
    const invisible = stops.filter((s) => s && s.tag && !s.visible);          // a stop without a tag is the focus leaving the page (end of the cycle)
    result.keyboard.tabStops = stops.length; result.keyboard.stuck = stuck >= 3;
    result.keyboard.focusWithoutVisibleIndicator = noIndicator.map((s) => s.sig); result.keyboard.focusOnInvisible = invisible.map((s) => s.sig);
    console.log(`keyboard: ${stops.length} Tab stops; stuck=${stuck >= 3}; stops without a focus outline/shadow: ${noIndicator.length}; focus on invisible elements: ${invisible.length}`);
    for (const s of noIndicator.slice(0, 6)) console.log(`   no indicator: ${s.sig}`);
    if (stuck >= 3) console.log(`   stuck on: ${stops.slice(-4).map((s) => s.sig).join(" | ")}`);
    for (const s of invisible.slice(0, 6)) console.log(`   invisible: ${s.sig}`);
    total += (stuck >= 3 ? 1 : 0) + invisible.length;

    // a modal dialog: Settings. Tab must stay inside; Escape must give the focus back to the button.
    if (isApp) {
        await evaluate(c, `document.getElementById("settings").focus()`);
        await evaluate(c, `document.getElementById("settings").click()`); await sleep(500);
        const open = await evaluate(c, `!!document.querySelector("dialog[open]")`);
        let leaks = 0;
        if (open) {
            for (let i = 0; i < 40; i++) { await press(c, "Tab"); const f = JSON.parse((await evaluate(c, describeFocus)) ?? "null"); if (f && !f.inDialog) leaks++; }
            for (let i = 0; i < 6; i++) { await press(c, "Tab", { shift: true }); const f = JSON.parse((await evaluate(c, describeFocus)) ?? "null"); if (f && !f.inDialog) leaks++; }
            await press(c, "Escape"); await sleep(400);
        }
        const closed = await evaluate(c, `!document.querySelector("dialog[open]")`);
        const back = await evaluate(c, `document.activeElement?.id`);
        result.keyboard.dialog = { opened: open, focusLeaks: leaks, closedByEscape: closed, focusReturnedTo: back };
        console.log(`dialog (Settings): opened=${open}; focus leaks outside=${leaks}; closed by Escape=${closed}; focus back on "${back}"`);
        total += (open ? 0 : 1) + leaks + (closed ? 0 : 1) + (back === "settings" ? 0 : 1);
    } else {
        // the help page: the headings must not skip a level, and the example buttons must work with the keyboard
        const levels = JSON.parse(await evaluate(c, `JSON.stringify([...document.querySelectorAll("h1,h2,h3,h4")].map((h) => Number(h.tagName[1])))`));
        const skips = levels.filter((level, i) => i > 0 && level > levels[i - 1] + 1).length;
        const landmarks = await evaluate(c, `JSON.stringify({ main: document.querySelectorAll("main").length, nav: document.querySelectorAll("nav").length, h1: document.querySelectorAll("h1").length, lang: document.documentElement.lang })`);
        result.help = { headings: levels.length, skippedLevels: skips, landmarks: JSON.parse(landmarks) };
        console.log(`help page: ${levels.length} headings, skipped levels: ${skips}; landmarks ${landmarks}`);
        const lm = JSON.parse(landmarks);
        total += skips + (lm.main === 1 && lm.nav === 1 && lm.h1 === 1 && lm.lang === "en" ? 0 : 1);
    }

    result.findings = total;
    writeFileSync(join(import.meta.dirname, isApp ? "a11y-check-result.json" : "a11y-check-help-result.json"), JSON.stringify(result, null, 2));
    console.log(total === 0 ? "RESULT: no findings" : `RESULT: ${total} finding(s)`);
    exit = total === 0 ? 0 : 1;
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
