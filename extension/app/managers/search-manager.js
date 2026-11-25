// Search (feature 4.4): an in-memory index of normalized text per item, rebuilt lazily after a change.
//
// Covers title, comments, URL labels, URL addresses and the name of the item's group. Accent- and case-insensitive through
// normalizeText (the one place of the matching rule). Matching is by prefix: of the whole field, or of any word of it.
// The index never touches storage: it reads the cached state through the StorageManager getters.
import { EVENTS } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { normalizeText } from "../utils/text-utils.js";

const INVALIDATING = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.GROUP_CREATED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED,
    EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.IMPORT_COMPLETED];

// An address is split at its separators so that "start of any word" also finds "example" in https://www.example.com/a.
const addressWords = (address) => normalizeText(address).replace(/[/.:?#&=_\-+%]+/g, " ").trim();

// Does the normalized field start with the query, or (wordStart) does any of its words?
function fieldMatches(field, query, wordStart) {
    if (field === "") return false;
    if (!wordStart) return field.startsWith(query);
    for (let i = 0; i < field.length;) {
        if (field.startsWith(query, i)) return true;
        const space = field.indexOf(" ", i);
        if (space === -1) return false;
        i = space + 1;
    }
    return false;
}

export class SearchManager {
    #storage;
    #index = null;                      // Map id -> string[] of normalized fields

    constructor(storage, { events = eventBus } = {}) {
        this.#storage = storage;
        for (const name of INVALIDATING) events.on(name, () => this.invalidate());
    }

    invalidate() { this.#index = null; }

    #build() {
        const groups = this.#storage.getGroups();
        const index = new Map();
        for (const todo of Object.values(this.#storage.getAllTodos())) {
            const fields = [normalizeText(todo.title), normalizeText(todo.comments), normalizeText(groups[todo.groupId]?.name ?? "")];
            for (const entry of todo.urls) fields.push(normalizeText(entry.label), addressWords(entry.url), normalizeText(entry.url));
            index.set(todo.id, fields.filter((field) => field !== ""));
        }
        this.#index = index;
        return index;
    }

    // The ids of the items that match. candidates: the items (or ids) to search in, in any list (a view, a panel); null: every item.
    // An empty query matches every candidate.
    search(query, { wordStart = true, candidates = null } = {}) {
        const q = normalizeText(query);
        const index = this.#index ?? this.#build();
        const ids = candidates === null ? [...index.keys()] : [...candidates].map((c) => (typeof c === "string" ? c : c.id));
        if (q === "") return new Set(ids);
        const found = new Set();
        for (const id of ids) {
            const fields = index.get(id);
            if (fields && fields.some((field) => fieldMatches(field, q, wordStart))) found.add(id);
        }
        return found;
    }
}
