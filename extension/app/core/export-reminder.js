// When to remind the user to export a backup (feature 3.11): the last export is older than 30 days, or at least 50 changes were
// written since it (changes = how far meta.revision moved since the revision stored at export time). Pure, no storage, no DOM.
export const REMINDER_DAYS = 30;
export const REMINDER_CHANGES = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

// lastExportedAt: ISO date or null (never exported); changes: writes since the last export (all writes when never exported);
// now: ms; enabled: settings.exportReminder.
// Returns { due, reason: null | "age" | "changes" | "never", days, changes }. A reminder that is switched off is never due.
export function reminderState({ lastExportedAt, changes, now = Date.now(), enabled = true }) {
    const exportedMs = lastExportedAt ? Date.parse(lastExportedAt) : NaN;
    const days = Number.isNaN(exportedMs) ? null : Math.max(0, Math.floor((now - exportedMs) / DAY_MS));
    let reason = null;
    if (days === null) { if (changes >= REMINDER_CHANGES) reason = "never"; }
    else if (days >= REMINDER_DAYS) reason = "age";
    else if (changes >= REMINDER_CHANGES) reason = "changes";
    return { due: enabled && reason !== null, reason: enabled ? reason : null, days, changes };
}
