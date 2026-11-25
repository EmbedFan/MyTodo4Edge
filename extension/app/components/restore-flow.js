// "Restore the data from before the import" (feature 3.9) and the notice other tabs show when it happened.
// The question names the date and the number of items that were added, changed or deleted since the import. The restore is one
// atomic write, keeps the current data as the new backup (so it can be reversed once) and clears the undo history.
import { EVENTS } from "../core/constants.js";
import { formatDateTime } from "../utils/date-utils.js";
import { t } from "../utils/i18n.js";
import { confirmDialog } from "./dialog-base.js";

// manager: ImportExportManager; editor: { flushForOperation }; notifier: { toast, announce }; confirm: tests replace the dialog.
export function createRestoreFlow({ manager, editor, notifier, confirm = confirmDialog }) {
    let running = false;
    return {
        // Returns { ok: true } | { ok: false, reason: "noBackup" | "cancelled" | "notSaved" | "busy" | "failed" }.
        async run({ opener } = {}) {
            if (running) return { ok: false, reason: "busy" };
            running = true;
            try {
                const info = manager.backupInfo();
                if (!info) return { ok: false, reason: "noBackup" };
                if (!(await editor.flushForOperation())) return { ok: false, reason: "notSaved" };
                const diff = manager.backupDiff() ?? { added: 0, changed: 0, deleted: 0, total: 0 };
                const when = formatDateTime(info.savedAt);
                const sure = await confirm({
                    title: t("restoreTitle"),
                    message: t("restoreMessage", [when, String(diff.total)]) + ` ${t("restoreCounts", [String(diff.added), String(diff.changed), String(diff.deleted)])}`,
                    confirmLabel: t("restoreConfirm"), destructive: true, opener
                });
                if (!sure) return { ok: false, reason: "cancelled" };
                let outcome;
                try { outcome = await manager.restoreBackup(); } catch (error) { outcome = { ok: false, reason: "failed", error }; }
                if (!outcome.ok) { notifier.announce(t("restoreFailedData"), { assertive: true }); return { ok: false, reason: outcome.reason ?? "failed" }; }
                const message = t("restoredData", [when]);
                notifier.announce(message);
                notifier.toast({ key: "restored-data", message });
                return { ok: true };
            } finally {
                running = false;
            }
        }
    };
}

// Another tab restored the backup: this tab's data was replaced through the live sync; say so once.
export function watchRestore({ storage, events, notifier }) {
    // A backup is told apart by time and reason: an import backup and the restore right after it can share the same millisecond.
    const stamp = (backup) => (backup ? `${backup.reason}|${backup.savedAt}` : null);
    let seen = stamp(storage.getBackup());
    return events.on(EVENTS.STORAGE_SYNCED, (detail) => {
        if (!detail.keys.includes("backup")) return;
        const backup = storage.getBackup();
        const current = stamp(backup);
        if (backup?.reason === "restore" && current !== seen) {
            notifier.announce(t("restoredElsewhere"), { assertive: true });
            notifier.toast({ key: "restored-elsewhere", message: t("restoredElsewhere"), durationMs: 0 });
        }
        seen = current;
    });
}
