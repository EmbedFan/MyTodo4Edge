// The export reminder in the status bar (feature 3.11): "Last export: <date>" as a button that starts the export. It looks like a
// warning (the words "Backup due" and a marker, not only the color) after 30 days or 50 changes since the last export. The reminder
// can be switched off in Settings -> Data (settings.exportReminder); the date stays visible and the button still exports.
import { EVENTS } from "../core/constants.js";
import { reminderState } from "../core/export-reminder.js";
import { formatDate } from "../utils/date-utils.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

const REFRESH_EVENTS = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.GROUP_CREATED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED,
    EVENTS.SETTINGS_CHANGED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.IMPORT_COMPLETED, EVENTS.EXPORT_COMPLETED];

// host: the #status-export element; manager: ImportExportManager; settings: SettingsManager; exportFlow: { run }.
// now(): ms clock (tests); every: how often the age is re-checked (the date changes without any event).
export function createExportReminder({ host, manager, settings, events, exportFlow, now = () => Date.now(), every = 60 * 60 * 1000, timers = { setInterval: (f, ms) => setInterval(f, ms), clearInterval: (id) => clearInterval(id) } }) {
    const button = h("button", { type: "button", class: "export-reminder", onclick: () => exportFlow.run({ opener: button }) });
    host.replaceChildren(button);

    function render() {
        const last = manager.lastExportedAt();
        const state = reminderState({ lastExportedAt: last, changes: manager.changesSinceExport(), now: now(), enabled: settings.get("exportReminder") });
        const date = last ? t("exportReminderLast", [formatDate(last)]) : t("exportReminderNever");
        button.textContent = state.due ? `⚠ ${t("exportReminderDue")} · ${date}` : date;
        button.dataset.state = state.due ? "due" : "ok";
        const tip = !state.due ? t("exportReminderTip")
            : state.reason === "age" ? t("exportReminderTipAge", [String(state.days)])
            : state.reason === "changes" ? t("exportReminderTipChanges", [String(state.changes)])
            : t("exportReminderTipNever", [String(state.changes)]);
        button.title = tip;
        button.setAttribute("aria-label", `${date}. ${tip}`);
        return state;
    }

    const offs = REFRESH_EVENTS.map((name) => events.on(name, render));
    const timer = timers.setInterval(render, every);
    render();
    return { render, destroy() { for (const off of offs) off(); timers.clearInterval(timer); } };
}
