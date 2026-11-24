// Unexpected errors and extension updates (plan 14.4 "Extension update or reload" and "Unexpected errors").
//
//  - One global handler for `error` and `unhandledrejection`: logs a short line to the console, shows a non-blocking banner
//    "Something went wrong. Your data is safe. [Reload] [Copy details]", keeps the last 20 errors in memory for the
//    diagnostics, and NEVER writes data (it has no access to storage) and never sends anything anywhere.
//  - When Edge updates or reloads the extension, tabs that are already open lose their connection ("Extension context
//    invalidated"). The handler checks chrome.runtime.id after a failed call and when the tab becomes visible; when the
//    context is gone it shows the persistent banner "My TODO List was updated. [Reload this tab]", disables editing and
//    keeps unsaved text in a recovery copy in sessionStorage, which is offered after the reload.
//
// Recorded errors never contain user text: messages are shortened and quoted text and URLs are replaced, stacks are
// reduced to file:line:column of the extension's own code.
import { t } from "../utils/i18n.js";

export const MAX_ERRORS = 20;
export const RECOVERY_KEY = "mytodo.recovery";
const MAX_MESSAGE = 160;
const MAX_FRAMES = 4;
const INVALIDATED = /Extension context invalidated/i;
const BENIGN = /ResizeObserver loop/i;

// Shortens a message and removes what could be user text: quoted text (unless it is a plain identifier such as a property
// name) and URLs.
export function sanitizeMessage(message) {
    let text = String(message ?? "");
    text = text.replace(/\b(?:https?|file|chrome-extension|blob|data):[^\s)'"]+/gi, "<url>");
    text = text.replace(/(["'`])((?:(?!\1).){0,200}?)\1/g, (match, quote, inner) => (/^[A-Za-z_$][\w$.\-]{0,40}$/.test(inner) ? match : `${quote}…${quote}`));
    text = text.replace(/\s+/g, " ").trim();
    return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE - 1)}…` : text;
}

// "at fn (chrome-extension://id/app/x.js:12:5)" -> "fn app/x.js:12:5"; at most four frames.
export function sanitizeStack(stack) {
    const frames = [];
    for (const line of String(stack ?? "").split("\n")) {
        const match = /^\s*at\s+(?:(.*?)\s+\()?(?:[a-z-]+:\/\/[^/]*\/)?([^():?#]*?)(?:[?#][^:]*)?:(\d+):(\d+)\)?\s*$/i.exec(line);
        if (!match) continue;
        const [, fn, file, row, col] = match;
        frames.push(`${fn ? `${fn} ` : ""}${file || "<anonymous>"}:${row}:${col}`);
        if (frames.length >= MAX_FRAMES) break;
    }
    return frames;
}

function describe(reason, fallbackKind) {
    if (reason instanceof Error || (reason && typeof reason === "object" && "message" in reason)) {
        return { name: String(reason.name || "Error"), message: sanitizeMessage(reason.message), where: sanitizeStack(reason.stack), kind: fallbackKind };
    }
    // A rejected string or other value: record that it happened, not the value.
    return { name: "Rejection", message: sanitizeMessage(typeof reason === "string" ? reason : typeof reason), where: [], kind: fallbackKind };
}

// What a recovery copy from a previous tab looks like after the reload: { savedAt, entries } or null. Reading removes it.
export function takeSessionRecovery(store = globalThis.sessionStorage) {
    try {
        const raw = store.getItem(RECOVERY_KEY);
        if (raw === null) return null;
        store.removeItem(RECOVERY_KEY);
        const data = JSON.parse(raw);
        return data && Array.isArray(data.entries) ? data : null;
    } catch {
        return null;
    }
}

// options:
//   notifier        the banner component (createNotifier)
//   win             where to listen (default window)
//   runtime         chrome.runtime (default the real one); its `id` disappears when the context is invalidated
//   sessionStore    where the recovery copy goes (default sessionStorage)
//   reload()        reloads the tab
//   clipboard       { writeText } (default navigator.clipboard)
//   log             console-like (default console)
//   now()           ISO timestamp
//   disableEditing()/enableEditing   what "editing is disabled" does (default: inert on the header and the work area)
//   version         extension version for the diagnostics
export function createErrorHandler({
    notifier, win = globalThis.window, runtime = globalThis.chrome?.runtime, sessionStore = globalThis.sessionStorage,
    reload = () => globalThis.location.reload(), clipboard = globalThis.navigator?.clipboard, log = console,
    now = () => new Date().toISOString(), disableEditing = defaultDisableEditing, version = null, doc = globalThis.document
} = {}) {
    const errors = [];
    const providers = new Set();
    let invalidated = false;

    function contextValid() {
        try { return Boolean(runtime?.id); } catch { return false; }
    }

    function remember(entry) {
        const last = errors.at(-1);
        if (last && last.name === entry.name && last.message === entry.message) { last.count++; last.at = entry.at; return; }
        errors.push({ ...entry, count: 1 });
        while (errors.length > MAX_ERRORS) errors.shift();
    }

    function diagnosticsText() {
        const lines = [
            "My TODO List diagnostics",
            `Version: ${version ?? safeVersion()}`,
            `Browser: ${globalThis.navigator?.userAgent?.match(/Edg\/[\d.]+/)?.[0] ?? "unknown"}`,
            `Extension context: ${contextValid() ? "ok" : "invalid"}`,
            `Errors (last ${errors.length}):`
        ];
        errors.forEach((e, i) => {
            lines.push(`${i + 1}. ${e.at} ${e.kind} ${e.name}: ${e.message}${e.count > 1 ? ` (x${e.count})` : ""}`);
            for (const frame of e.where) lines.push(`     at ${frame}`);
        });
        return lines.join("\n");
    }
    function safeVersion() {
        try { return runtime?.getManifest?.().version ?? "unknown"; } catch { return "unknown"; }
    }

    async function copyDetails() {
        try {
            await clipboard.writeText(diagnosticsText());
            notifier.announce(t("errorCopied"));
        } catch {
            notifier.announce(t("errorCopyFailed"), { assertive: true });
        }
    }

    function showGenericBanner() {
        notifier.banner({
            id: "unexpected-error", role: "alert", message: t("errorSomethingWrong"),
            actions: [{ label: t("errorReload"), primary: true, onClick: () => { reload(); } }, { label: t("errorCopyDetails"), onClick: async () => { await copyDetails(); return false; } }]
        });
    }

    // Called with anything that was thrown or rejected. Never throws, never touches storage.
    function handle(reason, kind) {
        try {
            const text = String(reason?.message ?? reason ?? "");
            if (BENIGN.test(text)) return;
            if (INVALIDATED.test(text) || !contextValid()) { markInvalidated(); return; }
            const entry = { at: now(), ...describe(reason, kind) };
            remember(entry);
            log.error(`[My TODO List] ${entry.kind}: ${entry.name} ${entry.message}`);
            showGenericBanner();
        } catch {
            // the handler must never make things worse
        }
    }

    // The extension was updated or reloaded: this tab can no longer talk to it.
    function markInvalidated() {
        if (invalidated) return;
        invalidated = true;
        saveRecoveryCopy();
        try { disableEditing(doc); } catch { /* ignore */ }
        notifier.closeBanner?.("unexpected-error");
        notifier.closeBanner?.("failed-write");
        notifier.banner({
            id: "context-invalid", role: "alert", message: t("updatedBannerMessage"), dismissible: false,
            actions: [{ label: t("updatedBannerReload"), primary: true, onClick: () => { reload(); return false; } }]
        });
    }

    // Unsaved text of the open editor goes to sessionStorage (it survives the reload of this tab, nothing else sees it).
    function saveRecoveryCopy() {
        const entries = [];
        for (const provider of providers) {
            try { const entry = provider(); if (entry) entries.push(entry); } catch { /* a provider must not stop the others */ }
        }
        if (entries.length === 0) return;
        try { sessionStore.setItem(RECOVERY_KEY, JSON.stringify({ savedAt: now(), entries })); } catch { /* storage full or blocked: nothing more to do */ }
    }

    const onError = (event) => handle(event.error ?? { name: "Error", message: event.message, stack: "" }, "error");
    const onRejection = (event) => handle(event.reason, "unhandledrejection");
    const onVisible = () => { if (doc?.visibilityState === "visible") checkContext(); };

    // After a failed call, and when the tab becomes visible again.
    function checkContext() {
        if (!contextValid()) markInvalidated();
        return !invalidated;
    }

    function install() {
        win.addEventListener("error", onError);
        win.addEventListener("unhandledrejection", onRejection);
        doc?.addEventListener?.("visibilitychange", onVisible);
        return uninstall;
    }
    function uninstall() {
        win.removeEventListener("error", onError);
        win.removeEventListener("unhandledrejection", onRejection);
        doc?.removeEventListener?.("visibilitychange", onVisible);
    }

    return {
        install, uninstall, handle, checkContext,
        getErrors: () => errors.map((e) => ({ ...e, where: [...e.where] })),
        clear: () => { errors.length = 0; },
        diagnosticsText,
        isInvalidated: () => invalidated,
        // The editor registers what it would lose: () => ({ kind: "editor", itemId, fields: {...} }) or null.
        registerRecoveryProvider(fn) { providers.add(fn); return () => providers.delete(fn); }
    };
}

// Default for "editing is disabled": the header and the work area become inert and the controls disabled; the banner area
// and the status bar stay usable.
export function defaultDisableEditing(doc = document) {
    for (const selector of [".app-header", ".app-body"]) doc.querySelector(selector)?.setAttribute("inert", "");
    doc.documentElement.dataset.extensionInvalid = "true";
}
