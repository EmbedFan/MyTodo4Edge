// UndoManager: the undo engine (plan 14.4, "Undo" and "Undo details").
//
// The history lives in the `undoHistory` key, oldest first. Every transaction that changes TODOs or groups
// adds one entry written in the same batch as the data (StorageManager does that): the label and the
// before-state of the records it really changed (null = the record did not exist). The history is shared by
// all open tabs, so undo always follows the real order of changes.
//
// Undoing a step restores the before-states in ONE batched write and removes the step. Choosing an older step
// undoes every newer step first (never a middle step): the result is the oldest before-state of each record.
// Settings changes are not in the history and import clears it. There is no redo in 1.0.
import { EVENTS } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { StorageError, STORAGE_ERRORS } from "./storage-manager.js";

export class UndoManager {
    #storage;
    #events;

    constructor(storage, { events = eventBus } = {}) {
        this.#storage = storage;
        this.#events = events;
    }

    // Steps newest first: [{ id, label, at }]
    list() {
        return [...this.#storage.getUndoHistory()].reverse().map(({ id, label, at }) => ({ id, label, at }));
    }

    size() { return this.#storage.getUndoHistory().length; }
    peek() { return this.list()[0] ?? null; }
    isNewest(id) { return this.peek()?.id === id; }

    // How many steps undoing this one would undo (itself and every newer step); 0 when it is not in the history.
    stepsFor(id) {
        const index = this.list().findIndex((e) => e.id === id);
        return index < 0 ? 0 : index + 1;
    }

    // Undoes the newest step, or the step `id` together with all newer ones.
    // options.onlyIfNewest: refuse (reason "notNewest") when `id` is no longer the newest step (a toast's Undo button).
    // Returns { ok: true, count, labels (newest first), touched: { todos: [ids], groups: [ids] } }
    //      or { ok: false, reason: "empty" | "notFound" | "notNewest" | "validation" | "failed", error? }.
    async undo(id = undefined, { onlyIfNewest = false } = {}) {
        let outcome = null;
        try {
            await this.#storage.transaction((tx) => {
                const history = tx.getUndoHistory();
                if (history.length === 0) { outcome = { ok: false, reason: "empty" }; return; }
                const index = id === undefined ? history.length - 1 : history.findIndex((e) => e.id === id);
                if (index < 0) { outcome = { ok: false, reason: "notFound" }; return; }
                if (onlyIfNewest && index !== history.length - 1) { outcome = { ok: false, reason: "notNewest" }; return; }

                const steps = history.slice(index);                    // oldest first
                const todos = new Map();
                const groups = new Map();
                for (const entry of [...steps].reverse()) {            // newest first: the oldest before-state wins
                    for (const [rid, before] of Object.entries(entry.todos)) todos.set(rid, before);
                    for (const [rid, before] of Object.entries(entry.groups)) groups.set(rid, before);
                }
                // Groups first, so a restored group exists when the TODOs that return to it are validated.
                for (const [rid, before] of groups) { if (before === null) tx.deleteGroup(rid); else tx.putGroup(before, { touch: false }); }
                for (const [rid, before] of todos) { if (before === null) tx.deleteTodo(rid); else tx.putTodo(before, { touch: false }); }
                tx.setUndoHistory(history.slice(0, index));
                outcome = {
                    ok: true, count: steps.length, labels: [...steps].reverse().map((e) => e.label),
                    touched: { todos: [...todos.keys()], groups: [...groups.keys()] }
                };
            }, { label: "undo", undo: false });
        } catch (error) {
            if (error instanceof StorageError) {
                return { ok: false, reason: error.code === STORAGE_ERRORS.VALIDATION ? "validation" : "failed", error };
            }
            throw error;
        }
        if (outcome.ok) this.#events.emit(EVENTS.UNDO_PERFORMED, { count: outcome.count, labels: outcome.labels, touched: outcome.touched });
        return outcome;
    }

    // Empties the history (after an import or a restore).
    async clear() {
        await this.#storage.transaction((tx) => tx.setUndoHistory([]), { label: "clear undo history", undo: false });
    }
}
