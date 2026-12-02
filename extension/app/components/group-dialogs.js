// Dialogs for groups and views (features 3.1 to 3.4): choose a color, choose where the items of a deleted group go, the group
// properties (name and "Is Overview"), and which overview a new KEY block is for.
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

// Name and "Is Overview" of a group. onSubmit({ name, isOverview }) answers like GroupManager.update; a refusal is shown
// and the dialog stays. Renaming an overview group changes its key, so that is warned about. Resolves when it is closed.
export function openGroupPropertiesDialog({ group, onSubmit, opener }) {
    const id = `groupprops-${Math.random().toString(36).slice(2, 8)}`;
    const wasOverview = group.isOverview === true;
    const name = h("input", { type: "text", id: `${id}-name`, class: "group-name-input", value: group.name, maxlength: "64" });
    const overview = h("input", { type: "checkbox", id: `${id}-overview`, class: "group-overview-input" });
    overview.checked = wasOverview;
    const warning = h("p", { class: "group-rename-warning", role: "status" });
    const error = h("p", { class: "field-error", role: "alert", hidden: true });
    const paintWarning = () => {
        const renamed = wasOverview && name.value.trim().replace(/\s+/g, " ") !== group.name;
        const text = renamed ? t("groupOverviewRenameWarning", [group.name]) : "";
        if (warning.textContent !== text) warning.textContent = text;
    };
    name.addEventListener("input", paintWarning);

    let handle;
    const submit = async () => {
        const result = await onSubmit({ name: name.value, isOverview: overview.checked });
        if (result.ok) { handle.close(true); return; }
        error.textContent = t(result.errorKey ?? "settingsInvalidValue");
        error.hidden = false;
    };
    name.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); submit(); } });
    const cancel = h("button", { type: "button", onclick: () => handle.close(false) }, t("dialogCancel"));
    const confirm = h("button", { type: "button", class: "primary", onclick: submit }, t("dialogConfirm"));
    handle = openModalDialog({
        labelledBy: `${id}-title`, opener, className: "group-properties-dialog", initialFocus: name,
        content: [
            h("h2", { id: `${id}-title` }, t("groupPropertiesTitle", [group.name])),
            h("div", { class: "editor-field" }, h("label", { for: name.id }, t("sidebarRenameLabel")), name),
            h("div", { class: "editor-field group-overview-field" }, overview, h("label", { for: overview.id }, t("groupIsOverview"))),
            h("p", { class: "editor-hint" }, t("groupIsOverviewHint")),
            warning, error,
            h("div", { class: "dialog-actions" }, cancel, confirm)
        ]
    });
    return handle.closed;
}

// "Insert KEY block": which overview group it is for. Without one the dialog says so and OK is off.
// Resolves the group's name, or null when the user cancelled.
export async function openKeyBlockDialog({ overviews, opener }) {
    const id = `keyblock-${Math.random().toString(36).slice(2, 8)}`;
    const select = h("select", { id: `${id}-group`, class: "keyblock-group" }, overviews.map((g) => h("option", { value: g.name }, g.name)));
    let handle;
    const cancel = h("button", { type: "button", onclick: () => handle.close(null) }, t("dialogCancel"));
    const confirm = h("button", { type: "button", class: "primary", onclick: () => handle.close(select.value) }, t("dialogConfirm"));
    confirm.disabled = overviews.length === 0;
    handle = openModalDialog({
        labelledBy: `${id}-title`, opener, className: "keyblock-dialog", initialFocus: overviews.length === 0 ? cancel : select,
        content: [
            h("h2", { id: `${id}-title` }, t("keyBlockInsert")),
            overviews.length === 0 ? h("p", {}, t("keyBlockNoOverviews"))
                : h("div", { class: "editor-field" }, h("label", { for: select.id }, t("keyBlockGroupLabel")), select),
            h("div", { class: "dialog-actions" }, cancel, confirm)
        ]
    });
    return (await handle.closed) ?? null;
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
