// AppController: the ordered start of the application (plan 14.4, "Startup and migration" and "First start").
//
//   load storage -> check the structure -> first start | migration -> integrity check -> prune layout state
//
// startup() never throws and never deletes anything. It returns what the page has to show:
//   { mode: "ready", firstStart, migrated, repairs, deferredCheck }
//   { mode: "safe", reason, ... }      reason: "unreadable" | "invalid" | "newer" | "migration"
import { LIMITS } from "./constants.js";
import { CURRENT_SCHEMA_VERSION, migrateStored, MigrationError, planMigration } from "./migration.js";
import { needsIntegrityCheck, runIntegrityCheck, validateStoredData } from "./integrity-check.js";
import { defaultSettings } from "../managers/settings-manager.js";
import { createGroup } from "../models/group-model.js";
import { t } from "../utils/i18n.js";

const SLOW_MIGRATION_MS = 500;
const SLOW_CHECK_MS = 300;

export class AppController {
    // storage: StorageManager; settings: SettingsManager.
    // ui (optional): { showUpdating(), hideUpdating() } for the "Updating your data..." screen.
    // migrations / currentVersion: only for tests.
    constructor({ storage, settings, ui = {}, migrations, currentVersion = CURRENT_SCHEMA_VERSION, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
        this.storage = storage;
        this.settings = settings;
        this.ui = ui;
        this.migrationOptions = { current: currentVersion, ...(migrations ? { migrations } : {}) };
        this.wait = wait;
    }

    async startup() {
        // 1. Load. A storage that cannot be read is a safe-mode case.
        let loaded;
        try {
            loaded = await this.storage.load();
        } catch (error) {
            return { mode: "safe", reason: "unreadable", error };
        }

        // 2. First start: nothing stored yet.
        if (loaded.empty) {
            await this.#firstStart();
            this.settings.pruneUiState();
            return { mode: "ready", firstStart: true, migrated: null, repairs: [], deferredCheck: null };
        }

        // 3. Version: data without a version, from a newer version, or needing migration.
        const stored = this.#storedSnapshot();
        let plan;
        try {
            plan = planMigration(stored.schemaVersion, this.migrationOptions);
        } catch (error) {
            const reason = error.code === "newer" ? "newer" : error.code === "failed" ? "migration" : "invalid";
            return { mode: "safe", reason, error, problems: [], total: 0 };
        }

        let migrated = null;
        if (plan.needed) {
            const outcome = await this.#migrate(plan);
            if (outcome.mode === "safe") return outcome;
            migrated = { from: plan.from, to: plan.to };
        }

        // 4. Structure: data that is not well formed goes to safe mode untouched.
        const { problems, total } = validateStoredData(this.#storedSnapshot());
        if (total > 0) return { mode: "safe", reason: "invalid", problems, total };

        // 5. Integrity check: only when the revision was not checked yet (always after a migration). A check that was
        //    slow last time runs after the first render, so the list appears at once.
        const force = migrated !== null;
        let repairs = [];
        let deferredCheck = null;
        if (force || needsIntegrityCheck(this.storage.getMeta())) {
            if (!force && (this.storage.getMeta().lastCheckMs ?? 0) > SLOW_CHECK_MS) {
                deferredCheck = () => runIntegrityCheck(this.storage).then((result) => result.repairs);
            } else {
                repairs = (await this.#guarded(() => runIntegrityCheck(this.storage, { force }))).repairs;
            }
        }

        this.settings.pruneUiState();
        return { mode: "ready", firstStart: false, migrated, repairs, deferredCheck };
    }

    #storedSnapshot() {
        const s = this.storage;
        return { schemaVersion: s.getSchemaVersion(), todos: s.getAllTodos(), groups: s.getGroups(), settings: s.getSettings(), meta: s.getMeta(), undoHistory: s.getUndoHistory() };
    }

    // The default group and the settings defaults of a fresh start.
    #freshState() {
        const group = createGroup({ name: t("groupDefaultName"), sortOrder: LIMITS.SORT_STEP });
        return { group, settings: { ...defaultSettings(), defaultGroupId: group.id } };
    }

    // ---------------------------------------------------------------- safe-mode actions (nothing here runs without the user's confirmation)

    // Everything stored, as it is, for the raw export. Reads only.
    readRaw() {
        return this.storage.readRaw();
    }

    // Keeps a copy of the current data in the `backup` slot and starts with the first-start state.
    // The copy holds schemaVersion, todos, groups and settings exactly as stored.
    async startEmpty() {
        const { group, settings } = this.#freshState();
        await this.storage.rawTransaction((stored) => {
            const revision = Number.isInteger(stored.meta?.revision) && stored.meta.revision >= 0 ? stored.meta.revision : 0;
            const data = {};
            for (const key of ["schemaVersion", "todos", "groups", "settings"]) if (key in stored) data[key] = stored[key];
            return {
                set: {
                    schemaVersion: this.migrationOptions.current,
                    todos: {}, groups: { [group.id]: group }, settings, undoHistory: [],
                    backup: { savedAt: new Date().toISOString(), reason: "start-empty", data },
                    meta: { lastExportedAt: null, recovery: [], checkedRevision: revision + 1 }
                }
            };
        }, { label: "start empty" });
    }

    // Replaces the current data with the data of the `backup` slot. Returns { ok: false } when there is no usable backup.
    // The backup slot stays as it is; the next start migrates and checks the restored data.
    async restoreBackup() {
        return this.storage.rawTransaction((stored) => {
            const data = stored.backup?.data;
            if (data === null || typeof data !== "object" || !Number.isInteger(data.schemaVersion) || typeof data.todos !== "object" || typeof data.groups !== "object") {
                return { set: null, result: { ok: false } };
            }
            return {
                set: { schemaVersion: data.schemaVersion, todos: data.todos, groups: data.groups, settings: data.settings ?? {}, undoHistory: [], meta: { checkedRevision: 0 } },
                result: { ok: true }
            };
        }, { label: "restore backup" });
    }

    // Creates the default group, the settings defaults and the schema version. No sample data.
    async #firstStart() {
        const { group, settings: defaults } = this.#freshState();
        await this.storage.transaction((tx) => {
            tx.putGroup(group, { touch: false });
            for (const [key, value] of Object.entries(defaults)) tx.setSetting(key, value);
            tx.setSchemaVersion(this.migrationOptions.current);
            tx.setMeta("checkedRevision", this.storage.getRevision() + 1);
        }, { label: "first start", undo: false });
    }

    // Migration under the cross-tab lock, before anything is rendered. The "Updating your data" screen
    // appears when it takes more than half a second. A failing migration writes nothing.
    async #migrate(plan) {
        let showing = false;
        const timer = setTimeout(() => { showing = true; this.ui.showUpdating?.(); }, SLOW_MIGRATION_MS);
        try {
            await this.storage.rawTransaction((stored) => {
                const { stored: next } = migrateStored(stored, this.migrationOptions);
                // Old undo steps do not fit the new schema.
                return { set: { ...next, undoHistory: [] } };
            }, { label: "migration" });
            return { mode: "ready" };
        } catch (error) {
            return { mode: "safe", reason: "migration", error: error instanceof MigrationError ? error : new MigrationError("failed", "Migration failed", { cause: error }), from: plan.from };
        } finally {
            clearTimeout(timer);
            if (showing) this.ui.hideUpdating?.();
        }
    }

    async #guarded(fn) {
        try {
            return await fn();
        } catch (error) {
            // A failed check must not stop the application; the check runs again at the next start.
            console.warn("integrity check could not finish", error?.name, error?.code);
            return { repairs: [] };
        }
    }
}
