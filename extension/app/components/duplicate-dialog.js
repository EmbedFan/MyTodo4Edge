// The "Duplicate..." dialog (feature 2.9): which parts of the item are copied. Resolves the options for
// TodoManager.duplicate, or null when the user cancelled. Plain Duplicate does not use a dialog.
import { DEFAULT_DUPLICATE_OPTIONS } from "../core/duplicate.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { openModalDialog } from "./dialog-base.js";

// hasChildren: the item has subitems (the recursive option is offered only then); opener: the button that opened the dialog.
export async function openDuplicateDialog({ todo, hasChildren, opener }) {
    const id = `dup-${Math.random().toString(36).slice(2, 8)}`;
    const defaults = DEFAULT_DUPLICATE_OPTIONS;
    const box = (name, label, checked, disabled = false, hint = null) => {
        const input = h("input", { type: "checkbox", id: `${id}-${name}`, name, checked, disabled });
        return { input, row: h("div", { class: "duplicate-option" }, input, h("label", { for: input.id }, label), hint ? h("p", { class: "delete-parent-hint" }, hint) : null) };
    };
    const boxes = [
        box("copyProperties", t("duplicateCopyProperties"), defaults.copyProperties, false, t("duplicateCopyPropertiesHint")),
        box("copyUrls", t("duplicateCopyUrls"), defaults.copyUrls),
        box("copyLinks", t("duplicateCopyLinks"), defaults.copyLinks, false, t("duplicateCopyLinksHint")),
        box("recursive", t("duplicateRecursive"), defaults.recursive, !hasChildren, hasChildren ? null : t("duplicateNoSubitems"))
    ];

    let handle;
    const cancel = h("button", { type: "button", onclick: () => handle.close(null) }, t("dialogCancel"));
    const confirm = h("button", { type: "button", class: "primary", onclick: () => {
        handle.close(Object.fromEntries(boxes.map(({ input }) => [input.name, input.checked && !input.disabled])));
    } }, t("duplicateConfirm"));
    handle = openModalDialog({
        labelledBy: `${id}-title`, opener, className: "duplicate-dialog", initialFocus: boxes[0].input,
        content: [h("h2", { id: `${id}-title` }, t("duplicateDialogTitle", [todo.title])), ...boxes.map((b) => b.row), h("div", { class: "dialog-actions" }, cancel, confirm)]
    });
    return (await handle.closed) ?? null;
}
