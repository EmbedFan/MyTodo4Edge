// The header's Undo button, its history menu and the Ctrl+Z shortcut (plan 14.4 "Undo controls", plan 5 "Shortcut rules").
//  - The Undo button undoes the newest step; its tooltip names the action ("Undo: delete 'Write report'").
//  - The small arrow opens a menu with the steps, newest first. Choosing step N undoes it and every newer step,
//    and the menu says how many steps that is.
//  - Ctrl+Z (Cmd+Z) acts only when focus is outside a text field and no dialog is open. There is no redo in 1.0.
// Texts come from messages.json and are set as text.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";

const TEXT_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export function isTypingTarget(element) {
    return Boolean(element) && (TEXT_TAGS.has(element.tagName) || element.isContentEditable === true);
}

// elements: { undoButton, historyButton, menu }. undo: UndoManager. storage: StorageManager (for onCommit).
// announce(text, { assertive }) tells screen readers (the live-region helper arrives with feature 1.13/1.14).
// isDialogOpen(): true while a modal dialog is open. Returns { refresh, destroy }.
// beforeUndo(): async; saves the open editor first (AC-69). Returning false cancels the undo.
export function bindUndoControls({ elements, undo, storage, events, announce = () => {}, beforeUndo = async () => true, isDialogOpen = () => document.querySelector("dialog[open], [aria-modal=true]") !== null, doc = document }) {
    const { undoButton, historyButton, menu } = elements;

    const labelOf = (entry) => entry.label || t("undoUnnamed");

    function closeMenu({ focusButton = false } = {}) {
        menu.hidden = true;
        historyButton.setAttribute("aria-expanded", "false");
        if (focusButton) historyButton.focus();
    }

    function refresh() {
        const steps = undo.list();
        const empty = steps.length === 0;
        undoButton.disabled = empty;
        historyButton.disabled = empty;
        const tip = empty ? t("undoNothing") : t("undoTooltip", [labelOf(steps[0])]);
        undoButton.title = tip;
        undoButton.setAttribute("aria-label", tip);
        if (empty) closeMenu();
        else if (!menu.hidden) fillMenu(steps);
    }

    function fillMenu(steps) {
        menu.replaceChildren(...steps.map((entry, index) => h("button", { type: "button", role: "menuitem", tabindex: "-1", dataset: { id: entry.id }, onclick: () => run(entry.id) },
            labelOf(entry),
            h("span", { class: "undo-more" }, index === 0 ? t("undoThisStep") : tPlural("undoNewerSteps", index)))));
    }

    function openMenu() {
        const steps = undo.list();
        if (steps.length === 0) return;
        fillMenu(steps);
        menu.hidden = false;
        historyButton.setAttribute("aria-expanded", "true");
        menu.querySelector("button")?.focus();
    }

    async function run(id) {
        const wasMenu = !menu.hidden;
        if (wasMenu) closeMenu({ focusButton: true });
        // The open editor is saved first, so its edit becomes a step of its own and the undo does not run over unsaved text.
        if (!(await beforeUndo())) return { ok: false, reason: "cancelled" };
        const outcome = await undo.undo(id);
        if (outcome.ok) {
            announce(outcome.count === 1 ? t("undoDone", [outcome.labels[0] || t("undoUnnamed")]) : t("undoDoneMany", [String(outcome.count)]), { assertive: false });
        } else if (outcome.reason === "notFound" || outcome.reason === "empty" || outcome.reason === "notNewest") {
            announce(t("undoGone"), { assertive: false });
        } else {
            announce(t("undoFailed"), { assertive: true });
        }
        refresh();
        return outcome;
    }

    const onUndoClick = () => run(undefined);
    const onHistoryClick = () => (menu.hidden ? openMenu() : closeMenu({ focusButton: true }));
    const onHistoryKey = (event) => { if (event.key === "ArrowDown" && menu.hidden) { event.preventDefault(); openMenu(); } };
    const onMenuKey = (event) => {
        const items = [...menu.querySelectorAll("button")];
        const at = items.indexOf(doc.activeElement);
        const go = (i) => { event.preventDefault(); items[(i + items.length) % items.length]?.focus(); };
        if (event.key === "ArrowDown") go(at + 1);
        else if (event.key === "ArrowUp") go(at - 1);
        else if (event.key === "Home") go(0);
        else if (event.key === "End") go(items.length - 1);
        else if (event.key === "Escape") { event.preventDefault(); closeMenu({ focusButton: true }); }
        else if (event.key === "Tab") closeMenu();
    };
    const onOutside = (event) => { if (!menu.hidden && !menu.contains(event.target) && event.target !== historyButton) closeMenu(); };
    const onShortcut = (event) => {
        if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        if (isTypingTarget(doc.activeElement) || isDialogOpen()) return;      // the field or dialog keeps its own Ctrl+Z
        event.preventDefault();
        if (undo.size() > 0) run(undefined);
    };

    undoButton.addEventListener("click", onUndoClick);
    historyButton.addEventListener("click", onHistoryClick);
    historyButton.addEventListener("keydown", onHistoryKey);
    menu.addEventListener("keydown", onMenuKey);
    doc.addEventListener("click", onOutside);
    doc.addEventListener("keydown", onShortcut);
    const offCommit = storage.onCommit(refresh);
    const offSynced = events.on(EVENTS.STORAGE_SYNCED, refresh);
    refresh();

    return {
        refresh,
        destroy() {
            undoButton.removeEventListener("click", onUndoClick);
            historyButton.removeEventListener("click", onHistoryClick);
            historyButton.removeEventListener("keydown", onHistoryKey);
            menu.removeEventListener("keydown", onMenuKey);
            doc.removeEventListener("click", onOutside);
            doc.removeEventListener("keydown", onShortcut);
            offCommit();
            offSynced();
        }
    };
}
