// "Export a backup" (feature 3.7): saves the open editor first (AC-69), downloads the file and says where it went.
import { downloadTextFile } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

// manager: ImportExportManager; editor: { flushForOperation }; notifier: { toast, announce }; download: tests replace the file save.
export function createExportFlow({ manager, editor, notifier, download = downloadTextFile }) {
    let running = false;
    return {
        // Returns { ok: true, fileName } or { ok: false, reason: "notSaved" | "busy" | "failed" }.
        async run() {
            if (running) return { ok: false, reason: "busy" };
            running = true;
            try {
                if (!(await editor.flushForOperation())) return { ok: false, reason: "notSaved" };
                let result;
                try {
                    result = await manager.exportBackup({ download });
                } catch (error) {
                    notifier.announce(t("exportFailed"), { assertive: true });
                    return { ok: false, reason: "failed", error };
                }
                const message = t("backupSaved", [result.fileName]);
                notifier.announce(message);
                notifier.toast({ key: "backup", message });
                return { ok: true, ...result };
            } finally {
                running = false;
            }
        }
    };
}
