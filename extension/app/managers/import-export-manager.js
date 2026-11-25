// ImportExportManager: the backup file (plan 19.1) and the import (plan 19.2). Features 3.7 to 3.9.
//
// EXPORT. The file contains exactly schemaVersion, appVersion, exportedAt (informational), todos, groups and settings.
// Never exported: backup, undoHistory, meta.recovery, meta.lastExportedAt and uiState. The file is created by the page itself
// (Blob + <a download>, no `downloads` permission); this manager builds the text and records the export in `meta`
// (lastExportedAt, and the revision at that moment for the "50 changes" reminder).
//
// IMPORT. The file is untrusted. Steps: parse and sanitize (core/import-plan.js: reject what cannot be understood, repair and
// report the rest) -> preview (counts) -> write the pre-import backup into the one `backup` slot -> apply in ONE transaction
// (no size limit) -> integrity check -> keep the backup until the next import. If applying fails after the backup was made, the
// backup is restored in one atomic write. The undo history is cleared; a Replace import also clears the recovery entries.
import { EVENTS } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { buildImportResult, IMPORT_MODES, parseImportText, previewCounts, sanitizeImport } from "../core/import-plan.js";
import { runIntegrityCheck } from "../core/integrity-check.js";
import { nowIso } from "../utils/date-utils.js";
import { t } from "../utils/i18n.js";
import { clone, deepEqual } from "../utils/object-utils.js";

export const EXPORT_KEYS = Object.freeze(["schemaVersion", "appVersion", "exportedAt", "todos", "groups", "settings"]);
export { IMPORT_MODES };

const pad = (n) => String(n).padStart(2, "0");

// my-todo-backup-YYYY-MM-DD-HHmm.json, in the local time of the user.
export function backupFileName(date = new Date()) {
    return `my-todo-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`;
}

export class ImportExportManager {
    #storage;
    #now;
    #appVersion;
    #events;

    // storage: StorageManager; options: now() ISO clock, appVersion() the extension version (tests pass their own).
    constructor(storage, { now = nowIso, appVersion = () => globalThis.chrome?.runtime?.getManifest?.().version ?? "0.0.0", events = eventBus } = {}) {
        this.#storage = storage;
        this.#now = now;
        this.#appVersion = appVersion;
        this.#events = events;
    }

    // ---------------------------------------------------------------- export

    // The data of the export as an object (a deep copy, safe to change) with exactly EXPORT_KEYS.
    buildData(exportedAt = this.#now()) {
        return clone({
            schemaVersion: this.#storage.getSchemaVersion(),
            appVersion: this.#appVersion(),
            exportedAt,
            todos: this.#storage.getAllTodos(),
            groups: this.#storage.getGroups(),
            settings: this.#storage.getSettings()
        });
    }

    // { fileName, text, data }: the file name uses the local time of `date`, the text is readable JSON.
    buildExport(date = new Date()) {
        const data = this.buildData(date.toISOString());
        return { fileName: backupFileName(date), text: JSON.stringify(data, null, 2), data };
    }

    lastExportedAt() { return this.#storage.getMeta().lastExportedAt ?? null; }

    // Changes written since the last export (every write raises meta.revision by one); all of them when never exported.
    changesSinceExport() {
        const meta = this.#storage.getMeta();
        return Math.max(0, meta.revision - (Number.isInteger(meta.exportedRevision) ? meta.exportedRevision : 0));
    }

    // Builds the file, hands it to download(fileName, text) and, when that did not throw, records the export in `meta`.
    // Returns { fileName, bytes, counts: { todos, groups } }.
    async exportBackup({ download, date = new Date() }) {
        const { fileName, text, data } = this.buildExport(date);
        download(fileName, text);
        await this.#storage.transaction((tx) => {
            tx.setMeta("lastExportedAt", data.exportedAt);
            tx.setMeta("exportedRevision", this.#storage.getRevision() + 1);        // the revision this very write creates
        }, { label: "export", undo: false });
        this.#events.emit(EVENTS.EXPORT_COMPLETED, { fileName, exportedAt: data.exportedAt });
        return { fileName, bytes: new Blob([text]).size, counts: { todos: Object.keys(data.todos).length, groups: Object.keys(data.groups).length } };
    }

    // ---------------------------------------------------------------- import: prepare and preview

    #local() { return { todos: this.#storage.getAllTodos(), groups: this.#storage.getGroups(), settings: this.#storage.getSettings() }; }

    // Reads the text of a file. Returns { ok: true, prepared } (prepared: { data, report, summary }) or
    // { ok: false, reason: "notJson" | "notObject" | "noSchemaVersion" | "newer" | "structure", problems?, appVersion? }.
    // Nothing is changed.
    prepareImport(text) {
        const parsed = parseImportText(text);
        if (!parsed.ok) return parsed;
        const sane = sanitizeImport(parsed.data, { defaultTitle: t("todoDefaultTitle"), defaultGroupName: t("groupDefaultName") });
        if (!sane.ok) return sane;
        const summary = { appVersion: sane.data.appVersion, exportedAt: sane.data.exportedAt, todos: Object.keys(sane.data.todos).length, groups: Object.keys(sane.data.groups).length, hasSettings: Object.keys(sane.data.settings).length > 0 };
        return { ok: true, prepared: { data: sane.data, report: sane.report, summary } };
    }

    // "12 new, 5 overwritten, 0 removed" for a mode, from the data as it is now.
    preview(prepared, { mode }) {
        return previewCounts(this.#local(), prepared.data, { mode });
    }

    // ---------------------------------------------------------------- import: apply

    // Applies a prepared import. options: mode ("merge" | "replace"), importSettings (default false).
    // Returns { ok: true, counts, items: { added: ids, overwritten: ids }, report, backupSavedAt }
    //      or { ok: false, reason: "backupFailed" } (nothing changed)
    //      or { ok: false, reason: "applyFailed", restored: true | false, error } (the backup was restored in one write).
    async applyImport(prepared, { mode = IMPORT_MODES.MERGE, importSettings = false } = {}) {
        const defaultGroupName = t("groupDefaultName");
        let outcome = null;

        // 1. The pre-import backup (one slot: the previous one is replaced).
        const savedAt = this.#now();
        try {
            await this.#storage.transaction((tx) => {
                tx.setBackup({ savedAt, reason: "import", data: { schemaVersion: this.#storage.getSchemaVersion(), todos: tx.workingTodos(), groups: tx.workingGroups(), settings: clone(this.#storage.getSettings()) } });
            }, { label: "backup before import", undo: false });
        } catch (error) {
            return { ok: false, reason: "backupFailed", error };
        }

        // 2. Apply in ONE transaction: nothing is half applied, and nothing is written when a rule is broken.
        try {
            await this.#storage.transaction((tx) => {
                const local = { todos: tx.workingTodos(), groups: tx.workingGroups(), settings: clone(this.#storage.getSettings()) };
                const result = buildImportResult(local, prepared.data, { mode, importSettings, defaultGroupName });
                for (const id of Object.keys(local.todos)) if (!Object.hasOwn(result.todos, id)) tx.deleteTodo(id);
                for (const id of Object.keys(local.groups)) if (!Object.hasOwn(result.groups, id)) tx.deleteGroup(id);
                // Groups first: a todo that moves into a new group needs it to exist when it is validated.
                for (const group of Object.values(result.groups)) tx.putGroup(group, { touch: false });
                for (const todo of Object.values(result.todos)) tx.putTodo(todo, { touch: false });
                for (const [key, value] of Object.entries(result.settings)) if (!deepEqual(local.settings[key], value)) tx.setSetting(key, value);
                tx.setUndoHistory([]);
                if (mode === IMPORT_MODES.REPLACE) tx.setMeta("recovery", []);
                tx.setMeta("checkedRevision", 0);                           // not checked yet: the integrity check below runs for sure
                outcome = { counts: result.counts, items: result.items, report: [...prepared.report, ...result.report] };
            }, { label: "import", undo: false });
        } catch (error) {
            const restored = await this.#restoreAfterFailure();
            return { ok: false, reason: "applyFailed", restored, error };
        }

        // 3. The integrity check (also catches what only the stored form shows); its repairs are part of the report.
        let checked = { repairs: [] };
        try { checked = await runIntegrityCheck(this.#storage, { force: true }); } catch { /* the check runs again at the next start */ }
        const report = [...outcome.report, ...checked.repairs.map((repair) => ({ ...repair, source: "check" }))];
        this.#events.emit(EVENTS.IMPORT_COMPLETED, { counts: outcome.counts });
        return { ok: true, counts: outcome.counts, items: outcome.items, report, backupSavedAt: savedAt };
    }

    // ---------------------------------------------------------------- the backup slot (feature 3.9 builds the dialogs on this)

    // { savedAt, reason, counts: { todos, groups } } of the data before the last import, or null when there is none.
    backupInfo() {
        const backup = this.#storage.getBackup();
        const data = backup?.data;
        if (!data || typeof data !== "object" || typeof data.todos !== "object" || typeof data.groups !== "object") return null;
        return { savedAt: backup.savedAt, reason: backup.reason ?? "import", counts: { todos: Object.keys(data.todos).length, groups: Object.keys(data.groups).length } };
    }

    // What changed since the backup was made: items added, changed and deleted (by id and field values). Used by the restore question.
    backupDiff() {
        const data = this.#storage.getBackup()?.data;
        if (!data || typeof data.todos !== "object") return null;
        const now = this.#storage.getAllTodos();
        let added = 0;
        let changed = 0;
        let deleted = 0;
        for (const [id, todo] of Object.entries(now)) {
            if (!Object.hasOwn(data.todos, id)) added++;
            else if (!deepEqual(data.todos[id], todo)) changed++;
        }
        for (const id of Object.keys(data.todos)) if (!Object.hasOwn(now, id)) deleted++;
        return { added, changed, deleted, total: added + changed + deleted };
    }

    // Removes the backup slot (Settings -> Data -> Delete). Returns true when there was one.
    async deleteBackup() {
        if (this.#storage.getBackup() === null) return false;
        await this.#storage.transaction((tx) => { tx.setBackup(null); }, { label: "delete backup", undo: false });
        return true;
    }

    // Puts the data of the backup slot back in ONE atomic write. keepCurrentAsBackup: the data being replaced becomes the new backup
    // (so a restore can be reversed once). The undo history is cleared. Returns { ok: true } or { ok: false, reason: "noBackup" }.
    async restoreBackup({ keepCurrentAsBackup = true, check = true } = {}) {
        const result = await this.#storage.rawTransaction((stored) => {
            const data = stored.backup?.data;
            if (!data || typeof data !== "object" || !Number.isInteger(data.schemaVersion) || typeof data.todos !== "object" || typeof data.groups !== "object") {
                return { set: null, result: { ok: false, reason: "noBackup" } };
            }
            const current = { savedAt: this.#now(), reason: "restore", data: { schemaVersion: stored.schemaVersion, todos: stored.todos ?? {}, groups: stored.groups ?? {}, settings: stored.settings ?? {} } };
            return {
                set: {
                    schemaVersion: data.schemaVersion, todos: data.todos, groups: data.groups, settings: data.settings ?? {}, undoHistory: [],
                    backup: keepCurrentAsBackup ? current : stored.backup, meta: { checkedRevision: 0 }
                },
                result: { ok: true }
            };
        }, { label: "restore backup" });
        if (result.ok) {
            // The check is a second write (repairs only); after a failed import the restore must stay the one write, the start checks later.
            if (check) { try { await runIntegrityCheck(this.#storage, { force: true }); } catch { /* runs again at the next start */ } }
            this.#events.emit(EVENTS.IMPORT_COMPLETED, { restored: true });
        }
        return result;
    }

    // After a failed import: the backup goes back in one write; the backup slot stays. Returns true when the data was restored.
    async #restoreAfterFailure() {
        try {
            const result = await this.restoreBackup({ keepCurrentAsBackup: false, check: false });
            return result.ok === true;
        } catch {
            return false;
        }
    }
}
