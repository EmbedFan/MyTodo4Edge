// ExampleManager: adds one of the example TODO lists of the help page (FEAT-0001) to the user's data.
//
// Adding is ONE StorageManager.transaction (validated, written in one batch, one undo step): it only ADDS new groups and items with new
// ids, never changes or overwrites existing ones. A group name that is already taken gets " (2)", " (3)", ...
import { describeExample, HELP_EXAMPLES, instantiateExample } from "../core/help-examples.js";
import { EVENTS } from "../core/constants.js";
import { eventBus } from "../core/event-bus.js";
import { nowIso } from "../utils/date-utils.js";
import { t } from "../utils/i18n.js";

export class ExampleManager {
    #storage;
    #events;
    #now;

    // storage: StorageManager; options.now(): ISO clock (tests).
    constructor(storage, { events = eventBus, now = nowIso } = {}) {
        this.#storage = storage;
        this.#events = events;
        this.#now = now;
    }

    // The sets with their numbers: [{ id, title, summary, counts: { groups, items, subitems, links, maxDepth } }] (title and summary are
    // message keys).
    list() { return HELP_EXAMPLES.map((example) => ({ id: example.id, title: example.title, summary: example.summary, counts: describeExample(example) })); }

    get(id) { return HELP_EXAMPLES.find((example) => example.id === id) ?? null; }

    // False until the application has started once (the first start creates the default group and the settings).
    isReady() { return this.#storage.getSchemaVersion() !== null && Object.keys(this.#storage.getGroups()).length > 0; }

    // Returns { ok: true, groups: [name], items } or { ok: false, reason: "unknown" | "notReady" }.
    async add(id) {
        const example = this.get(id);
        if (!example) return { ok: false, reason: "unknown" };
        if (!this.isReady()) return { ok: false, reason: "notReady" };
        let made = null;
        await this.#storage.transaction((tx) => {
            made = instantiateExample(example, { existingGroups: Object.values(tx.workingGroups()), now: this.#now() });
            for (const group of made.groups) tx.putGroup(group, { touch: false });
            for (const todo of made.todos) tx.putTodo(todo, { touch: false });
        }, { label: t("undoLabelExampleAdd", [t(example.title)]) });
        for (const group of made.groups) this.#events.emit(EVENTS.GROUP_CREATED, { id: group.id });
        return { ok: true, groups: made.groups.map((g) => g.name), items: made.todos.length };
    }
}
