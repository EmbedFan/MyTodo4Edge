// "Import a backup" (feature 3.8): choose a file, validate it, show the options and the preview, make the pre-import backup,
// apply, and show the result. The open editor is saved first (AC-69). The data is never changed before the user confirmed.
import { t } from "../utils/i18n.js";
import { confirmDialog } from "./dialog-base.js";
import { openImportFailedDialog, openImportOptionsDialog, openImportRejectedDialog } from "./import-dialog.js";

// Opens the browser's file chooser and resolves a File, or null when the user cancelled.
export function chooseBackupFile({ doc = document } = {}) {
    return new Promise((resolve) => {
        const input = doc.createElement("input");
        input.type = "file";
        input.accept = ".json,application/json";
        input.style.display = "none";
        doc.body.append(input);
        const done = (file) => { input.remove(); resolve(file); };
        input.addEventListener("change", () => done(input.files?.[0] ?? null));
        input.addEventListener("cancel", () => done(null));
        input.click();
    });
}

// manager: ImportExportManager; editor: { flushForOperation }; notifier: { toast, announce };
// chooseFile / showOptions / confirm / showResult: tests (and feature 3.10) replace them.
export function createImportFlow({
    manager, editor, notifier, events, chooseFile = chooseBackupFile, showOptions = openImportOptionsDialog, confirm = confirmDialog,
    showRejected = openImportRejectedDialog, showFailed = openImportFailedDialog, showResult = null
}) {
    let running = false;
    return {
        // Returns { ok: true, counts, report } | { ok: false, reason: "cancelled" | "notSaved" | "busy" | "rejected" | "backupFailed" | "applyFailed" }.
        async run({ opener } = {}) {
            if (running) return { ok: false, reason: "busy" };
            running = true;
            try {
                if (!(await editor.flushForOperation())) return { ok: false, reason: "notSaved" };
                const file = await chooseFile();
                if (!file) return { ok: false, reason: "cancelled" };

                let text;
                try { text = await file.text(); } catch { text = ""; }
                const parsed = manager.prepareImport(text);
                if (!parsed.ok) {
                    await showRejected({ result: parsed, fileName: file.name, opener });
                    return { ok: false, reason: "rejected", detail: parsed.reason };
                }

                const choice = await showOptions({ prepared: parsed.prepared, preview: (mode) => manager.preview(parsed.prepared, { mode }), opener });
                if (choice === null) return { ok: false, reason: "cancelled" };
                if (choice.mode === "replace") {
                    const counts = manager.preview(parsed.prepared, { mode: "replace" });
                    const sure = await confirm({ title: t("importReplaceTitle"), message: t("importReplaceMessage", [String(counts.removed)]), confirmLabel: t("importReplaceConfirm"), destructive: true, opener });
                    if (!sure) return { ok: false, reason: "cancelled" };
                }

                notifier.announce(t("importRunning"));
                const outcome = await manager.applyImport(parsed.prepared, choice);
                if (!outcome.ok) {
                    notifier.announce(t(outcome.reason === "backupFailed" ? "importBackupFailed" : "importFailedTitle"), { assertive: true });
                    if (outcome.reason === "applyFailed") await showFailed({ restored: outcome.restored, opener });
                    return outcome;
                }
                const summary = t("importDone", [String(outcome.counts.added), String(outcome.counts.overwritten), String(outcome.counts.removed)]);
                notifier.announce(summary);
                if (showResult) await showResult({ outcome, opener });
                else notifier.toast({ key: "imported", message: summary });
                return outcome;
            } finally {
                running = false;
            }
        }
    };
}
