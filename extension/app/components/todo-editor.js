// The editor area (features 2.1 to 2.10): title, state, priority, color, comments, links, Save, Duplicate, Delete, the autosave
// indicator and the handling of edits that collide with another tab.
//
// The editor keeps a DRAFT of the open item. Edits only change the draft and tell the autosaver; the draft is written with
// ONE TodoManager.update call when the debounce ends, when another item is opened, when the tab is hidden or the window
// loses focus, on Ctrl+S, on the Save button and before operations that read or replace data (flushForOperation).
// A save that changes nothing writes nothing. The Group field comes with Phase 3, Subitems/Parent/Linked items with Phase 5.
//
// Conflicts (feature 2.10): when ANOTHER tab saves a different version of the open item while this editor has unsaved edits,
// automatic saving pauses and a banner (and the buttons that replace Save) offer [Keep my version] [Load their version]
// [Compare]; nothing is written until the user chooses. When the other tab deleted the item the editor closes and a toast
// offers [Restore with my text], which creates the item again from the draft. No edit is lost silently: while a conflict waits,
// and when the page is hidden with edits that could not be saved, the draft is kept in a recovery entry (feature 2.11).
import { AUTOSAVE_STATES, createAutosaver } from "../core/autosaver.js";
import { EVENTS, PRIORITY_LIST, STATE_LIST } from "../core/constants.js";
import { appendKeyBlock } from "../core/key-blocks.js";
import { deepEqual } from "../utils/object-utils.js";
import { h, clear } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";
import { createColorPicker } from "./color-picker.js";
import { openCompareDialog } from "./conflict-view.js";
import { confirmDialog } from "./dialog-base.js";
import { openKeyBlockDialog } from "./group-dialogs.js";
import { createUrlList } from "./url-list.js";

const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const CONFLICT_BANNER = "edit-conflict";

// The editable fields of a stored item, in the shape of the draft.
const fieldsOf = (todo) => ({ title: todo.title, comments: todo.comments, state: todo.state, priority: todo.priority, color: todo.color, urls: structuredClone(todo.urls) });

// host: the .editor element; appBody: the grid that shows or hides the editor area; todos: TodoManager; settings: SettingsManager.
// saveStatus: the status bar field ({ set(state) }); announce(text, options); notifier: { toast, banner, closeBanner } for conflicts;
// confirmInvalid(): Promise<"fix" | "discard">; compare(): the compare dialog (tests replace it); recovery: RecoveryManager;
// onChange(): called when the open item, the draft title or the unsaved state changes (the browser tab title follows it).
export function createEditor({
    host, appBody, todos, settings, events, groups = null, onMove = null,
    announce = () => {}, breadcrumb = null, relations = null, saveStatus = null, notifier = null, recovery = null, doc = document, win = window,
    timers, confirmInvalid = askAboutInvalidDraft, compare = openCompareDialog, onDelete = null, onDuplicate = null, onChange = () => {},
    chooseOverview = openKeyBlockDialog
}) {
    let currentId = null;
    let shown = null;                  // the stored item as the editor last showed or saved it
    let draft = null;
    let ui = null;                     // the controls of the open item
    let countdown = null;
    let conflict = null;               // { theirs } while the user has to choose
    let hadRelations = false;          // the open item had links, a parent or subitems when it was shown
    const placeholder = host.querySelector(".placeholder");
    const body = h("div", { class: "editor-body" });
    host.append(body);
    const clockTimers = timers ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) };
    let recoveryTimer = null;
    let capNoticeShown = false;

    const autosaver = createAutosaver({
        save: saveDraft,
        getDelayMs: () => settings.get("autosaveDebounceMs"),
        onState: showState,
        ...(timers ? { timers } : {})
    });

    // ---------------------------------------------------------------- saving

    async function saveDraft() {
        const id = currentId;
        let outcome = await todos.update(id, { ...draft });
        if (!outcome.ok && outcome.reason === "closedByParent") {
            // Another tab marked the parent Done while this item was being edited: keep the other edits, drop the state change.
            draft.state = todos.get(id)?.state ?? draft.state;
            if (ui) ui.state.value = draft.state;
            announce(t("relReasonClosedByParent"), { assertive: true });
            outcome = await todos.update(id, { ...draft });
        }
        if (outcome.ok) {
            shown = outcome.todo;
            dropRecovery(id);                                // the edits are saved: no recovery entry is needed any more
            // A Done cascade (or its revert) changed more than this item: say so for screen readers (AC-70).
            if ((outcome.ids?.length ?? 0) > 1) announce(tPlural("announceCascade", outcome.ids.length - 1));
            return { ok: true };
        }
        if (outcome.reason === "notFound") return { ok: true };                      // the item is gone; hide() follows from the delete event
        showTitleError(outcome.errorKey ?? null);
        return { ok: false, invalid: true };
    }

    function showTitleError(errorKey) {
        if (!ui) return;
        ui.titleError.hidden = errorKey === null;
        ui.titleError.textContent = errorKey === null ? "" : t(errorKey);
        if (errorKey === null) ui.title.removeAttribute("aria-invalid"); else ui.title.setAttribute("aria-invalid", "true");
    }

    // The visible indicator, and the status bar field (which is the live region).
    function showState(state) {
        onChange();
        if (countdown !== null) { clearInterval(countdown); countdown = null; }
        if (conflict) { paintConflict(); return; }
        if (!ui) { saveStatus?.set(state === AUTOSAVE_STATES.SAVED ? "saved" : "unsaved"); return; }
        const text = {
            [AUTOSAVE_STATES.SAVED]: () => t("saveStatusSaved"),
            [AUTOSAVE_STATES.SAVING]: () => t("saveStatusSaving"),
            [AUTOSAVE_STATES.FAILED]: () => t("saveStatusFailed"),
            [AUTOSAVE_STATES.INVALID]: () => t("saveStatusInvalid"),
            [AUTOSAVE_STATES.UNSAVED]: () => t("saveUnsavedCountdown", [clock(autosaver.msUntilSave() ?? 0)])
        }[state];
        const paint = () => { ui.indicator.textContent = text(); };
        paint();
        ui.indicator.dataset.state = state;
        if (state === AUTOSAVE_STATES.UNSAVED) countdown = setInterval(paint, 1000);
        saveStatus?.set({ saved: "saved", saving: "saving", failed: "failed", unsaved: "unsaved", invalid: "unsaved" }[state]);
    }

    function paintConflict() {
        if (ui) { ui.indicator.textContent = t("saveStatusConflict"); ui.indicator.dataset.state = "conflict"; }
        saveStatus?.set("unsaved");
    }

    const edited = (field, value) => {
        draft[field] = value;
        autosaver.markDirty();
        if (conflict) scheduleRecovery();                 // keep the recovery entry current while the banner is shown
        onChange();
    };

    // ---------------------------------------------------------------- recovery entries (feature 2.11)

    // Best effort: a failing write of the entry must never get in the way of editing.
    async function writeRecovery(reason) {
        if (!recovery || currentId === null || draft === null) return;
        try {
            const outcome = await recovery.put({ itemId: currentId, groupId: shown.groupId, title: shown.title, baseModifiedAt: shown.modifiedAt, reason, fields: { ...draft, urls: structuredClone(draft.urls) } });
            if (outcome.ok && outcome.dropped && !capNoticeShown) {            // the user is told once that the oldest entry made room
                capNoticeShown = true;
                notifier?.toast({ key: "recovery-cap", message: t("recoveryCapDropped", [outcome.dropped.title || outcome.dropped.fields.title]) });
            }
        } catch { /* the entry could not be written; the draft is still in the editor */ }
    }

    function scheduleRecovery() {                         // debounced: at most one write per second of typing
        if (!recovery) return;
        clockTimers.clearTimeout(recoveryTimer);
        recoveryTimer = clockTimers.setTimeout(() => { recoveryTimer = null; writeRecovery(conflict ? "conflict" : "failed"); }, 1000);
    }

    function dropRecovery(id) {                           // the edits were saved or discarded
        clockTimers.clearTimeout(recoveryTimer);
        recoveryTimer = null;
        recovery?.remove(id).catch(() => {});
    }

    // ---------------------------------------------------------------- showing an item

    function build(todo) {
        const title = h("input", { type: "text", id: "editor-title", class: "editor-title", value: todo.title, maxlength: "1024", "aria-describedby": "editor-title-error" });
        const titleError = h("p", { class: "field-error", id: "editor-title-error", role: "alert", hidden: true });
        title.addEventListener("input", () => {
            edited("title", title.value);
            if (title.value.trim() !== "") showTitleError(null);
        });

        const state = h("select", { id: "editor-state", class: "editor-select" }, STATE_LIST.map((s) => h("option", { value: s }, stateLabel(s))));
        state.value = todo.state;
        state.addEventListener("change", () => edited("state", state.value));
        // A child that is Done only because its parent was marked Done cannot be reopened while the parent stays Done (AC-39).
        const closer = todos.closedBy(todo.id);
        const stateExtra = [];
        if (closer) {
            const tooltip = t("closedByParentTooltip", [closer.title]);
            state.disabled = true;
            state.title = tooltip;
            stateExtra.push(h("p", { class: "editor-hint", id: "editor-state-hint" }, tooltip, " ",
                h("button", { type: "button", class: "link-button editor-open-parent", onclick: () => events.emit(EVENTS.TODO_SELECTED, { id: closer.id, follow: true }) }, t("closedByParentOpen", [closer.title]))));
            state.setAttribute("aria-describedby", "editor-state-hint");
        }
        const priority = h("select", { id: "editor-priority", class: "editor-select" }, PRIORITY_LIST.map((p) => h("option", { value: p }, t(`priority${p}`))));
        priority.value = String(todo.priority);
        priority.addEventListener("change", () => edited("priority", Number(priority.value)));

        // The group of the item (feature 3.3). Moving is an operation of its own (flushed first, with an Undo toast), not part of the draft.
        let groupField = null;
        let groupSelect = null;
        const fillGroups = () => {
            if (!groupSelect) return;
            clear(groupSelect).append(...groups.normal().map((g) => h("option", { value: g.id }, g.name)));
            groupSelect.value = todos.get(currentId)?.groupId ?? "";
        };
        if (groups && onMove) {
            groupSelect = h("select", { id: "editor-group", class: "editor-select" });
            fillGroups();
            const subitem = todo.parentId !== null && todos.get(todo.parentId) !== null;
            const hint = subitem ? h("p", { class: "editor-hint", id: "editor-group-hint" }, t("relReasonSubitemMove")) : null;
            if (subitem) { groupSelect.disabled = true; groupSelect.setAttribute("aria-describedby", "editor-group-hint"); }
            groupSelect.addEventListener("change", async () => {
                const outcome = await onMove(currentId, groupSelect.value);
                if (!outcome?.ok) { groupSelect.value = todos.get(currentId)?.groupId ?? ""; return; }
                const id = currentId;
                show(id);                                              // the editor shows the item in its new group
                doc.getElementById("editor-group")?.focus();
            });
            groupField = h("div", { class: "editor-field" }, h("label", { for: "editor-group" }, t("editorGroupLabel")), groupSelect, hint);
        }

        const comments = h("textarea", { id: "editor-comments", class: "editor-comments", rows: "6" });
        comments.value = todo.comments;
        comments.addEventListener("input", () => edited("comments", comments.value));

        // "Insert KEY block": adds a block for the chosen overview group at the end of the comment (core/key-blocks.js).
        const insertKey = groups ? h("button", { type: "button", class: "editor-keyblock", onclick: async (event) => {
            const id = currentId;
            const name = await chooseOverview({ overviews: groups.overviews(), opener: event.currentTarget });
            if (name === null || currentId !== id || !comments.isConnected) return;       // cancelled, or another item meanwhile
            comments.value = appendKeyBlock(comments.value, name, t("keyBlockPlaceholder"));
            edited("comments", comments.value);
            comments.focus();
            announce(t("keyBlockInserted", [name]));
        } }, t("keyBlockInsert")) : null;

        const colorHost = h("div", { class: "editor-color" });
        const picker = createColorPicker({ host: colorHost, onChange: (color) => edited("color", color) });
        picker.setColor(todo.color);

        const urlHost = h("div", { class: "editor-urls" });
        const urlList = createUrlList({ host: urlHost, announce, onChange: (urls) => edited("urls", urls) });
        urlList.setUrls(todo.urls);

        const indicator = h("span", { class: "save-indicator", dataset: { state: AUTOSAVE_STATES.SAVED } }, t("saveStatusSaved"));
        const save = h("button", { type: "button", class: "primary editor-save", onclick: () => { autosaver.flush(); } }, t("editorSave"));
        // While a conflict waits for a decision these three choices replace the Save button.
        const conflictBar = h("span", { class: "editor-conflict", role: "group", "aria-label": t("conflictMessage"), hidden: true },
            h("button", { type: "button", class: "primary conflict-keep", onclick: keepMine }, t("conflictKeepMine")),
            h("button", { type: "button", class: "conflict-load", onclick: loadTheirs }, t("conflictLoadTheirs")),
            h("button", { type: "button", class: "conflict-compare", onclick: (event) => compareVersions(event.currentTarget) }, t("conflictCompare")));

        const field = (labelText, control, id) => h("div", { class: "editor-field" }, h("label", { for: id }, labelText), control);
        const actions = h("div", { class: "editor-actions" }, save, conflictBar);
        if (onDuplicate) {
            actions.append(
                h("button", { type: "button", class: "editor-duplicate", onclick: (event) => onDuplicate(currentId, { opener: event.currentTarget }) }, t("duplicateButton")),
                h("button", { type: "button", class: "editor-duplicate-options", onclick: (event) => onDuplicate(currentId, { withOptions: true, opener: event.currentTarget }) }, t("duplicateOptionsButton")));
        }
        if (onDelete) actions.append(h("button", { type: "button", class: "danger editor-delete", onclick: (event) => onDelete(currentId, { opener: event.currentTarget }) }, t("deleteButton")));
        actions.append(indicator);
        body.append(
            breadcrumb ? breadcrumb(todo) : null,
            field(t("editorTitleLabel"), [title, titleError], "editor-title"),
            h("div", { class: "editor-row" }, field(t("editorStateLabel"), [state, ...stateExtra], "editor-state"), field(t("editorPriorityLabel"), priority, "editor-priority")),
            groupField,
            h("div", { class: "editor-field" }, h("h3", { class: "section-title" }, t("colorSectionTitle")), colorHost),
            field(t("editorCommentsLabel"), [comments, insertKey], "editor-comments"),
            h("div", { class: "editor-field" }, urlHost),
            relations ? relations(todo) : null,
            actions);
        return { title, titleError, state, priority, comments, indicator, save, conflictBar, group: groupSelect, fillGroups };
    }

    function show(id, { focusTitle = false } = {}) {
        const todo = todos.get(id);
        if (!todo) return hide();
        endConflict({ resume: false });
        autosaver.reset();
        currentId = id;
        shown = todo;
        draft = fieldsOf(todo);
        hadRelations = todo.parentId !== null || todo.linkedItemIds.length > 0 || todos.childCount(id) > 0;
        appBody.dataset.selection = "item";
        if (placeholder) placeholder.hidden = true;
        clear(body);
        ui = build(todo);
        showState(AUTOSAVE_STATES.SAVED);
        onChange();
        if (focusTitle) { ui.title.focus(); ui.title.select(); }
    }

    function hide() {
        endConflict({ resume: false });
        autosaver.reset();
        currentId = null;
        shown = null;
        draft = null;
        ui = null;
        appBody.dataset.selection = "none";
        if (placeholder) placeholder.hidden = false;
        clear(body);
        onChange();
    }

    // ---------------------------------------------------------------- conflicts with another tab

    // The other tab saved a different version of the open item while this editor has unsaved edits.
    function startConflict(theirs) {
        autosaver.pause();
        conflict = { theirs };
        if (ui) { ui.save.hidden = true; ui.conflictBar.hidden = false; }
        showState(autosaver.getState());
        announce(t("conflictMessage"), { assertive: true });
        writeRecovery("conflict");
        notifier?.banner({
            id: CONFLICT_BANNER, role: "alert", message: t("conflictMessage"), dismissible: false,
            actions: [
                { label: t("conflictKeepMine"), primary: true, onClick: () => { keepMine(); } },
                { label: t("conflictLoadTheirs"), onClick: () => { loadTheirs(); } },
                { label: t("conflictCompare"), onClick: async () => ((await compareVersions(null)) ? true : false) }
            ]
        });
    }

    function endConflict({ resume = true } = {}) {
        if (conflict === null) return;
        conflict = null;
        notifier?.closeBanner(CONFLICT_BANNER);
        if (ui) { ui.save.hidden = false; ui.conflictBar.hidden = true; }
        if (resume) autosaver.resume();
    }

    // My unsaved version wins: it is written over the other tab's version.
    async function keepMine() {
        if (conflict === null) return;
        endConflict();
        shown = conflict?.theirs ?? shown;
        const result = await autosaver.flush();
        announce(result.ok ? t("conflictResolved") : t("saveStatusFailed"), { assertive: !result.ok });
    }

    // The other tab's version wins: my unsaved edits are dropped and the editor shows what is stored.
    function loadTheirs() {
        if (conflict === null) return;
        const id = currentId;
        endConflict({ resume: false });
        dropRecovery(id);                                  // my edits are discarded
        show(id);
        announce(t("conflictResolved"));
    }

    // Field by field: the user picks Mine or Theirs for each field that differs, [Apply] saves the result.
    async function compareVersions(opener) {
        if (conflict === null) return false;
        const merged = await compare({ mine: { ...draft }, theirs: fieldsOf(conflict.theirs), opener });
        if (merged === null || conflict === null) return false;
        const id = currentId;
        draft = merged;
        endConflict();
        const result = await autosaver.flush();
        if (!result.ok) return false;
        show(id);                                              // the editor shows the saved, merged item
        announce(t("conflictResolved"));
        return true;
    }

    // The other tab deleted the open item: the editor closes and the user may bring it back from the draft.
    function deletedElsewhere() {
        const snapshot = { shown, draft: { ...draft }, hadRelations };
        hide();
        announce(t("deletedElsewhereToast"), { assertive: true });
        notifier?.toast({
            key: "deleted-elsewhere", message: t("deletedElsewhereToast"), durationMs: 0,
            actionLabel: t("restoreWithMyText"),
            onAction: async () => {
                const outcome = await todos.restore(snapshot.shown, snapshot.draft);
                if (!outcome.ok) { announce(t("restoreFailed"), { assertive: true }); return; }
                const note = snapshot.hadRelations ? ` ${t("restoredNoLinks")}` : "";
                notifier.toast({ key: "restored", message: `${t("restoredToast", [outcome.todo.title])}${note}` });
                events.emit(EVENTS.TODO_SELECTED, { id: outcome.todo.id });
            }
        });
    }

    // ---------------------------------------------------------------- flushing

    // For operations that read or replace data (undo, duplicate, export, import, restore, delete group): saves the open
    // editor first. Resolves true when the operation may go on. An invalid draft asks: fix it (false) or discard it (true);
    // an unresolved conflict must be decided first (false).
    async function flushForOperation() {
        if (currentId === null || !autosaver.isDirty()) return true;
        const result = await autosaver.flush();
        if (result.ok) return true;
        if (result.reason === "conflict") {
            announce(t("conflictResolveFirst"), { assertive: true });
            ui?.conflictBar.querySelector("button")?.focus();
            return false;
        }
        if (result.reason === "invalid") {
            if ((await confirmInvalid()) === "discard") { dropRecovery(currentId); autosaver.reset(); return true; }
            ui?.title.focus();
            return false;
        }
        return false;                                      // the write failed: the banner offers Retry, nothing may go on
    }

    async function switchTo(id, detail) {
        if (id === currentId) return;
        const previous = currentId;
        if (!(await flushForOperation())) {
            // Stay on the item that could not be saved, and put the list highlight back on it.
            events.emit(EVENTS.TODO_SELECTED, { id: previous, revert: true });
            return;
        }
        show(id, { focusTitle: detail.focusTitle });
    }

    const subscriptions = [];                          // removed again by destroy(), so a closed editor never reacts to events
    const onSelected = (detail) => { if (!detail.revert) switchTo(detail.id, detail); };
    subscriptions.push(events.on(EVENTS.TODO_SELECTED, onSelected));

    // The open item was changed or deleted by undo or by a delete of this tab: no conflict, the stored item is shown.
    function refreshFromStore() {
        if (currentId === null) return;
        const stored = todos.get(currentId);
        if (!stored) { hide(); return; }
        if (!autosaver.isDirty() && !deepEqual(stored, shown)) show(currentId);
    }
    for (const name of [EVENTS.UNDO_PERFORMED, EVENTS.TODO_DELETED]) subscriptions.push(events.on(name, refreshFromStore));
    // A relationship change of this tab (a link, a parent, a subitem) touches the open item without redrawing it: the editor only takes
    // over the stored version as its base, so that it is not mistaken for another tab's change later.
    subscriptions.push(events.on(EVENTS.TODO_UPDATED, (detail) => {
        if (currentId === null || !(detail.ids ?? [detail.id]).includes(currentId)) return;
        const stored = todos.get(currentId);
        if (stored && detail.fields?.some((f) => f === "parentId" || f === "linkedItemIds")) { shown = stored; hadRelations = stored.parentId !== null || stored.linkedItemIds.length > 0 || todos.childCount(currentId) > 0; }
    }));

    // Another tab saved something. Only the open item matters here.
    function onSynced() {
        if (currentId === null) return;
        const stored = todos.get(currentId);
        if (!stored) { deletedElsewhere(); return; }
        if (conflict !== null) { conflict.theirs = stored; return; }             // an even newer version of theirs
        if (deepEqual(stored, shown)) return;                                    // another item changed
        if (!autosaver.isDirty()) { show(currentId); return; }                   // nothing of mine to lose
        startConflict(stored);
    }
    subscriptions.push(events.on(EVENTS.STORAGE_SYNCED, onSynced));
    // Group names and the list of groups in the Group field follow renames, new groups and deletions.
    for (const name of [EVENTS.GROUP_CREATED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED, EVENTS.UNDO_PERFORMED]) subscriptions.push(events.on(name, () => ui?.fillGroups?.()));

    // ---------------------------------------------------------------- page triggers

    const flushNow = () => { if (currentId !== null) autosaver.flush(); };
    // The page is going away or hidden: save, and when that fails keep the text in a recovery entry (never on a close event alone).
    const flushAndRecover = async () => {
        if (currentId === null) return;
        const result = await autosaver.flush();
        if (!result.ok && result.reason === "failed") await writeRecovery("failed");
    };
    const onVisibility = () => { if (doc.visibilityState === "hidden") flushAndRecover(); };
    const onKey = (event) => {
        if (event.key.toLowerCase() !== "s" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        event.preventDefault();                           // no "Save page as" dialog of the browser
        flushNow();
    };
    doc.addEventListener("visibilitychange", onVisibility);
    doc.addEventListener("keydown", onKey);
    win.addEventListener("blur", flushNow);
    win.addEventListener("pagehide", flushAndRecover);

    return {
        show, hide, flush: () => autosaver.flush(), flushForOperation,
        currentId: () => currentId, isDirty: () => autosaver.isDirty(), getState: () => autosaver.getState(),
        hasConflict: () => conflict !== null, getDraft: () => (draft ? { ...draft } : null),
        destroy() {
            for (const off of subscriptions.splice(0)) off();
            if (countdown !== null) clearInterval(countdown);
            notifier?.closeBanner(CONFLICT_BANNER);
            doc.removeEventListener("visibilitychange", onVisibility);
            doc.removeEventListener("keydown", onKey);
            win.removeEventListener("blur", flushNow);
            win.removeEventListener("pagehide", flushAndRecover);
            clockTimers.clearTimeout(recoveryTimer);
        }
    };
}

// "Your changes cannot be saved because the title is not valid": the user fixes the title or discards the changes.
async function askAboutInvalidDraft() {
    const discard = await confirmDialog({ title: t("invalidDraftTitle"), message: t("invalidDraftMessage"), confirmLabel: t("invalidDraftDiscard"), cancelLabel: t("invalidDraftFix"), destructive: true });
    return discard ? "discard" : "fix";
}
