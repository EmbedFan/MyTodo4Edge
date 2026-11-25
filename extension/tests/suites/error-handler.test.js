// Error handler and extension-update banner (AC-88, AC-87 logic): stub-based tests that run in Node and Edge,
// plus DOM tests with the real banner component in Edge.
import { assert, isBrowser, messages, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createErrorHandler, defaultDisableEditing, MAX_ERRORS, RECOVERY_KEY, sanitizeMessage, sanitizeStack, takeSessionRecovery } from "../../app/core/error-handler.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { StorageManager } from "../../app/managers/storage-manager.js";

suite("Error handler");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------- sanitizing

test("messages lose quoted user text and URLs, keep identifiers, and are short", () => {
    assert.equal(sanitizeMessage("Cannot read properties of undefined (reading 'title')"), "Cannot read properties of undefined (reading 'title')");
    assert.equal(sanitizeMessage(`Could not save "My secret plan" in group 'Árvíztűrő projektek'`), `Could not save "\u2026" in group '\u2026'`);
    assert.equal(sanitizeMessage("Failed to fetch https://example.com/a?token=abc and file:///C:/Users/me/x.txt"), "Failed to fetch <url> and <url>");
    assert.equal(sanitizeMessage("a\n\n  b   c"), "a b c");
    assert.equal(sanitizeMessage("x".repeat(500)).length, 160);
    assert.ok(sanitizeMessage("x".repeat(500)).endsWith("\u2026"));
    assert.equal(sanitizeMessage(undefined), "");
    assert.equal(sanitizeMessage(`it's "fine"`), `it's "fine"`, "an apostrophe alone is not a quote pair");
});

test("stacks are reduced to the extension's own file:line:column, at most four frames", () => {
    const stack = [
        "TypeError: x",
        "    at render (chrome-extension://abcdefghijklmnop/app/components/list.js:12:5)",
        "    at chrome-extension://abcdefghijklmnop/app/main.js:40:7",
        "    at async load (chrome-extension://abcdefghijklmnop/app/core/app-controller.js?v=2:9:1)",
        "    at Object.fn (https://example.com/page.js:3:3)",
        "    at five (chrome-extension://abcdefghijklmnop/app/five.js:1:1)",
        "garbage line"
    ].join("\n");
    assert.deepEqual(sanitizeStack(stack), ["render app/components/list.js:12:5", "app/main.js:40:7", "async load app/core/app-controller.js:9:1", "Object.fn page.js:3:3"]);
    assert.deepEqual(sanitizeStack(""), []);
    assert.deepEqual(sanitizeStack(undefined), []);
});

// ---------------------------------------------------------------- the handler (stubs)

function setup({ valid = true } = {}) {
    const win = new EventTarget();
    const docListeners = {};
    const doc = { visibilityState: "visible", addEventListener: (type, fn) => { docListeners[type] = fn; }, removeEventListener: (type) => { delete docListeners[type]; } };
    const banners = new Map();
    const announcements = [];
    const notifier = {
        banner: (b) => { banners.set(b.id, b); return { close: () => banners.delete(b.id) }; },
        closeBanner: (id) => banners.delete(id),
        announce: (text, o) => announcements.push({ text, ...o })
    };
    const state = { valid, reloads: 0, disabled: 0, clip: [], logs: [], store: new Map(), clipboardFails: false };
    const runtime = { get id() { return state.valid ? "extension-id" : undefined; }, getManifest: () => ({ version: "1.0.0" }) };
    const sessionStore = { getItem: (k) => (state.store.has(k) ? state.store.get(k) : null), setItem: (k, v) => state.store.set(k, v), removeItem: (k) => state.store.delete(k) };
    const handler = createErrorHandler({
        notifier, win, doc, runtime, sessionStore, now: () => "2026-11-24T10:00:00.000Z",
        reload: () => { state.reloads++; },
        clipboard: { writeText: async (text) => { if (state.clipboardFails) throw new Error("denied"); state.clip.push(text); } },
        log: { error: (...a) => state.logs.push(a.join(" ")) },
        disableEditing: () => { state.disabled++; }
    });
    handler.install();
    const raise = (error) => win.dispatchEvent(Object.assign(new Event("error"), { error, message: error?.message }));
    const reject = (reason) => win.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
    return { win, doc, docListeners, banners, announcements, state, handler, raise, reject };
}

test("AC-88: an uncaught error shows the 'Something went wrong' banner, logs a short line and lands in the diagnostics list", () => {
    const s = setup();
    s.raise(Object.assign(new TypeError("Cannot read properties of undefined (reading 'title')"), { stack: "TypeError: x\n    at render (chrome-extension://id/app/list.js:12:5)" }));
    const banner = s.banners.get("unexpected-error");
    assert.ok(banner, "banner shown");
    assert.equal(banner.role, "alert");
    assert.equal(banner.message, "Something went wrong. Your data is safe.");
    assert.deepEqual(banner.actions.map((a) => a.label), ["Reload", "Copy details"]);
    assert.equal(banner.dismissible, undefined, "a Dismiss button is added by the banner component");
    assert.deepEqual(s.state.logs, ["[My TODO List] error: TypeError Cannot read properties of undefined (reading 'title')"]);
    assert.deepEqual(s.handler.getErrors(), [{ at: "2026-11-24T10:00:00.000Z", kind: "error", name: "TypeError", message: "Cannot read properties of undefined (reading 'title')", where: ["render app/list.js:12:5"], count: 1 }]);
    assert.equal(s.handler.isInvalidated(), false);
    banner.actions[0].onClick();
    assert.equal(s.state.reloads, 1, "Reload reloads the tab");
});

test("unhandled rejections are recorded; a rejected string is recorded as a rejection without its text", () => {
    const s = setup();
    s.reject(new RangeError("bad range"));
    s.reject("The user typed \"private words\" here");
    s.reject({ some: "object" });
    s.reject(undefined);
    const errors = s.handler.getErrors();
    assert.deepEqual(errors.map((e) => `${e.kind}/${e.name}`), ["unhandledrejection/RangeError", "unhandledrejection/Rejection", "unhandledrejection/Rejection", "unhandledrejection/Rejection"]);
    assert.equal(errors[1].message, `The user typed "\u2026" here`);
    assert.equal(errors[2].message, "object");
    assert.ok(s.banners.has("unexpected-error"));
});

test("the list keeps the last 20 errors; a repeated error is counted, not listed twice; benign noise is ignored", () => {
    const s = setup();
    for (let i = 0; i < 25; i++) s.raise(new Error(`failure number ${i}`));
    const errors = s.handler.getErrors();
    assert.equal(errors.length, MAX_ERRORS);
    assert.equal(errors[0].message, "failure number 5");
    assert.equal(errors.at(-1).message, "failure number 24");
    s.raise(new Error("failure number 24"));
    s.raise(new Error("failure number 24"));
    assert.equal(s.handler.getErrors().length, MAX_ERRORS);
    assert.equal(s.handler.getErrors().at(-1).count, 3);
    s.handler.clear();
    s.raise(new Error("ResizeObserver loop completed with undelivered notifications."));
    s.reject(new Error("ResizeObserver loop limit exceeded"));
    assert.equal(s.handler.getErrors().length, 0);
    s.handler.uninstall();
    s.raise(new Error("after uninstall"));
    assert.equal(s.handler.getErrors().length, 0, "no listener after uninstall");
});

test("AC-88: it writes no data and sends nothing", async () => {
    const adapter = new MemoryStorageAdapter({ todos: {}, groups: {}, settings: {}, meta: { revision: 3 } });
    const before = adapter.snapshot();
    let writes = 0;
    const set = adapter.set.bind(adapter);
    adapter.set = async (items) => { writes++; return set(items); };
    const storage = new StorageManager(adapter, { events: createEventBus() });
    await storage.load();

    const calls = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (...args) => { calls.push(["fetch", ...args]); return Promise.reject(new Error("blocked in test")); };
    const realBeacon = globalThis.navigator?.sendBeacon;
    try { if (globalThis.navigator) globalThis.navigator.sendBeacon = (...args) => { calls.push(["beacon", ...args]); return false; }; } catch { /* read-only in this runtime */ }
    try {
        const s = setup();
        s.raise(new Error("something"));
        s.reject(new Error("else"));
        await s.banners.get("unexpected-error").actions[1].onClick();       // Copy details
        await sleep(20);
    } finally {
        globalThis.fetch = realFetch;
        try { if (globalThis.navigator) globalThis.navigator.sendBeacon = realBeacon; } catch { /* ignore */ }
    }
    assert.equal(writes, 0, "no storage write");
    assert.deepEqual(adapter.snapshot(), before);
    assert.deepEqual(calls, [], "nothing was sent");
});

test("Copy details copies a plain-text diagnostics without titles, comments or URLs; a failed copy is announced", async () => {
    const s = setup();
    s.raise(Object.assign(new Error(`Could not save "Dentist appointment notes" from https://example.com/secret?x=1`), { stack: "Error: x\n    at save (chrome-extension://id/app/editor.js:7:2)" }));
    const keep = await s.banners.get("unexpected-error").actions[1].onClick();
    assert.equal(keep, false, "the banner stays open after copying");
    assert.equal(s.state.clip.length, 1);
    const text = s.state.clip[0];
    assert.match(text, /^My TODO List diagnostics\nVersion: 1\.0\.0\n/);
    assert.match(text, /Extension context: ok/);
    assert.match(text, /1\. 2026-11-24T10:00:00.000Z error Error: Could not save "\u2026" from <url>/);
    assert.match(text, /at save app\/editor\.js:7:2/);
    assert.ok(!/Dentist|secret|example\.com/.test(text), "no user text");
    assert.deepEqual(s.announcements, [{ text: "Details copied" }]);
    s.state.clipboardFails = true;
    await s.banners.get("unexpected-error").actions[1].onClick();
    assert.deepEqual(s.announcements.at(-1), { text: "Could not copy the details.", assertive: true });
});

test("AC-87: when the extension context is gone: update banner, editing disabled, unsaved text kept for after the reload", () => {
    const s = setup();
    s.handler.registerRecoveryProvider(() => ({ kind: "editor", itemId: "abc", fields: { title: "Unsaved title", comments: "Unsaved text" } }));
    s.handler.registerRecoveryProvider(() => { throw new Error("a broken provider must not stop the others"); });
    s.handler.registerRecoveryProvider(() => null);
    s.raise(new Error("Something else first"));
    assert.ok(s.banners.has("unexpected-error"));

    s.state.valid = false;                                                    // Edge updated the extension
    s.raise(new Error("Extension context invalidated."));
    assert.equal(s.handler.isInvalidated(), true);
    assert.equal(s.banners.has("unexpected-error"), false, "the generic banner makes way for the update banner");
    const banner = s.banners.get("context-invalid");
    assert.equal(banner.message, "My TODO List was updated.");
    assert.equal(banner.role, "alert");
    assert.equal(banner.dismissible, false, "persistent: it cannot be dismissed");
    assert.deepEqual(banner.actions.map((a) => a.label), ["Reload this tab"]);
    assert.equal(banner.actions[0].onClick(), false, "the banner stays; the reload replaces the page");
    assert.equal(s.state.reloads, 1);
    assert.equal(s.state.disabled, 1, "editing was disabled");

    const saved = JSON.parse(s.state.store.get(RECOVERY_KEY));
    assert.deepEqual(saved, { savedAt: "2026-11-24T10:00:00.000Z", entries: [{ kind: "editor", itemId: "abc", fields: { title: "Unsaved title", comments: "Unsaved text" } }] });
    // more errors or checks do not stack more banners or recovery copies
    s.raise(new Error("again"));
    s.handler.checkContext();
    assert.equal(s.state.disabled, 1);
    assert.equal(s.state.logs.filter((l) => l.includes("again")).length, 0, "no 'something went wrong' noise after the update");

    // after the reload the copy is offered once
    const recovered = takeSessionRecovery(s.state.store.has ? { getItem: (k) => s.state.store.get(k) ?? null, removeItem: (k) => s.state.store.delete(k) } : undefined);
    assert.equal(recovered.entries[0].fields.comments, "Unsaved text");
    assert.equal(s.state.store.has(RECOVERY_KEY), false, "it is offered once");
    assert.equal(takeSessionRecovery({ getItem: () => null, removeItem() {} }), null);
    assert.equal(takeSessionRecovery({ getItem: () => "not json", removeItem() {} }), null);
    assert.equal(takeSessionRecovery({ getItem: () => JSON.stringify({ entries: "x" }), removeItem() {} }), null);
    assert.equal(takeSessionRecovery({ getItem: () => { throw new Error("blocked"); }, removeItem() {} }), null);
});

test("the context is also checked when the tab becomes visible and after a failed call; without unsaved text no copy is written", () => {
    const s = setup();
    assert.equal(s.handler.checkContext(), true);
    assert.equal(s.banners.size, 0);
    s.state.valid = false;
    s.doc.visibilityState = "hidden";
    s.docListeners.visibilitychange();
    assert.equal(s.banners.size, 0, "a hidden tab does not check");
    s.doc.visibilityState = "visible";
    s.docListeners.visibilitychange();
    assert.ok(s.banners.has("context-invalid"));
    assert.equal(s.state.store.has(RECOVERY_KEY), false, "nothing unsaved: no recovery copy");
    assert.equal(s.handler.checkContext(), false);

    // the runtime may also throw when it is touched after invalidation
    const throwing = setup();
    const win = throwing.win;
    const runtime = { get id() { throw new Error("Extension context invalidated."); } };
    const h2 = createErrorHandler({ notifier: { banner: (b) => throwing.banners.set(b.id, b), closeBanner() {}, announce() {} }, win, doc: undefined, runtime, sessionStore: undefined, disableEditing() {}, log: { error() {} } });
    assert.equal(h2.checkContext(), false);
    assert.ok(throwing.banners.has("context-invalid"));
});

test("error handler texts exist in messages.json", () => {
    for (const key of ["errorSomethingWrong", "errorReload", "errorCopyDetails", "errorCopied", "errorCopyFailed", "updatedBannerMessage", "updatedBannerReload"]) assert.ok(messages[key], key);
});

// ---------------------------------------------------------------- with the real banner and DOM

if (!isBrowser) {
    test.skip("real banner, inert editing and clipboard", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createNotifier } = await import("../../app/components/toast.js");

    function realSetup(options = {}) {
        const root = document.createElement("div");
        const make = (cls, attrs = {}) => { const e = document.createElement("div"); e.className = cls; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); root.append(e); return e; };
        const header = make("app-header");
        const body = make("app-body");
        const input = Object.assign(document.createElement("input"), { id: "probe" });
        body.append(input);
        const elements = { toastHost: make("toast-host"), bannerHost: make("banner-host"), politeRegion: make("visually-hidden", { role: "status" }), assertiveRegion: make("visually-hidden", { role: "alert" }) };
        document.body.append(root);
        const win = new EventTarget();
        const state = { reloads: 0, valid: true, store: new Map() };
        const notifier = createNotifier({ elements });
        const handler = createErrorHandler({
            notifier, win, doc: document, version: "1.0.0", reload: () => { state.reloads++; }, log: { error() {} },
            runtime: { get id() { return state.valid ? "id" : undefined; } },
            sessionStore: { setItem: (k, v) => state.store.set(k, v), getItem: (k) => state.store.get(k) ?? null, removeItem: (k) => state.store.delete(k) },
            clipboard: { writeText: async () => {} }, ...options
        });
        handler.install();
        return { root, header, body, input, elements, win, state, handler, cleanup: () => { handler.uninstall(); root.remove(); delete document.documentElement.dataset.extensionInvalid; } };
    }

    test("real banner: role alert, buttons, text only; Reload and Copy details work", async () => {
        const c = realSetup();
        c.win.dispatchEvent(Object.assign(new Event("error"), { error: new Error("<img src=x onerror=alert(1)> broke") }));
        const banner = c.elements.bannerHost.querySelector("[data-id=unexpected-error]");
        assert.ok(banner);
        assert.equal(banner.getAttribute("role"), "alert");
        assert.equal(banner.querySelector(".banner-text").textContent, "Something went wrong. Your data is safe.");
        assert.deepEqual([...banner.querySelectorAll("button")].map((b) => b.textContent), ["Reload", "Copy details", "Dismiss"]);
        assert.equal(c.root.querySelectorAll("img").length, 0);
        banner.querySelectorAll("button")[1].click();
        await sleep(20);
        assert.ok(c.elements.bannerHost.querySelector("[data-id=unexpected-error]"), "Copy details keeps the banner");
        banner.querySelectorAll("button")[0].click();
        await sleep(20);
        assert.equal(c.state.reloads, 1);
        c.cleanup();
    });

    test("real update banner: header and work area become inert, the banner stays and cannot be dismissed", () => {
        const c = realSetup();
        c.handler.registerRecoveryProvider(() => ({ kind: "editor", itemId: "x", fields: { comments: "typed but not saved" } }));
        assert.equal(c.header.inert, false);
        c.state.valid = false;
        document.dispatchEvent(new Event("visibilitychange"));                       // the tab becomes visible again
        assert.equal(c.header.inert, true);
        assert.equal(c.body.inert, true, "editing is disabled");
        c.input.focus();
        assert.notEqual(document.activeElement, c.input, "an inert field cannot take the focus");
        const banner = c.elements.bannerHost.querySelector("[data-id=context-invalid]");
        assert.equal(banner.getAttribute("role"), "alert");
        assert.deepEqual([...banner.querySelectorAll("button")].map((b) => b.textContent), ["Reload this tab"], "no Dismiss button");
        assert.equal(document.documentElement.dataset.extensionInvalid, "true");
        assert.ok(c.state.store.get(RECOVERY_KEY).includes("typed but not saved"));
        banner.querySelector("button").click();
        assert.equal(c.state.reloads, 1);
        c.cleanup();
        assert.equal(typeof defaultDisableEditing, "function");
    });
}
