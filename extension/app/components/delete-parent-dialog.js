// The delete-parent dialog (feature 2.7): an item with subitems is never deleted silently. The user chooses
//   Detach              the subitems become top-level items in the same group
//   Move subitems       the subitems go under another item of the same group (the grandparent is preselected)
//   Delete subitems too the whole subtree is deleted, after a second confirmation that states how many items go
// Phase 5 replaces the simple select of the move target with the item picker.
import { CHILD_MODES, reasonMessageKey } from "../core/relationship-rules.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { confirmDialog, openModalDialog } from "./dialog-base.js";

// todos: TodoManager; todo: the item to delete; counts: { children, descendants }; confirm: tests replace the second dialog.
// Resolves { children, newParentId? } or null when the user cancelled.
export async function openDeleteParentDialog({ todos, todo, counts, opener, confirm = confirmDialog }) {
    const id = `delparent-${Math.random().toString(36).slice(2, 8)}`;
    const candidates = todos.reparentCandidates(todo.id);
    const preselected = candidates.some((c) => c.id === todo.parentId) ? todo.parentId : (candidates[0]?.id ?? null);

    const modes = [
        { mode: CHILD_MODES.DETACH, label: t("deleteParentDetach"), hint: t("deleteParentDetachHint") },
        ...(candidates.length > 0 ? [{ mode: CHILD_MODES.REPARENT, label: t("deleteParentReparent"), hint: t("deleteParentReparentHint") }] : []),
        { mode: CHILD_MODES.DELETE_DESCENDANTS, label: t("deleteParentDeleteAll"), hint: t("deleteParentDeleteAllHint", [String(counts.descendants + 1)]) }
    ];

    const target = h("select", { id: `${id}-target`, class: "delete-parent-target", "aria-label": t("deleteParentTarget"), disabled: true },
        candidates.map((c) => h("option", { value: c.id }, c.title)));
    if (preselected !== null) target.value = preselected;
    const error = h("p", { class: "field-error", role: "alert", hidden: true });

    const radios = modes.map(({ mode, label, hint }, index) => {
        const input = h("input", { type: "radio", name: `${id}-mode`, id: `${id}-${mode}`, value: mode, checked: index === 0 });
        input.addEventListener("change", () => { target.disabled = input.value !== CHILD_MODES.REPARENT || !input.checked; error.hidden = true; });
        return h("div", { class: "delete-parent-option" }, input, h("label", { for: input.id }, label), h("p", { class: "delete-parent-hint" }, hint),
            mode === CHILD_MODES.REPARENT ? target : null);
    });
    const selectedMode = () => radios.map((row) => row.querySelector("input")).find((input) => input.checked).value;

    let handle;
    const cancel = h("button", { type: "button", onclick: () => handle.close(null) }, t("dialogCancel"));
    const proceed = h("button", { type: "button", class: "primary", onclick: async () => {
        const mode = selectedMode();
        const choice = mode === CHILD_MODES.REPARENT ? { children: mode, newParentId: target.value } : { children: mode };
        // The depth limit and the other rules are checked here, so the dialog can explain and stay open.
        const check = todos.checkRemove(todo.id, choice);
        if (!check.ok) { error.textContent = t(reasonMessageKey(check.reason)); error.hidden = false; return; }
        if (mode === CHILD_MODES.DELETE_DESCENDANTS) {
            const sure = await confirm({
                title: t("deleteAllTitle", [String(counts.descendants + 1)]),
                message: t("deleteAllMessage", [todo.title, String(counts.descendants)]),
                confirmLabel: t("deleteAllConfirm", [String(counts.descendants + 1)]), destructive: true, opener: proceed
            });
            if (!sure) return;                                   // back to the choice
        }
        handle.close(choice);
    } }, t("deleteParentContinue"));

    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-text`, opener, className: "delete-parent-dialog", initialFocus: radios[0].querySelector("input"),
        content: [
            h("h2", { id: `${id}-title` }, t("deleteParentTitle", [todo.title])),
            h("p", { id: `${id}-text` }, t("deleteParentIntro")),
            h("div", { class: "delete-parent-options", role: "radiogroup", "aria-labelledby": `${id}-title` }, radios),
            error,
            h("div", { class: "dialog-actions" }, cancel, proceed)
        ]
    });
    const result = await handle.closed;
    return result ?? null;
}
