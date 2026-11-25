// Autosaver (feature 2.5): the debounce and the state of "unsaved changes", without any DOM or storage.
//
//   markDirty()   something was edited: the state is "unsaved" and the timer restarts (debounce)
//   flush()       save now (item switch, Save button, Ctrl+S, tab hidden, before an operation)
//   pause()       a conflict with another tab: no automatic save, flush() refuses (reason "conflict") until resume()
//   states        saved | unsaved | saving | failed        (+ invalid: the draft cannot be saved until it is fixed)
//
// save() is supplied by the editor and returns { ok: true } | { ok: false, invalid: true } | { ok: false, error }.
// A save of a draft that did not change anything is the editor's business: it writes nothing (the manager skips it).
// Edits that arrive while a save is running are not lost: the autosaver stays dirty and saves them next.
export const AUTOSAVE_STATES = Object.freeze({ SAVED: "saved", UNSAVED: "unsaved", SAVING: "saving", FAILED: "failed", INVALID: "invalid" });

export function createAutosaver({
    save,
    getDelayMs,
    onState = () => {},
    timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id) },
    now = () => Date.now()
}) {
    let state = AUTOSAVE_STATES.SAVED;
    let dirty = false;
    let timer = null;
    let dueAt = null;
    let running = null;           // the save that is in flight
    let editedWhileSaving = false;
    let paused = false;

    const setState = (next, detail = {}) => {
        state = next;
        onState(next, detail);
    };
    const stopTimer = () => { if (timer !== null) { timers.clearTimeout(timer); timer = null; } dueAt = null; };

    function markDirty() {
        dirty = true;
        if (running) { editedWhileSaving = true; return; }
        stopTimer();
        if (paused) return;                              // a conflict: the draft waits for the user's choice
        const delay = getDelayMs();
        dueAt = now() + delay;
        timer = timers.setTimeout(() => { timer = null; dueAt = null; flush(); }, delay);
        if (state !== AUTOSAVE_STATES.UNSAVED) setState(AUTOSAVE_STATES.UNSAVED);
    }

    // Saves when there is something to save. Resolves { ok: true } (also when nothing was dirty),
    // { ok: false, reason: "invalid" } or { ok: false, reason: "failed", error }.
    async function flush() {
        if (paused && dirty) return { ok: false, reason: "conflict" };
        if (running) { await running; if (!dirty) return { ok: true }; }
        if (!dirty) return { ok: true };
        stopTimer();
        let outcome;
        running = (async () => {
            editedWhileSaving = false;
            setState(AUTOSAVE_STATES.SAVING);
            try {
                outcome = await save();
            } catch (error) {
                outcome = { ok: false, error };
            }
        })();
        await running;
        running = null;

        if (outcome.ok) {
            dirty = editedWhileSaving;
            if (dirty) { markDirty(); return { ok: true }; }
            setState(AUTOSAVE_STATES.SAVED);
            return { ok: true };
        }
        if (outcome.invalid) {
            setState(AUTOSAVE_STATES.INVALID);          // stays dirty; the next edit starts the timer again
            return { ok: false, reason: "invalid" };
        }
        setState(AUTOSAVE_STATES.FAILED, { error: outcome.error });
        return { ok: false, reason: "failed", error: outcome.error };
    }

    // The draft was thrown away or replaced (another item opened): nothing is pending any more.
    function reset() {
        paused = false;
        stopTimer();
        dirty = false;
        editedWhileSaving = false;
        setState(AUTOSAVE_STATES.SAVED);
    }

    // Stops automatic saving while the user decides about a conflict; resume() lets saving go on (call flush() or markDirty() after it).
    function pause() { paused = true; stopTimer(); }
    function resume() { paused = false; }

    return {
        markDirty, flush, reset, pause, resume,
        isPaused: () => paused,
        isDirty: () => dirty,
        getState: () => state,
        // Milliseconds until the automatic save, or null when no timer runs (for the countdown).
        msUntilSave: () => (dueAt === null ? null : Math.max(0, dueAt - now()))
    };
}
