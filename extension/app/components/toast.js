// One consistent way to tell the user what happened (plan 5 "Screen reader support", 14.4 "Failed writes"):
//  - announce(text)      a message for screen readers only (polite, or assertive for failures)
//  - toast(...)          a short message that stays 8 seconds in the tab where the action happened, with an optional
//                        action button such as Undo; it pauses while the pointer or focus is on it
//  - undoToast(...)      a toast whose Undo button checks that its step is still the newest step, otherwise it closes
//  - banner(...)         a persistent, non-blocking message with buttons ([Retry] [Dismiss] ...)
//  - failedWrite(...)    "Could not save - your change was not applied. [Retry] [Dismiss]" (role=alert)
//  - createSaveStatus    the "All changes saved" / "Not saved" indicator of the status bar (role=status)
// Live regions exist in index.html from the start (a region that is created together with its text is often not announced).
// All texts come from messages.json and are set as text, never as HTML.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

export const TOAST_DURATION_MS = 8000;
const MAX_TOASTS = 3;

export const SAVE_STATES = Object.freeze({ SAVED: "saved", SAVING: "saving", UNSAVED: "unsaved", FAILED: "failed" });
const SAVE_STATE_KEYS = { saved: "saveStatusSaved", saving: "saveStatusSaving", unsaved: "saveStatusUnsaved", failed: "saveStatusFailed" };

// element: a role="status" element (the status bar field).
export function createSaveStatus(element) {
    let state = null;
    const api = {
        set(next) {
            if (!SAVE_STATE_KEYS[next]) throw new TypeError(`Unknown save state: ${String(next)}`);
            if (next === state) return;
            state = next;
            element.dataset.state = next;
            element.textContent = t(SAVE_STATE_KEYS[next]);
        },
        get: () => state
    };
    api.set(SAVE_STATES.SAVED);
    return api;
}

// elements: { toastHost, bannerHost, politeRegion, assertiveRegion } (or none: they are found by id in `doc`).
export function createNotifier({ elements, doc = document, timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id) }, toastMs = TOAST_DURATION_MS } = {}) {
    const el = elements ?? {
        toastHost: doc.getElementById("toasts"), bannerHost: doc.getElementById("banners"),
        politeRegion: doc.getElementById("live-polite"), assertiveRegion: doc.getElementById("live-assertive")
    };
    const toasts = new Map();       // key -> { element, close }
    const banners = new Map();      // id -> { element, close }
    let seq = 0;

    // ---- screen reader only messages
    const pending = new Map();
    function announce(text, { assertive = false } = {}) {
        const region = assertive ? el.assertiveRegion : el.politeRegion;
        // Clearing first makes the same text announce again.
        region.textContent = "";
        if (pending.has(region)) timers.clearTimeout(pending.get(region));
        pending.set(region, timers.setTimeout(() => { region.textContent = text; pending.delete(region); }, 30));
    }

    // ---- toasts
    // extraActions: more buttons before the main action, [{ label, onClick }] (for example [Show in group] next to [Undo]).
    function toast({ message, actionLabel = null, onAction = null, extraActions = [], onClose = null, key = `toast-${++seq}`, durationMs = toastMs, dismissible = true } = {}) {
        toasts.get(key)?.close();
        let timer = null;
        let closed = false;
        const close = () => {
            closed = true;
            if (timer !== null) timers.clearTimeout(timer);
            node.remove();
            if (toasts.get(key)?.element === node) toasts.delete(key);
            onClose?.();
        };
        const start = () => { if (!closed && durationMs > 0) timer = timers.setTimeout(close, durationMs); };
        const stop = () => { if (timer !== null) { timers.clearTimeout(timer); timer = null; } };

        const action = actionLabel ? h("button", { type: "button", class: "toast-action", onclick: async () => {
            stop();
            try { await onAction?.(); } finally { close(); }
        } }, actionLabel) : null;
        const extras = extraActions.map((a) => h("button", { type: "button", class: "toast-action", onclick: async () => {
            stop();
            try { await a.onClick?.(); } finally { close(); }
        } }, a.label));
        const dismiss = dismissible ? h("button", { type: "button", class: "toast-close", "aria-label": t("toastDismiss"), onclick: close }, "×") : null;
        const node = h("div", { class: "toast", dataset: { key } }, h("span", { class: "toast-text" }, message), extras, action, dismiss);
        // The pointer or the keyboard focus on a toast keeps it open.
        node.addEventListener("pointerenter", stop);
        node.addEventListener("pointerleave", () => { if (timer === null && node.isConnected) start(); });
        node.addEventListener("focusin", stop);
        node.addEventListener("focusout", () => { if (timer === null && node.isConnected && !node.contains(doc.activeElement)) start(); });

        el.toastHost.append(node);
        toasts.set(key, { element: node, close });
        start();
        while (toasts.size > MAX_TOASTS) toasts.values().next().value.close();       // the oldest goes first
        return { close, element: node };
    }

    // A toast with an Undo button for the step `stepId` (default: the newest). Pressing Undo undoes exactly that step,
    // and only while it is still the newest one; when another change made it stale the toast closes by itself.
    function undoToast({ message, undo, storage, events, stepId = undo.peek()?.id, key = "undo-toast", extraActions = [] }) {
        const offs = [];
        const staleCheck = () => { if (!undo.isNewest(stepId)) handle.close(); };
        const handle = toast({
            message, key, actionLabel: t("toastUndo"), extraActions,
            onAction: async () => {
                const outcome = await undo.undo(stepId, { onlyIfNewest: true });
                if (outcome.ok) announce(t("undoDone", [outcome.labels[0] || t("undoUnnamed")]));
                else if (outcome.reason === "failed") announce(t("undoFailed"), { assertive: true });
                else announce(t("undoGone"));
            },
            // Whatever closes the toast (button, timeout, newer change, replacement) also removes the listeners.
            onClose: () => { for (const off of offs.splice(0)) off(); }
        });
        offs.push(storage.onCommit(staleCheck), events.on(EVENTS.STORAGE_SYNCED, staleCheck));
        return handle;
    }

    // ---- banners
    // actions: [{ label, onClick, primary }]. onClick may return false to keep the banner open. A Dismiss button is added
    // unless dismissible is false. role "alert" for failures and conflicts, "status" for information.
    function banner({ id, message, role = "status", actions = [], dismissible = true }) {
        banners.get(id)?.close();
        const close = () => { node.remove(); banners.delete(id); };
        const buttons = actions.map((a) => h("button", { type: "button", class: a.primary ? "primary" : "", onclick: async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            let keep = false;
            try { keep = (await a.onClick?.()) === false; } finally { if (keep) button.disabled = false; else if (node.isConnected) close(); }
        } }, a.label));
        if (dismissible) buttons.push(h("button", { type: "button", onclick: close }, t("bannerDismiss")));
        const node = h("div", { class: `banner banner-${role}`, role, dataset: { id } },
            h("span", { class: "banner-text" }, message), h("span", { class: "banner-actions" }, buttons));
        el.bannerHost.append(node);
        banners.set(id, { element: node, close });
        return { close, element: node };
    }

    // "Could not save - your change was not applied. [Retry] [Dismiss]". retry() runs the failed action again; it should
    // resolve when the save worked (the banner closes) and may throw when it failed again (the banner stays).
    function failedWrite({ retry = null, onRetried = null } = {}) {
        const actions = retry ? [{
            label: t("failedWriteRetry"), primary: true,
            onClick: async () => {
                try { await retry(); } catch { return false; }
                onRetried?.();
                return true;
            }
        }] : [];
        return banner({ id: "failed-write", role: "alert", message: t("failedWriteMessage"), actions });
    }

    const api = {
        announce, toast, undoToast, banner, failedWrite,
        closeBanner: (id) => banners.get(id)?.close(),
        hasBanner: (id) => banners.has(id),
        closeAllToasts: () => { for (const entry of [...toasts.values()]) entry.close(); }
    };
    return api;
}
