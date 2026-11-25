// Dialog bases (plan 5 "ARIA patterns" and "Screen reader support"):
//  - openModalDialog      role="dialog" aria-modal="true", focus is trapped inside (native showModal), Escape closes,
//                         focus returns to the element that opened it
//  - openNonModalDialog   role="dialog" aria-modal="false" for the preview: the page behind stays usable, Escape closes,
//                         focus returns to the opener
//  - confirmDialog        a modal yes/no question built on the first one
// Every dialog needs a name (label or labelledBy). Content is built by the caller with textContent / dom-utils.
import { h } from "../utils/dom-utils.js";
import { getFocusable, makeFocusable } from "../utils/focus-utils.js";
import { t } from "../utils/i18n.js";

function nameAttributes(dialog, { label, labelledBy, describedBy }) {
    if (!label && !labelledBy) throw new TypeError("A dialog needs a label or labelledBy");
    if (label) dialog.setAttribute("aria-label", label);
    if (labelledBy) dialog.setAttribute("aria-labelledby", labelledBy);
    if (describedBy) dialog.setAttribute("aria-describedby", describedBy);
}

function returnFocus(opener, fallback) {
    const target = opener?.isConnected && typeof opener.focus === "function" ? opener : fallback;
    target?.focus?.();
}

function shared({ doc, dialog, opener, fallbackFocus, onClose }) {
    let done = false;
    let settle;
    const closed = new Promise((resolve) => { settle = resolve; });
    const cleanups = [];
    const close = (result) => {
        if (done) return;
        done = true;
        for (const fn of cleanups.splice(0)) fn();
        if (dialog.open) dialog.close();
        dialog.remove();
        returnFocus(opener, fallbackFocus);
        onClose?.(result);
        settle(result);
    };
    return { close, closed, cleanups, isDone: () => done };
}

// options: content (Node | Node[]), label or labelledBy (+ describedBy), opener (default: the focused element),
// initialFocus (element, default the first focusable one), closeOnEscape (default true), onClose(result), fallbackFocus.
// Returns { element, close(result), closed: Promise<result> }.
export function openModalDialog({ content, label, labelledBy, describedBy, opener = document.activeElement, initialFocus = null, closeOnEscape = true, onClose = null, fallbackFocus = null, className = "", doc = document }) {
    const dialog = doc.createElement("dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    if (className) dialog.className = className;
    nameAttributes(dialog, { label, labelledBy, describedBy });
    makeFocusable(dialog).append(...[content].flat().filter(Boolean));
    const base = shared({ doc, dialog, opener, fallbackFocus, onClose });

    // Escape fires "cancel"; we decide what happens (the native default would close without our focus return).
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); if (closeOnEscape) base.close(undefined); });
    // A <form method="dialog"> inside closes the dialog natively and sets returnValue.
    dialog.addEventListener("close", () => { if (!base.isDone()) base.close(dialog.returnValue || undefined); });

    doc.body.append(dialog);
    dialog.showModal();
    (initialFocus ?? getFocusable(dialog)[0] ?? dialog).focus();
    return { element: dialog, close: base.close, closed: base.closed };
}

// Same options without initialFocus semantics of a trap: the dialog itself takes the focus. Escape closes it from anywhere on
// the page while it is open, because the user may click back into the page.
export function openNonModalDialog({ content, label, labelledBy, describedBy, opener = document.activeElement, onClose = null, fallbackFocus = null, className = "", doc = document }) {
    const dialog = doc.createElement("dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "false");
    if (className) dialog.className = className;
    nameAttributes(dialog, { label, labelledBy, describedBy });
    makeFocusable(dialog).append(...[content].flat().filter(Boolean));
    const base = shared({ doc, dialog, opener, fallbackFocus, onClose });

    const onKey = (event) => { if (event.key === "Escape") { event.preventDefault(); base.close(undefined); } };
    doc.addEventListener("keydown", onKey);
    base.cleanups.push(() => doc.removeEventListener("keydown", onKey));

    doc.body.append(dialog);
    dialog.show();
    dialog.focus();
    return { element: dialog, close: base.close, closed: base.closed };
}

// A yes/no question. Resolves true (confirm) or false (cancel or Escape). A destructive question puts the focus on Cancel.
export function confirmDialog({ title, message, confirmLabel = t("dialogConfirm"), cancelLabel = t("dialogCancel"), destructive = false, opener, doc = document }) {
    const id = `dialog-${Math.random().toString(36).slice(2, 8)}`;
    let handle;
    const cancel = h("button", { type: "button", onclick: () => handle.close(false) }, cancelLabel);
    const confirm = h("button", { type: "button", class: destructive ? "danger" : "primary", onclick: () => handle.close(true) }, confirmLabel);
    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-text`, opener, doc,
        initialFocus: destructive ? cancel : confirm,
        content: [h("h2", { id: `${id}-title` }, title), h("p", { id: `${id}-text` }, message), h("div", { class: "dialog-actions" }, cancel, confirm)]
    });
    return handle.closed.then((result) => result === true);
}
