// RecoveryManager: recovery entries for unsaved text (feature 2.11, plan 9.1), stored in `meta.recovery`.
//
// An entry keeps the editor's draft of ONE item (one entry per item, at most 20) when that draft could not be saved:
// while a conflict banner is shown (written when the banner appears and again, debounced, as the user keeps editing) and when
// the page is hidden with unsaved changes that could not be saved (for example after a failed write). It is removed when the
// edits are saved or discarded and offered at the next start otherwise. Entries expire after 30 days; the 21st entry drops the
// oldest one. Nothing depends on the tab-close event. Entries are not undoable and never part of an export.
//
// Everything stored is untrusted until it is checked: an entry that is not well formed is ignored (and dropped by the next write).
import { PRIORITY_LIST, STATE_LIST } from "../core/constants.js";
import { isIsoDate, nowIso } from "../utils/date-utils.js";
import { isUuid } from "../utils/id-utils.js";
import { isAllowedUrl, isValidColor } from "../utils/validation.js";

export const RECOVERY_LIMITS = Object.freeze({ MAX_ENTRIES: 20, MAX_AGE_MS: 30 * 24 * 60 * 60 * 1000 });
export const RECOVERY_REASONS = Object.freeze(["conflict", "failed"]);

const isFields = (f) => f !== null && typeof f === "object"
    && typeof f.title === "string" && typeof f.comments === "string"
    && STATE_LIST.includes(f.state) && PRIORITY_LIST.includes(f.priority) && isValidColor(f.color)
    && Array.isArray(f.urls) && f.urls.every((u) => u !== null && typeof u === "object" && isUuid(u.id) && typeof u.label === "string" && isAllowedUrl(u.url));

// Is this stored value a usable entry? { itemId, groupId, title, savedAt, baseModifiedAt, reason, fields }
export function isRecoveryEntry(entry) {
    return entry !== null && typeof entry === "object"
        && isUuid(entry.itemId) && (entry.groupId === null || isUuid(entry.groupId))
        && typeof entry.title === "string" && isIsoDate(entry.savedAt)
        && (entry.baseModifiedAt === null || isIsoDate(entry.baseModifiedAt))
        && RECOVERY_REASONS.includes(entry.reason) && isFields(entry.fields);
}

export class RecoveryManager {
    #storage;
    #now;

    // storage: StorageManager; options.now(): ISO clock (tests).
    constructor(storage, { now = nowIso } = {}) {
        this.#storage = storage;
        this.#now = now;
    }

    // ---------------------------------------------------------------- reading

    // The usable entries, oldest first.
    list() {
        const stored = this.#storage.getMeta().recovery;
        return (Array.isArray(stored) ? stored : []).filter(isRecoveryEntry).sort((a, b) => a.savedAt.localeCompare(b.savedAt));
    }

    get(itemId) { return this.list().find((entry) => entry.itemId === itemId) ?? null; }
    count() { return this.list().length; }

    // ---------------------------------------------------------------- writing (each is one transaction, no undo step)

    // Writes or replaces the entry of one item. entry: { itemId, groupId, title, baseModifiedAt, reason, fields }.
    // Returns { ok: true, dropped } where dropped is the oldest entry that made room (cap 20) or null,
    // or { ok: false } when the entry is not well formed.
    async put(entry) {
        const full = { ...entry, savedAt: this.#now() };
        if (!isRecoveryEntry(full)) return { ok: false };
        let dropped = null;
        await this.#storage.transaction((tx) => {
            const current = (Array.isArray(tx.getMeta("recovery")) ? tx.getMeta("recovery") : []).filter(isRecoveryEntry);
            const others = current.filter((existing) => existing.itemId !== full.itemId).sort((a, b) => a.savedAt.localeCompare(b.savedAt));
            while (others.length >= RECOVERY_LIMITS.MAX_ENTRIES) dropped = others.shift();
            tx.setMeta("recovery", [...others, full]);
        }, { label: "recovery", undo: false });
        return { ok: true, dropped };
    }

    // Removes the entry of one item. Returns true when there was one.
    async remove(itemId) {
        if (this.get(itemId) === null) return false;
        let removed = false;
        await this.#storage.transaction((tx) => {
            const current = Array.isArray(tx.getMeta("recovery")) ? tx.getMeta("recovery") : [];
            const kept = current.filter((entry) => entry?.itemId !== itemId);
            removed = kept.length !== current.length;
            if (removed) tx.setMeta("recovery", kept);
        }, { label: "recovery", undo: false });
        return removed;
    }

    // Removes every entry: the Replace import, and the Settings -> Data button "Delete recovered texts" (Phase 3).
    // "Reset all settings" does not call this.
    async clear() {
        await this.#storage.transaction((tx) => { tx.setMeta("recovery", []); }, { label: "recovery", undo: false });
    }

    // Removes entries older than 30 days and every entry that is not well formed (checked at startup). Returns how many went.
    async expire(nowMs = Date.parse(this.#now())) {
        const stored = this.#storage.getMeta().recovery;
        const entries = Array.isArray(stored) ? stored : [];
        const keep = (entry) => isRecoveryEntry(entry) && nowMs - Date.parse(entry.savedAt) <= RECOVERY_LIMITS.MAX_AGE_MS;
        if (entries.every(keep)) return 0;
        let removed = 0;
        await this.#storage.transaction((tx) => {
            const current = Array.isArray(tx.getMeta("recovery")) ? tx.getMeta("recovery") : [];
            const kept = current.filter(keep);
            removed = current.length - kept.length;
            tx.setMeta("recovery", kept);
        }, { label: "recovery", undo: false });
        return removed;
    }
}
