// The import result dialog (feature 3.10): the counts and a plain list of what was repaired, dropped or detached, with [Restore]
// (the button of feature 3.9) and [Close]. Phase 7 (7.1) replaces the presentation with the collapsible report, Copy and Save.
import { describeReport } from "../core/import-report.js";
import { h } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";
import { openModalDialog } from "./dialog-base.js";

const MAX_LISTED = 300;

// outcome: the result of ImportExportManager.applyImport; todos / groups: for the names in the sentences; restoreFlow: optional.
// Resolves when the dialog is closed.
export function openImportResultDialog({ outcome, todos, groups, restoreFlow = null, opener }) {
    const id = `impres-${Math.random().toString(36).slice(2, 8)}`;
    const lookup = { todoTitle: (key) => todos.get(key)?.title ?? null, groupName: (key) => groups.get(key)?.name ?? null };
    const lines = describeReport(outcome.report, lookup);
    const { counts } = outcome;

    let handle;
    const close = h("button", { type: "button", class: "primary", onclick: () => handle.close() }, t("dialogClose"));
    const restore = restoreFlow ? h("button", { type: "button", class: "import-result-restore", onclick: async (event) => {
        const result = await restoreFlow.run({ opener: event.currentTarget });
        if (result.ok) handle.close();
    } }, t("settingsBackupRestore")) : null;

    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-counts`, opener, className: "import-dialog import-result",
        content: [
            h("h2", { id: `${id}-title` }, t("importResultTitle")),
            h("p", { id: `${id}-counts`, class: "import-preview" }, t("importPreview", [String(counts.added), String(counts.overwritten), String(counts.removed)])),
            counts.groupsAdded + counts.groupsMerged > 0 ? h("p", {}, t("importResultGroups", [String(counts.groupsAdded), String(counts.groupsMerged)])) : null,
            ...(lines.length === 0
                ? [h("p", {}, t("importResultNothing"))]
                : [h("h3", { class: "section-title" }, tPlural("importResultNotes", lines.length)),
                    h("ul", { class: "import-notes", tabindex: "0", "aria-label": tPlural("importResultNotes", lines.length) }, lines.slice(0, MAX_LISTED).map((line) => h("li", {}, line))),
                    lines.length > MAX_LISTED ? h("p", { class: "settings-hint" }, t("importResultMore", [String(lines.length - MAX_LISTED)])) : null]),
            restore ? h("p", { class: "settings-hint" }, t("importResultRestoreHint")) : null,
            h("div", { class: "dialog-actions" }, restore, close)
        ]
    });
    return handle.closed;
}
