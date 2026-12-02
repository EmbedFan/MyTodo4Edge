// The shared drag-and-drop mechanism (feature 6.1): a thin wrapper around the native HTML Drag and Drop events. Mouse only; every action that
// can be dragged is also reachable through the editor and the action menu.
//
//   draggable(element, getPayload)        makes an element a drag source; the dragged item becomes semi-transparent
//   target(element, { describe, drop })   makes an element a drop target
//        describe(payload, event) -> null (not a target for this drag) | { ok: true, label, effect? } | { ok: false, reason }
//        drop(payload, event, verdict)     only called for an accepted verdict
//
// While dragging, valid targets are highlighted, invalid ones show the prohibited cursor, and a small hint near the pointer names the intended
// operation or the reason for the refusal. Nothing is changed here: describe() asks the pure rules (core/drop-rules), drop() calls a manager.
// Only drags that started inside this page are accepted (a file or a text from elsewhere is ignored). A refused drop is announced politely.
import { zoneOfPosition } from "../core/drop-zones.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

export const DROP_TYPE = "application/x-todo-edge";

export const REASON_KEYS = {
    self: "relReasonSelf", cycle: "relReasonCycle", differentGroup: "relReasonDifferentGroup", tooDeep: "relReasonTooDeep", subitemMove: "dropReasonSubitemMove",
    selfLink: "relReasonSelfLink", duplicateLink: "relReasonDuplicateLink", notLinked: "relReasonNotLinked", notFound: "relReasonNotFound", invalidParent: "relReasonInvalidParent",
    alreadyChild: "dropReasonAlreadyChild", sameGroup: "dropReasonSameGroup", virtualTarget: "dropReasonVirtual", overviewTarget: "dropReasonOverview", reorderNotAllowed: "dropReasonReorder",
    samePlace: "dropReasonSamePlace", reorderOtherGroup: "dropReasonReorderGroup", groupOnly: "dropReasonGroupOnly", closedByParent: "relReasonClosedByParent"
};

// The sentence for a refusal code (the codes of the relationship rules and of the drop itself).
export const reasonText = (reason) => t(REASON_KEYS[reason] ?? "pickerReasonOther");

// Where in an element the pointer is: "top" | "middle" | "bottom" (the outer quarters are the edges).
export function zoneOf(event, element) {
    const rect = element.getBoundingClientRect();
    return zoneOfPosition(event.clientY - rect.top, rect.height);
}

export function createDragDrop({ announce = () => {}, doc = document } = {}) {
    let state = null;                          // { payload, source } while a drag of this page is running
    let hint = null;
    let lastRefusal = null;
    let hovered = null;

    const showHint = (text, event, ok) => {
        if (!hint) { hint = h("div", { class: "drop-hint", "aria-hidden": "true" }); doc.body.append(hint); }
        hint.textContent = text;
        hint.dataset.ok = String(ok);
        hint.style.left = `${event.clientX + 14}px`;
        hint.style.top = `${event.clientY + 14}px`;
        hint.hidden = !text;
    };
    const clearHover = () => { if (hovered) { hovered.classList.remove("drop-valid", "drop-invalid"); hovered.removeAttribute("data-drop-zone"); hovered = null; } if (hint) hint.hidden = true; };
    const finish = () => {
        clearHover();
        state?.source.classList.remove("is-dragging");
        doc.body.classList.remove("is-dragging-item");
        hint?.remove();
        hint = null;
        state = null;
    };

    function draggable(element, getPayload) {
        element.draggable = true;
        element.addEventListener("dragstart", (event) => {
            if (event.target.closest?.("input, textarea, select")) return;
            const payload = getPayload(event);
            if (!payload) { event.preventDefault(); return; }
            state = { payload, source: element };
            lastRefusal = null;
            event.dataTransfer.effectAllowed = "all";
            event.dataTransfer.setData(DROP_TYPE, payload.id);
            event.stopPropagation();                         // a row inside a draggable row must not start the outer drag too
            // The browser draws its drag image before the class changes the look.
            setTimeout(() => element.classList.add("is-dragging"), 0);
            doc.body.classList.add("is-dragging-item");
        });
        element.addEventListener("dragend", (event) => {
            const refused = lastRefusal;
            const cancelled = event.dataTransfer?.dropEffect === "none";
            finish();
            if (refused && cancelled) announce(refused);
            lastRefusal = null;
        });
    }

    function target(element, { describe, drop }) {
        const over = (event) => {
            if (!state) return;
            const verdict = describe(state.payload, event);
            if (verdict === null || verdict === undefined) { element.classList.remove("drop-valid", "drop-invalid"); return; }
            event.preventDefault();
            event.stopPropagation();
            if (hovered && hovered !== element) hovered.classList.remove("drop-valid", "drop-invalid");
            hovered = element;
            if (verdict.ok) {
                event.dataTransfer.dropEffect = verdict.effect ?? "move";
                element.classList.add("drop-valid");
                element.classList.remove("drop-invalid");
                if (verdict.zone) element.dataset.dropZone = verdict.zone; else element.removeAttribute("data-drop-zone");
                showHint(verdict.label ?? "", event, true);
                lastRefusal = null;
            } else {
                event.dataTransfer.dropEffect = "none";                 // the prohibited cursor
                element.classList.add("drop-invalid");
                element.classList.remove("drop-valid");
                element.removeAttribute("data-drop-zone");
                const text = verdict.text ?? reasonText(verdict.reason);
                showHint(text, event, false);
                lastRefusal = text;
            }
        };
        element.addEventListener("dragenter", over);
        element.addEventListener("dragover", over);
        element.addEventListener("dragleave", (event) => {
            if (event.relatedTarget && element.contains(event.relatedTarget)) return;
            element.classList.remove("drop-valid", "drop-invalid");
            element.removeAttribute("data-drop-zone");
            if (hovered === element) hovered = null;
        });
        element.addEventListener("drop", (event) => {
            if (!state) return;
            const verdict = describe(state.payload, event);
            if (verdict === null || verdict === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            const payload = state.payload;
            clearHover();
            if (verdict.ok) { lastRefusal = null; drop(payload, event, verdict); }
            else announce(verdict.text ?? reasonText(verdict.reason));
        });
    }

    return { draggable, target, current: () => state?.payload ?? null, isDragging: () => state !== null, reasonText, cancel: finish };
}
