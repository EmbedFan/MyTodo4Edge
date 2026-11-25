// Dialogs for groups and views (features 3.1 to 3.4): choose a color, choose where the items of a deleted group go.
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { createColorPicker } from "./color-picker.js";
import { openModalDialog } from "./dialog-base.js";

// Color of a group or a virtual view. Every pick is reported at once through onChange(color) (null = follow the theme);
// the dialog just closes. Resolves when it is closed.
export function openColorDialog({ title, color, onChange, opener }) {
    const id = `colordlg-${Math.random().toString(36).slice(2, 8)}`;
    const host = h("div", { class: "color-dialog-picker" });
    const picker = createColorPicker({ host, onChange, idPrefix: id });
    picker.setColor(color);
    let handle;
    const close = h("button", { type: "button", class: "primary", onclick: () => handle.close() }, t("dialogClose"));
    handle = openModalDialog({
        labelledBy: `${id}-title`, opener, className: "color-dialog",
        content: [h("h2", { id: `${id}-title` }, title), host, h("div", { class: "dialog-actions" }, close)]
    });
    return handle.closed;
}

// "Delete group": which group receives the items. groups: the other groups (never empty: the last group cannot be deleted);
// preferredId: the group that is preselected. Resolves the chosen group id, or null when the user cancelled.
export async function openDeleteGroupDialog({ group, groups, counts, preferredId = null, opener }) {
    const id = `delgroup-${Math.random().toString(36).slice(2, 8)}`;
    const target = h("select", { id: `${id}-target`, class: "delete-parent-target" }, groups.map((g) => h("option", { value: g.id }, g.name)));
    target.value = groups.some((g) => g.id === preferredId) ? preferredId : groups[0].id;
    const message = counts.items === 0 ? t("deleteGroupEmpty") : t("deleteGroupMessage", [String(counts.items), String(counts.subitems)]);
    let handle;
    const cancel = h("button", { type: "button", onclick: () => handle.close(null) }, t("dialogCancel"));
    const confirm = h("button", { type: "button", class: "danger", onclick: () => handle.close(target.value) }, t("deleteGroupConfirm"));
    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-text`, opener, className: "delete-group-dialog", initialFocus: cancel,
        content: [
            h("h2", { id: `${id}-title` }, t("deleteGroupTitle", [group.name])),
            h("p", { id: `${id}-text` }, message),
            h("div", { class: "editor-field" }, h("label", { for: target.id }, t("deleteGroupTarget")), target),
            h("div", { class: "dialog-actions" }, cancel, confirm)
        ]
    });
    return (await handle.closed) ?? null;
}
