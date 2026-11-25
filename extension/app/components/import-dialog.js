// The dialogs of the import (feature 3.8): the options with the preview, "this file cannot be imported", "the import failed and
// your data was restored". Texts come from messages.json and are set as text; nothing from the file is ever used as markup.
import { h } from "../utils/dom-utils.js";
import { formatDateTime } from "../utils/date-utils.js";
import { t, tPlural } from "../utils/i18n.js";
import { openModalDialog } from "./dialog-base.js";

const REJECT_KEYS = { notJson: "importNotJson", notObject: "importNotObject", noSchemaVersion: "importNoVersion", structure: "importStructure" };

// The reason a file was rejected, as a message (the technical problems of a damaged file are listed separately).
export function rejectionMessage(result) {
    if (result.reason === "newer") return t("importNewer", [result.appVersion ?? String(result.schemaVersion)]);
    if (result.reason === "structure") return t("importStructure", [String(result.total ?? result.problems?.length ?? 0)]);
    return t(REJECT_KEYS[result.reason] ?? "importNotObject");
}

// "where id field code" in plain words for the first problems of a damaged file (no user text, only ids and field names).
export function problemLines(problems = [], limit = 8) {
    return problems.slice(0, limit).map((p) => [p.where, p.id ? `#${p.id.slice(0, 8)}` : null, p.field ?? null, p.code].filter(Boolean).join(" · "));
}

// The file cannot be imported at all; the data is unchanged. Resolves when closed.
export function openImportRejectedDialog({ result, fileName = "", opener }) {
    const id = `imprej-${Math.random().toString(36).slice(2, 8)}`;
    let handle;
    const lines = problemLines(result.problems);
    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-text`, opener, className: "import-dialog",
        content: [
            h("h2", { id: `${id}-title` }, t("importRejectedTitle")),
            h("p", { id: `${id}-text` }, rejectionMessage(result)),
            lines.length > 0 ? h("ul", { class: "import-problems" }, lines.map((line) => h("li", {}, line))) : null,
            fileName ? h("p", { class: "settings-hint" }, fileName) : null,
            h("p", {}, t("importDataUnchanged")),
            h("div", { class: "dialog-actions" }, h("button", { type: "button", class: "primary", onclick: () => handle.close() }, t("dialogClose")))
        ]
    });
    return handle.closed;
}

// Applying failed: the data before the import was put back (restored) or, in the worst case, could not be. Resolves when closed.
export function openImportFailedDialog({ restored, opener }) {
    const id = `impfail-${Math.random().toString(36).slice(2, 8)}`;
    let handle;
    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-text`, opener, className: "import-dialog",
        content: [
            h("h2", { id: `${id}-title` }, t("importFailedTitle")),
            h("p", { id: `${id}-text` }, t(restored ? "importFailedRestored" : "importFailedNotRestored")),
            h("div", { class: "dialog-actions" }, h("button", { type: "button", class: "primary", onclick: () => handle.close() }, t("dialogClose")))
        ]
    });
    return handle.closed;
}

// The options and the preview. prepared: { data, summary, report }; preview(mode) -> { added, overwritten, removed }.
// Resolves { mode: "merge" | "replace", importSettings } or null when cancelled.
export async function openImportOptionsDialog({ prepared, preview, opener }) {
    const id = `impopt-${Math.random().toString(36).slice(2, 8)}`;
    const { summary, report } = prepared;
    const radio = (mode, label, hint, checked) => {
        const input = h("input", { type: "radio", name: `${id}-mode`, id: `${id}-${mode}`, value: mode, checked });
        input.addEventListener("change", paint);
        return h("div", { class: "import-mode" }, input, h("label", { for: input.id }, label), h("p", { class: "settings-hint" }, hint));
    };
    const merge = radio("merge", t("importModeMerge"), t("importModeMergeHint"), true);
    const replace = radio("replace", t("importModeReplace"), t("importModeReplaceHint"), false);
    const settingsBox = h("input", { type: "checkbox", id: `${id}-settings`, name: "importSettings", disabled: !summary.hasSettings });
    const previewText = h("p", { class: "import-preview", role: "status", "aria-live": "polite" });
    const mode = () => (replace.querySelector("input").checked ? "replace" : "merge");

    function paint() {
        const c = preview(mode());
        previewText.textContent = t("importPreview", [String(c.added), String(c.overwritten), String(c.removed)]);
    }
    paint();

    let handle;
    const cancel = h("button", { type: "button", onclick: () => handle.close(null) }, t("dialogCancel"));
    const go = h("button", { type: "button", class: "primary", onclick: () => handle.close({ mode: mode(), importSettings: settingsBox.checked }) }, t("importConfirm"));
    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-info`, opener, className: "import-dialog", initialFocus: merge.querySelector("input"),
        content: [
            h("h2", { id: `${id}-title` }, t("importTitle")),
            h("p", { id: `${id}-info` }, t("importFileInfo", [String(summary.todos), String(summary.groups), summary.exportedAt ? formatDateTime(summary.exportedAt) : t("importUnknownDate"), summary.appVersion ?? "?"])),
            h("div", { class: "import-modes", role: "radiogroup", "aria-label": t("importModeLabel") }, merge, replace),
            h("div", { class: "import-mode" }, settingsBox, h("label", { for: settingsBox.id }, t("importSettingsLabel")), h("p", { class: "settings-hint" }, t(summary.hasSettings ? "importSettingsHint" : "importNoSettings"))),
            previewText,
            report.length > 0 ? h("p", { class: "settings-hint" }, tPlural("importRepairsAhead", report.length)) : null,
            h("div", { class: "dialog-actions" }, cancel, go)
        ]
    });
    return (await handle.closed) ?? null;
}
