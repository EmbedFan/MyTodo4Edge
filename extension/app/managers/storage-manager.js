// StorageManager: the one safe write path (plan 14.2-14.4).
//
// Every user action is ONE transaction: take the cross-tab lock, bring the in-memory cache up to date,
// run the mutator on a transaction object (`tx`), validate what it touched, then write the data, the undo
// entry and meta.revision in ONE adapter.set call. The cache changes only after that write succeeded.
// Managers never call chrome.storage; this file (with core/chrome-adapter.js) is the only place that writes.
//
// Cached data is deep-frozen: code that tries to change it outside a transaction throws.
import { EVENTS, STORAGE_KEYS as KEYS } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { buildChildIndex, descendantsOf, findProblems } from "../core/relationship-rules.js";
import { validateGroup } from "../models/group-model.js";
import { validateTodo } from "../models/todo-model.js";
import { clone, deepEqual, deepFreeze } from "../utils/object-utils.js";
import { newId } from "../utils/id-utils.js";
import { validateGroupName } from "../utils/validation.js";

export const STORAGE_ERRORS = Object.freeze({ LOCK_TIMEOUT: "LOCK_TIMEOUT", VALIDATION: "VALIDATION", WRITE_FAILED: "WRITE_FAILED" });

export class StorageError extends Error {
    constructor(code, message, { problems = [], cause } = {}) {
        super(message, { cause });
        this.name = "StorageError";
        this.code = code;
        this.problems = problems;
    }
}

const LOCK_NAME = "mytodo-data";
const DEFAULT_UNDO_LEVELS = 50;
const UI_STATE_DEBOUNCE_MS = 1000;
const DATA_KEYS = [KEYS.SCHEMA_VERSION, KEYS.TODOS, KEYS.GROUPS, KEYS.SETTINGS, KEYS.META, KEYS.UNDO_HISTORY, KEYS.BACKUP];

export const defaultMeta = () => ({ lastExportedAt: null, exportedRevision: 0, recovery: [], revision: 0, writerId: null, checkedRevision: 0 });

const INTERNAL = Symbol("transaction internals");

// ---------------------------------------------------------------- the tx object

class Transaction {
    #base;
    #todos = new Map();         // id -> { before: record | null, after: record | null, touch }
    #groups = new Map();
    #settings = new Map();      // key -> value
    #meta = new Map();
    #backup = { changed: false, value: null };
    #schemaVersion = { changed: false, value: null };
    #undoHistory = null;

    constructor(base) { this.#base = base; }

    // ---- TODOs. Reads return copies; change a copy and put it back.
    getTodo(id) {
        const entry = this.#todos.get(id);
        const record = entry ? entry.after : this.#base.todos[id];
        return record ? clone(record) : null;
    }

    putTodo(todo, { touch = true } = {}) {
        if (typeof todo?.id !== "string") throw new TypeError("putTodo needs a TODO with an id");
        const entry = this.#todos.get(todo.id) ?? { before: this.#base.todos[todo.id] ?? null };
        this.#todos.set(todo.id, { ...entry, after: clone(todo), touch });
    }

    deleteTodo(id) {
        const entry = this.#todos.get(id) ?? { before: this.#base.todos[id] ?? null };
        this.#todos.set(id, { ...entry, after: null, touch: false });
    }

    // A deep copy of ALL TODOs as the transaction sees them now, for the pure relationship rules
    // (they work in place on a { id: todo } object). Afterwards put or delete what the rule reports as changed.
    workingTodos() {
        return clone(this[INTERNAL]().mergedTodos());
    }

    // ---- groups
    getGroup(id) {
        const entry = this.#groups.get(id);
        const record = entry ? entry.after : this.#base.groups[id];
        return record ? clone(record) : null;
    }

    putGroup(group, { touch = true } = {}) {
        if (typeof group?.id !== "string") throw new TypeError("putGroup needs a group with an id");
        const entry = this.#groups.get(group.id) ?? { before: this.#base.groups[group.id] ?? null };
        this.#groups.set(group.id, { ...entry, after: clone(group), touch });
    }

    deleteGroup(id) {
        const entry = this.#groups.get(id) ?? { before: this.#base.groups[id] ?? null };
        this.#groups.set(id, { ...entry, after: null, touch: false });
    }

    workingGroups() {
        return clone(this[INTERNAL]().mergedGroups());
    }

    // ---- settings (not undoable) and the small bookkeeping keys
    getSetting(key) {
        return clone(this.#settings.has(key) ? this.#settings.get(key) : this.#base.settings[key]);
    }

    setSetting(key, value) { this.#settings.set(key, clone(value)); }

    // The current value of a meta key as this transaction sees it (a copy).
    getMeta(key) {
        return clone(this.#meta.has(key) ? this.#meta.get(key) : this.#base.meta[key]);
    }

    // meta.revision and meta.writerId belong to the StorageManager.
    setMeta(key, value) {
        if (key === "revision" || key === "writerId") throw new TypeError(`meta.${key} is managed by the StorageManager`);
        this.#meta.set(key, clone(value));
    }

    setBackup(value) { this.#backup = { changed: true, value: clone(value) }; }
    setSchemaVersion(value) { this.#schemaVersion = { changed: true, value }; }

    getUndoHistory() { return clone(this.#undoHistory ?? this.#base.undoHistory); }
    setUndoHistory(list) { this.#undoHistory = clone(list); }

    // ---- for the StorageManager only
    [INTERNAL]() {
        const base = this.#base;
        const merged = (baseMap, overlay) => {
            const result = { ...baseMap };
            for (const [id, entry] of overlay) { if (entry.after === null) delete result[id]; else result[id] = entry.after; }
            return result;
        };
        return {
            todos: this.#todos, groups: this.#groups, settings: this.#settings, meta: this.#meta, backup: this.#backup,
            schemaVersion: this.#schemaVersion, undoHistory: this.#undoHistory,
            mergedTodos: () => merged(base.todos, this.#todos),
            mergedGroups: () => merged(base.groups, this.#groups)
        };
    }
}

// ---------------------------------------------------------------- the manager

export class StorageManager {
    #adapter;
    #now;
    #events;
    #cache = null;
    #loaded = false;
    #uiPending = null;
    #uiTimer = null;
    #uiFlushing = Promise.resolve();
    #timers;
    #commitListeners = new Set();
    #failureListeners = new Set();

    // adapter: the chrome adapter in the app, MemoryStorageAdapter in tests.
    // options: writerId (random per tab), now() (ISO clock), events (event bus), timers { setTimeout, clearTimeout }.
    constructor(adapter, { writerId = newId(), now = () => new Date().toISOString(), events = eventBus, timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t) } } = {}) {
        this.#adapter = adapter;
        this.writerId = writerId;
        this.#now = now;
        this.#events = events;
        this.#timers = timers;
        this.stats = { reloads: 0, writes: 0, remoteApplied: 0 };
        this.#cache = StorageManager.#emptyState();
        this.onChangedListener = (changes) => this.#handleChanged(changes);
    }

    static #emptyState() {
        return {
            schemaVersion: null, todos: {}, groups: {}, settings: {}, uiState: {}, meta: defaultMeta(), backup: null, undoHistory: []
        };
    }

    // ---------------------------------------------------------------- loading

    // Reads everything once and starts listening for changes made by other tabs.
    // Returns { empty }: true when nothing was stored yet (first start).
    async load() {
        const stored = await this.#adapter.get(null);
        const empty = !(KEYS.SCHEMA_VERSION in stored) && !(KEYS.TODOS in stored) && !(KEYS.GROUPS in stored);
        this.#cache = this.#stateFrom(stored);
        this.#loaded = true;
        this.#adapter.onChanged.addListener(this.onChangedListener);
        return { empty };
    }

    // Stops listening and writes any pending uiState.
    async close() {
        this.#adapter.onChanged.removeListener(this.onChangedListener);
        await this.flushUiState();
    }

    #stateFrom(stored) {
        const state = StorageManager.#emptyState();
        state.schemaVersion = stored.schemaVersion ?? null;
        state.todos = stored.todos ?? {};
        state.groups = stored.groups ?? {};
        state.settings = stored.settings ?? {};
        state.uiState = stored.uiState ?? this.#cache?.uiState ?? {};
        state.meta = { ...defaultMeta(), ...(stored.meta ?? {}) };
        state.backup = stored.backup ?? null;
        state.undoHistory = stored.undoHistory ?? [];
        return deepFreeze(state);
    }

    async #reload() {
        this.stats.reloads++;
        const stored = await this.#adapter.get(DATA_KEYS);
        this.#cache = this.#stateFrom(stored);
    }

    // Called after every write made by this tab (transaction or rawTransaction) with { revision }.
    // Returns a function that removes the listener. Other tabs' writes arrive as STORAGE_SYNCED events.
    onCommit(listener) {
        this.#commitListeners.add(listener);
        return () => this.#commitListeners.delete(listener);
    }

    // Called when a write of this tab fails (WRITE_FAILED or LOCK_TIMEOUT) with { error, retry }.
    // retry() runs the same transaction again against fresh data. This is how the "Could not save" banner appears
    // without every caller having to remember it. Returns a function that removes the listener.
    onWriteFailed(listener) {
        this.#failureListeners.add(listener);
        return () => this.#failureListeners.delete(listener);
    }

    #notifyFailure(error, retry) {
        if (error?.code !== STORAGE_ERRORS.WRITE_FAILED && error?.code !== STORAGE_ERRORS.LOCK_TIMEOUT) return;
        for (const listener of [...this.#failureListeners]) {
            try { listener({ error, retry }); } catch (failure) { console.warn("failure listener failed", failure?.name); }
        }
    }

    #notifyCommit() {
        for (const listener of [...this.#commitListeners]) {
            try { listener({ revision: this.#cache.meta.revision }); } catch (error) { console.warn("commit listener failed", error?.name); }
        }
    }

    // ---------------------------------------------------------------- reading (from the cache)

    isLoaded() { return this.#loaded; }
    getSchemaVersion() { return this.#cache.schemaVersion; }
    getTodo(id) { return Object.hasOwn(this.#cache.todos, id) ? this.#cache.todos[id] : null; }
    getAllTodos() { return this.#cache.todos; }
    getGroup(id) { return Object.hasOwn(this.#cache.groups, id) ? this.#cache.groups[id] : null; }
    getGroups() { return this.#cache.groups; }
    getSettings() { return this.#cache.settings; }
    getUiState() { return this.#cache.uiState; }
    getMeta() { return this.#cache.meta; }
    getRevision() { return this.#cache.meta.revision; }
    getBackup() { return this.#cache.backup; }
    getUndoHistory() { return this.#cache.undoHistory; }

    // ---------------------------------------------------------------- the transaction

    // mutatorFn(tx) runs under the lock (it may be async) and its return value is returned.
    // Errors thrown by the mutator pass through untouched and nothing is written.
    // Storage problems throw a StorageError: LOCK_TIMEOUT, VALIDATION (problems listed) or WRITE_FAILED.
    // options: label (for the undo entry), undo: false (no undo entry, used by the undo engine and
    // for settings), lockTimeoutMs (default 5000).
    async transaction(mutatorFn, { label = "", undo = true, lockTimeoutMs = 5000 } = {}) {
        try {
            return await this.#adapter.withLock(LOCK_NAME, () => this.#runLocked(mutatorFn, { label, undo }), { timeoutMs: lockTimeoutMs });
        } catch (raw) {
            const error = raw?.name === "LockTimeoutError" ? new StorageError(STORAGE_ERRORS.LOCK_TIMEOUT, "Could not get the data lock in time", { cause: raw }) : raw;
            this.#notifyFailure(error, () => this.transaction(mutatorFn, { label, undo, lockTimeoutMs }));
            throw error;
        }
    }

    // Everything that is stored, exactly as stored and without validation (the safe-mode raw export).
    async readRaw() {
        return this.#adapter.get(null);
    }

    // For migration and the safe-mode actions only: under the same lock, reads ALL stored keys as they are
    // (no validation, no cache), lets fn change them, writes the result in ONE set call and reloads the cache.
    // fn(stored) returns { set: { key: value, ... }, result }. Keys that are not in `set` stay as they are;
    // set: null writes nothing and just returns result.
    // meta.revision and meta.writerId are managed here. Typed errors as for transaction().
    async rawTransaction(fn, { label = "", lockTimeoutMs = 5000 } = {}) {
        try {
            return await this.#adapter.withLock(LOCK_NAME, async () => {
                const stored = await this.#adapter.get(null);
                const out = (await fn(clone(stored))) ?? {};
                if (out.set === null) return out.result;               // fn decided that nothing is to be written
                // The stored meta may be damaged (safe mode): only a plain object with a numeric revision is trusted.
                const storedMeta = stored.meta !== null && typeof stored.meta === "object" && !Array.isArray(stored.meta) ? stored.meta : {};
                const revision = Number.isInteger(storedMeta.revision) && storedMeta.revision >= 0 ? storedMeta.revision : 0;
                const meta = { ...defaultMeta(), ...storedMeta, ...((out.set ?? {}).meta ?? {}) };
                const writes = { ...(out.set ?? {}), [KEYS.META]: { ...meta, revision: revision + 1, writerId: this.writerId } };
                try {
                    await this.#adapter.set(writes);
                } catch (cause) {
                    throw new StorageError(STORAGE_ERRORS.WRITE_FAILED, "Could not save the change", { cause });
                }
                this.stats.writes++;
                await this.#reload();
                this.#notifyCommit();
                return out.result;
            }, { timeoutMs: lockTimeoutMs });
        } catch (raw) {
            const error = raw?.name === "LockTimeoutError" ? new StorageError(STORAGE_ERRORS.LOCK_TIMEOUT, "Could not get the data lock in time", { cause: raw }) : raw;
            this.#notifyFailure(error, () => this.rawTransaction(fn, { label, lockTimeoutMs }));
            throw error;
        }
    }

    async #runLocked(mutatorFn, { label, undo }) {
        // Bring the cache up to date: another tab may have written since our last read.
        const storedMeta = (await this.#adapter.get(KEYS.META)).meta;
        const storedRevision = storedMeta?.revision ?? 0;
        if (!this.#loaded || storedRevision !== this.#cache.meta.revision) await this.#reload();
        this.#loaded = true;

        const base = this.#cache;
        const tx = new Transaction(base);
        const result = await mutatorFn(tx);
        const plan = this.#plan(base, tx[INTERNAL](), { label, undo });
        if (plan === null) return result;                    // nothing changed: nothing is written

        try {
            await this.#adapter.set(plan.writes);
        } catch (cause) {
            throw new StorageError(STORAGE_ERRORS.WRITE_FAILED, "Could not save the change", { cause });
        }
        this.stats.writes++;
        this.#cache = deepFreeze({ ...base, ...plan.cacheState, uiState: base.uiState });
        this.#notifyCommit();
        return result;
    }

    // Works out what the transaction changed, validates it and prepares the single write.
    // Returns null when nothing changed.
    #plan(base, parts, { label, undo }) {
        const now = this.#now();
        const changes = { todos: [], groups: [] };           // [{ id, before, after }]

        for (const [id, entry] of parts.todos) {
            const { before, after } = entry;
            if (before === null && after === null) continue;
            if (before !== null && after !== null) {
                if (deepEqual(before, after)) continue;                          // an autosave that changed nothing
                if (entry.touch && deepEqual({ ...before, modifiedAt: 0 }, { ...after, modifiedAt: 0 }) === false) after.modifiedAt = now;
            }
            changes.todos.push({ id, before, after });
        }
        for (const [id, entry] of parts.groups) {
            const { before, after } = entry;
            if (before === null && after === null) continue;
            if (before !== null && after !== null) {
                if (deepEqual(before, after)) continue;
                if (entry.touch) after.modifiedAt = now;
            }
            changes.groups.push({ id, before, after });
        }

        let settings = base.settings;
        for (const [key, value] of parts.settings) {
            if (!deepEqual(base.settings[key], value)) settings = { ...settings, [key]: value };
        }
        const settingsChanged = settings !== base.settings;

        let metaChanged = false;
        const metaPatch = {};
        for (const [key, value] of parts.meta) if (!deepEqual(base.meta[key], value)) { metaPatch[key] = value; metaChanged = true; }

        const backupChanged = parts.backup.changed && !deepEqual(base.backup, parts.backup.value);
        const schemaChanged = parts.schemaVersion.changed && base.schemaVersion !== parts.schemaVersion.value;
        const historyChanged = parts.undoHistory !== null && !deepEqual(base.undoHistory, parts.undoHistory);
        const dataChanged = changes.todos.length > 0 || changes.groups.length > 0;

        if (!dataChanged && !settingsChanged && !metaChanged && !backupChanged && !schemaChanged && !historyChanged) return null;

        // New data as the transaction leaves it.
        const todos = dataChanged ? this.#applyChanges(base.todos, changes.todos) : base.todos;
        const groups = dataChanged ? this.#applyChanges(base.groups, changes.groups) : base.groups;
        if (dataChanged) this.#validate(base, todos, groups, changes);

        // Undo entry: the before-state of the records that really changed.
        let undoHistory = historyChanged ? parts.undoHistory : base.undoHistory;
        if (undo && dataChanged) {
            const entry = {
                id: newId(), label, at: now,
                todos: Object.fromEntries(changes.todos.map((c) => [c.id, c.before])),
                groups: Object.fromEntries(changes.groups.map((c) => [c.id, c.before]))
            };
            const levels = settings.undoLevels ?? DEFAULT_UNDO_LEVELS;
            undoHistory = [...undoHistory, entry].slice(-Math.max(levels, 0));
        }
        const historyWritten = undoHistory !== base.undoHistory;

        const meta = { ...base.meta, ...metaPatch, revision: base.meta.revision + 1, writerId: this.writerId };
        const writes = { [KEYS.META]: meta };
        if (dataChanged) { if (changes.todos.length) writes[KEYS.TODOS] = todos; if (changes.groups.length) writes[KEYS.GROUPS] = groups; }
        if (settingsChanged) writes[KEYS.SETTINGS] = settings;
        if (historyWritten) writes[KEYS.UNDO_HISTORY] = undoHistory;
        if (backupChanged) writes[KEYS.BACKUP] = parts.backup.value;
        if (schemaChanged) writes[KEYS.SCHEMA_VERSION] = parts.schemaVersion.value;

        return {
            writes,
            cacheState: {
                todos, groups, settings, meta, undoHistory,
                backup: backupChanged ? parts.backup.value : base.backup,
                schemaVersion: schemaChanged ? parts.schemaVersion.value : base.schemaVersion
            }
        };
    }

    #applyChanges(baseMap, list) {
        const result = { ...baseMap };
        for (const { id, after } of list) { if (after === null) delete result[id]; else result[id] = after; }
        return result;
    }

    // Validates the touched records and their neighbours; throws StorageError VALIDATION.
    #validate(base, todos, groups, changes) {
        const problems = [];
        const touchedTodoIds = changes.todos.map((c) => c.id);

        for (const { id, after } of changes.todos) {
            if (after === null) continue;
            for (const p of validateTodo(after)) problems.push({ kind: "todo", id, ...p });
            if (after.id !== id) problems.push({ kind: "todo", id, field: "id", code: "mismatch" });
            if (!Object.hasOwn(groups, after.groupId)) problems.push({ kind: "todo", id, field: "groupId", code: "unknownGroup" });
        }
        for (const { id, after } of changes.groups) {
            if (after === null) continue;
            for (const p of validateGroup(after)) problems.push({ kind: "group", id, ...p });
            const others = Object.values(groups).filter((g) => g.id !== id);
            const name = validateGroupName(after.name, others, id);
            if (!name.ok && name.errorKey === "groupNameTaken") problems.push({ kind: "group", id, field: "name", code: "taken" });
        }
        const deletedGroups = changes.groups.filter((c) => c.after === null).map((c) => c.id);
        if (deletedGroups.length > 0) {
            for (const todo of Object.values(todos)) {
                if (deletedGroups.includes(todo.groupId)) problems.push({ kind: "group", id: todo.groupId, field: "id", code: "groupNotEmpty" });
            }
        }

        // Relationships: the touched items, what they point to (before and after), what points to them, and their subtrees.
        const scope = new Set(touchedTodoIds.filter((id) => Object.hasOwn(todos, id)));
        const deleted = new Set(changes.todos.filter((c) => c.after === null).map((c) => c.id));
        for (const { before, after } of changes.todos) {
            for (const record of [before, after]) {
                if (!record) continue;
                if (record.parentId !== null) scope.add(record.parentId);
                for (const linked of record.linkedItemIds ?? []) scope.add(linked);
            }
        }
        const index = buildChildIndex(todos);
        for (const id of [...scope]) for (const d of descendantsOf(todos, id, index)) scope.add(d);
        if (deleted.size > 0) {
            for (const todo of Object.values(todos)) {
                if (deleted.has(todo.parentId) || todo.linkedItemIds.some((l) => deleted.has(l))) scope.add(todo.id);
            }
        }
        for (const p of findProblems(todos, scope)) problems.push({ kind: "relationship", ...p });

        if (problems.length > 0) {
            throw new StorageError(STORAGE_ERRORS.VALIDATION, `The change was refused: ${problems.length} problem(s) found`, { problems });
        }
    }

    // ---------------------------------------------------------------- changes made by other tabs

    #handleChanged(changes) {
        const keys = Object.keys(changes).filter((key) => key !== KEYS.UI_STATE);
        if (keys.length === 0) return;                                      // uiState is per tab and not synced
        const meta = changes.meta?.newValue;
        if (meta?.writerId === this.writerId) return;                       // our own write: nothing to reload
        if (meta && meta.revision <= this.#cache.meta.revision) return;     // already known
        this.stats.remoteApplied++;
        // Apply the new values directly when this is exactly the next revision; otherwise read everything again.
        const complete = meta && meta.revision === this.#cache.meta.revision + 1 && keys.every((key) => "newValue" in changes[key]);
        if (complete) {
            const stored = {
                schemaVersion: this.#cache.schemaVersion, todos: this.#cache.todos, groups: this.#cache.groups, settings: this.#cache.settings,
                meta: this.#cache.meta, backup: this.#cache.backup, undoHistory: this.#cache.undoHistory
            };
            for (const key of keys) stored[key] = changes[key].newValue;
            this.#cache = this.#stateFrom(stored);
            this.#events.emit(EVENTS.STORAGE_SYNCED, { keys, revision: this.#cache.meta.revision });
        } else {
            this.#reload().then(() => this.#events.emit(EVENTS.STORAGE_SYNCED, { keys, revision: this.#cache.meta.revision }));
        }
    }

    // ---------------------------------------------------------------- uiState (layout only)

    // Merges a patch into the layout state. Views are merged by key (a view is replaced as a whole,
    // null removes it). Written after a 1 s pause and when the tab is hidden; no lock, no undo, no revision.
    setUiState(patch) {
        this.#cache = { ...this.#cache, uiState: deepFreeze(mergeUiState(this.#cache.uiState, patch)) };
        this.#uiPending = mergeUiState(this.#uiPending ?? {}, patch, { keepRemovals: true });
        if (this.#uiTimer !== null) this.#timers.clearTimeout(this.#uiTimer);
        this.#uiTimer = this.#timers.setTimeout(() => { this.#uiTimer = null; this.flushUiState(); }, UI_STATE_DEBOUNCE_MS);
    }

    // Writes the pending uiState now. A failure is silent for the user (logged); the data stays pending
    // and is written with the next change.
    flushUiState() {
        if (this.#uiTimer !== null) { this.#timers.clearTimeout(this.#uiTimer); this.#uiTimer = null; }
        this.#uiFlushing = this.#uiFlushing.then(async () => {
            if (this.#uiPending === null) return;
            const pending = this.#uiPending;
            this.#uiPending = null;
            try {
                // Read what another tab stored, so two tabs that edit different views never overwrite each other.
                const stored = (await this.#adapter.get(KEYS.UI_STATE)).uiState ?? {};
                const merged = mergeUiState(stored, pending);
                await this.#adapter.set({ [KEYS.UI_STATE]: merged });
                this.#cache = { ...this.#cache, uiState: deepFreeze(mergeUiState(merged, {})) };
            } catch (error) {
                console.warn("uiState could not be saved", error?.name);
                this.#uiPending = mergeUiState(pending, this.#uiPending ?? {}, { keepRemovals: true });
            }
        });
        return this.#uiFlushing;
    }

    // Call once in the application page: writes pending layout state when the tab is hidden.
    attachPageLifecycle(doc = document) {
        const handler = () => { if (doc.visibilityState === "hidden") this.flushUiState(); };
        doc.addEventListener("visibilitychange", handler);
        return () => doc.removeEventListener("visibilitychange", handler);
    }
}

// Shallow merge of uiState; `views` merge by view key and a null view is removed.
// With keepRemovals a null view stays in the result (a pending patch must still remove it later).
export function mergeUiState(stored, patch, { keepRemovals = false } = {}) {
    const result = { ...stored };
    for (const [key, value] of Object.entries(patch ?? {})) {
        if (key !== "views") { result[key] = clone(value); continue; }
        const views = { ...(stored.views ?? {}) };
        for (const [viewKey, view] of Object.entries(value ?? {})) {
            if (view === null && !keepRemovals) delete views[viewKey]; else views[viewKey] = clone(view);
        }
        result.views = views;
    }
    return result;
}
