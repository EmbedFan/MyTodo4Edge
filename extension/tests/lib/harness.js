// Minimal test harness, no library. Runs in Edge test pages and in Node (tests/run-node.mjs).
//   suite("Relationships");                 names the tests registered after it by this module
//   test("rejects a cycle", () => { ... }); sync or async; throw (or assert) to fail
//   test.skip("needs a DOM", "reason");
//   await runAll() -> [{ name, status: "pass" | "fail" | "skip", error?, reason?, ms }]
import { MemoryStorageAdapter } from "./memory-adapter.js";
import { assert } from "./assert.js";
import { setMessageProvider } from "../../app/utils/i18n.js";

export { assert, MemoryStorageAdapter };
export const isBrowser = typeof document !== "undefined";

const registry = [];
let currentSuite = "";

export function suite(name) {
    currentSuite = name;
}

export function test(name, fn) {
    registry.push({ name: currentSuite ? `${currentSuite}: ${name}` : name, fn });
}

test.skip = (name, reason = "skipped") => {
    registry.push({ name: currentSuite ? `${currentSuite}: ${name}` : name, skip: reason });
};

export async function runAll() {
    const results = [];
    for (const entry of registry) {
        if (entry.skip !== undefined) { results.push({ name: entry.name, status: "skip", reason: entry.skip, ms: 0 }); continue; }
        const started = performance.now();
        if (typeof window !== "undefined") window.__currentTest = `${results.length + 1}/${registry.length} ${entry.name}`;          // for tools/run-tests.mjs when a page does not finish
        try {
            // A test that never finishes fails after 20 s instead of blocking the whole page.
            let timer;
            const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("The test did not finish within 20 seconds")), 20000); });
            try { await Promise.race([Promise.resolve().then(entry.fn), timeout]); } finally { clearTimeout(timer); }
            results.push({ name: entry.name, status: "pass", ms: performance.now() - started });
        } catch (error) {
            results.push({ name: entry.name, status: "fail", error: error?.stack || String(error), message: error?.message ?? String(error), ms: performance.now() - started });
        }
    }
    return results;
}

// ---------------------------------------------------------------- files

// Reads a text file next to the sources: fetch in Edge, the file system in Node.
export async function readText(url) {
    if (url.protocol === "file:") {
        const { readFile } = await import("node:fs/promises");
        return readFile(url, "utf8");
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not read ${url}: ${response.status}`);
    return response.text();
}

export async function readJson(url) {
    return JSON.parse(await readText(url));
}

// ---------------------------------------------------------------- messages

// Tests use the real messages.json, so they behave the same in Node and in Edge.
const messages = await readJson(new URL("../../_locales/en/messages.json", import.meta.url));
export { messages };
setMessageProvider((key, substitutions = []) => {
    const entry = messages[key];
    return entry ? entry.message.replace(/\$(\d)/g, (_, n) => substitutions[Number(n) - 1] ?? "") : "";
});

// ---------------------------------------------------------------- never real data

// Throws unless the adapter is a test adapter. StorageManager tests call this with the adapter they were given.
export function assertTestAdapter(adapter) {
    if (!(adapter instanceof MemoryStorageAdapter) || adapter.isReal !== false) {
        throw new Error(TEST_BANNER_TEXT);
    }
    return adapter;
}

export const TEST_BANNER_TEXT = "Test page is not allowed to use real data";

// In an extension page, makes any direct use of the real chrome.storage.local fail loudly,
// so a test that forgets the adapter cannot read or change the user's data.
export function blockRealStorage() {
    const area = globalThis.chrome?.storage?.local;
    if (!area) return false;
    const blocked = () => { throw new Error(TEST_BANNER_TEXT); };
    let ok = true;
    for (const method of ["get", "set", "remove", "clear", "getBytesInUse", "setAccessLevel"]) {
        try {
            Object.defineProperty(area, method, { value: blocked, configurable: true, writable: true });
        } catch {
            ok = false;
        }
    }
    return ok;
}

// ---------------------------------------------------------------- page report

// Fills the page with the TEST MODE label and the results; also stores them for headless runs.
export function renderReport(results, root = document.body) {
    const failed = results.filter((r) => r.status === "fail");
    const skipped = results.filter((r) => r.status === "skip");
    const passed = results.length - failed.length - skipped.length;

    const el = (tag, props = {}, ...kids) => {
        const node = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) { if (k === "class") node.className = v; else node.setAttribute(k, v); }
        node.append(...kids);
        return node;
    };

    root.replaceChildren(
        el("div", { class: "test-mode", role: "note" }, "TEST MODE"),
        el("h1", {}, document.title),
        el("p", { class: failed.length ? "summary fail" : "summary pass", role: "status", id: "summary" },
            `${passed} passed, ${failed.length} failed, ${skipped.length} skipped`),
        el("ul", { id: "results" }, ...results.map((r) => el("li", { class: r.status },
            el("strong", {}, r.status.toUpperCase()), ` ${r.name}`,
            r.status === "fail" ? el("pre", {}, r.error) : "",
            r.status === "skip" ? el("em", {}, ` (${r.reason})`) : "")))
    );
    window.__testResults = { passed, failed: failed.length, skipped: skipped.length, results };
}
