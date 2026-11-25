// The import report dialog (features 3.10 and 7.1): the counts, then collapsible sections (Added, Overwritten, Repaired, Links dropped,
// Items detached, Groups merged) that list item titles or plain sentences with the original text, [Copy report], [Save as text file],
// the [Restore] button of 3.9 and [Close]. The sentences come from core/import-report.js.
import { buildReportSections, reportAsText } from "../core/import-report.js";
import { downloadTextFile, h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { openModalDialog } from "./dialog-base.js";

const MAX_LISTED = 300;                     // per section on screen; Copy and Save always contain everything

// outcome: the result of ImportExportManager.applyImport; todos / groups: for the names in the sentences; restoreFlow: optional;
// notifier: optional { announce } for "copied" / "saved"; clipboard / download: tests replace them.
// Resolves when the dialog is closed.
export function openImportResultDialog({ outcome, todos, groups, restoreFlow = null, notifier = null, opener, clipboard = globalThis.navigator?.clipboard, download = downloadTextFile, now = () => new Date() }) {
    const id = `impres-${Math.random().toString(36).slice(2, 8)}`;
    const lookup = { todoTitle: (key) => todos.get(key)?.title ?? null, groupName: (key) => groups.get(key)?.name ?? null };
    const sections = buildReportSections(outcome, lookup);
    const { counts } = outcome;
    const hasNotes = sections.some((s) => s.key !== "added" && s.key !== "overwritten");

    let handle;
    const close = h("button", { type: "button", class: "primary", onclick: () => handle.close() }, t("dialogClose"));
    const restore = restoreFlow ? h("button", { type: "button", class: "import-result-restore", onclick: async (event) => {
        const result = await restoreFlow.run({ opener: event.currentTarget });
        if (result.ok) handle.close();
    } }, t("settingsBackupRestore")) : null;

    const copy = h("button", { type: "button", class: "import-report-copy", onclick: async () => {
        try { await clipboard.writeText(reportAsText(outcome, lookup)); notifier?.announce?.(t("importReportCopied")); } catch { notifier?.announce?.(t("importReportCopyFailed"), { assertive: true }); }
    } }, t("importReportCopy"));
    const save = h("button", { type: "button", class: "import-report-save", onclick: () => {
        const fileName = `mytodo-import-report-${now().toISOString().slice(0, 10)}.txt`;
        download(fileName, reportAsText(outcome, lookup), "text/plain");
        notifier?.announce?.(t("importReportSaved", [fileName]));
    } }, t("importReportSave"));

    const sectionNode = (section) => {
        const title = t(section.title, [String(section.lines.length)]);
        return h("details", { class: "import-section", dataset: { section: section.key }, open: section.open },
            h("summary", {}, title),
            h("ul", { class: "import-notes", tabindex: "0", "aria-label": title }, section.lines.slice(0, MAX_LISTED).map((line) => h("li", {}, line))),
            section.lines.length > MAX_LISTED ? h("p", { class: "settings-hint" }, t("importResultMore", [String(section.lines.length - MAX_LISTED)])) : null);
    };

    handle = openModalDialog({
        labelledBy: `${id}-title`, describedBy: `${id}-counts`, opener, className: "import-dialog import-result",
        content: [
            h("h2", { id: `${id}-title` }, t("importResultTitle")),
            h("p", { id: `${id}-counts`, class: "import-preview" }, t("importPreview", [String(counts.added), String(counts.overwritten), String(counts.removed)])),
            counts.groupsAdded + counts.groupsMerged > 0 ? h("p", {}, t("importResultGroups", [String(counts.groupsAdded), String(counts.groupsMerged)])) : null,
            hasNotes ? null : h("p", {}, t("importResultNothing")),
            ...sections.map(sectionNode),
            restore ? h("p", { class: "settings-hint" }, t("importResultRestoreHint")) : null,
            h("div", { class: "dialog-actions" }, copy, save, restore, close)
        ]
    });
    return handle.closed;
}
