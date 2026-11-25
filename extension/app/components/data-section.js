// The "Data" section of the Settings dialog (features 3.7 to 3.11): export, import, restore, the export reminder switch and
// the plain statement of where the data lives and what the extension does with it. Each feature adds its controls here.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { formatDateTime } from "../utils/date-utils.js";
import { t } from "../utils/i18n.js";
import { confirmDialog } from "./dialog-base.js";

// flows: { exportFlow, ... } from main.js; manager: ImportExportManager; events: the event bus.
export function createDataSection({ flows, manager, events, confirm = confirmDialog, extra = [] }) {
    return {
        id: "data",
        title: t("settingsSectionData"),
        build({ onClose, announce, settings }) {
            const last = h("p", { class: "settings-data-last", role: "status" });
            const paintLast = () => { const at = manager.lastExportedAt(); last.textContent = at ? t("settingsDataLastExport", [formatDateTime(at)]) : t("settingsDataNeverExported"); };
            paintLast();
            const exportButton = h("button", { type: "button", class: "settings-export primary", onclick: async () => { await flows.exportFlow.run(); paintLast(); } }, t("settingsDataExport"));
            const offs = [EVENTS.SETTINGS_CHANGED, EVENTS.STORAGE_SYNCED, EVENTS.IMPORT_COMPLETED].map((name) => events.on(name, paintLast));
            onClose(() => { for (const off of offs) off(); });
            return [
                h("p", { class: "settings-data-note" }, t("settingsDataLocalNote")),
                h("div", { class: "settings-data-export" }, exportButton, last),
                reminderRow({ settings, events, onClose, announce }),
                backupRow({ flows, manager, events, confirm, onClose, announce }),
                flows.importFlow ? h("div", { class: "settings-data-import" }, h("button", { type: "button", class: "settings-import", onclick: (event) => flows.importFlow.run({ opener: event.currentTarget }) }, t("settingsDataImport"))) : null,
                ...extra.map((build) => build({ paintLast }))
            ];
        }
    };
}

// "Data before the last import (date, time): N items in M groups. [Restore] [Delete]" (feature 3.9). Follows the backup slot live.
function backupRow({ flows, manager, events, confirm, onClose, announce }) {
    const text = h("span", { class: "settings-backup-text", role: "status" });
    const restore = h("button", { type: "button", class: "settings-backup-restore", onclick: async (event) => { await flows.restoreFlow?.run({ opener: event.currentTarget }); paint(); } }, t("settingsBackupRestore"));
    const remove = h("button", { type: "button", class: "settings-backup-delete", onclick: async (event) => {
        const sure = await confirm({ title: t("settingsBackupDeleteTitle"), message: t("settingsBackupDeleteMessage"), confirmLabel: t("settingsBackupDelete"), destructive: true, opener: event.currentTarget });
        if (!sure) return;
        await manager.deleteBackup();
        announce(t("settingsBackupDeleted"));
        paint();
    } }, t("settingsBackupDelete"));
    const row = h("div", { class: "settings-data-backup" }, text, restore, remove);
    function paint() {
        const info = manager.backupInfo();
        text.textContent = info ? t("settingsBackupInfo", [formatDateTime(info.savedAt), String(info.counts.todos), String(info.counts.groups)]) : t("settingsBackupNone");
        restore.hidden = remove.hidden = info === null;
    }
    paint();
    const offs = [EVENTS.IMPORT_COMPLETED, EVENTS.STORAGE_SYNCED].map((name) => events.on(name, paint));
    onClose(() => { for (const off of offs) off(); });
    return row;
}

// "Remind me to export a backup" (settings.exportReminder, feature 3.11).
function reminderRow({ settings, events, onClose, announce }) {
    const box = h("input", { type: "checkbox", id: "settings-export-reminder", class: "settings-export-reminder" });
    const reset = h("button", { type: "button", class: "link-button settings-reset", onclick: async () => { await settings.reset("exportReminder"); paint(); } }, t("settingsReset"));
    box.addEventListener("change", async () => { await settings.set("exportReminder", box.checked); announce(t("settingsSaved")); });
    const paint = () => { box.checked = settings.get("exportReminder") === true; };
    paint();
    const off = events.on(EVENTS.SETTINGS_CHANGED, paint);
    onClose(off);
    return h("div", { class: "settings-data-reminder" }, box, h("label", { for: box.id }, t("settingsDataReminder")), reset, h("p", { class: "settings-hint" }, t("settingsDataReminderHint")));
}
