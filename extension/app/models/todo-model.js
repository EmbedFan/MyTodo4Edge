// TODO model (plan 3.1, 3.4). Plain objects; no class, so they can be stored as they are.
import { PRIORITY_LIST, PRIORITIES, STATE_LIST, STATES } from "../core/constants.js";
import { isIsoDate, nowIso } from "../utils/date-utils.js";
import { isUuid, newId } from "../utils/id-utils.js";
import { t } from "../utils/i18n.js";
import { isAllowedUrl, isValidColor, validateTitle } from "../utils/validation.js";

// Creates a complete TODO. groupId is required; everything else has a default.
// Relationship fields start empty; they are changed only through the relationship rules.
export function createTodo({ groupId, title, state = STATES.NEW, priority = PRIORITIES.NONE, color = null,
    comments = "", urls = [], parentId = null, sortOrder = 0 } = {}, { id = newId(), now = nowIso() } = {}) {
    return {
        id,
        title: title ?? t("todoDefaultTitle"),
        createdAt: now,
        modifiedAt: now,
        doneAt: state === STATES.DONE ? now : null,
        closedByParentId: null,
        stateBeforeClose: null,
        comments,
        priority,
        color,
        urls,
        linkedItemIds: [],
        parentId,
        groupId,
        state,
        sortOrder
    };
}

export function createUrlEntry({ url, label = "" }, id = newId()) {
    return { id, label, url };
}

const isNullOr = (value, test) => value === null || test(value);
const isSortOrder = (value) => Number.isSafeInteger(value);

// Structural check of one stored or imported TODO. Returns a list of { field, code };
// an empty list means the object is well formed. Relationship consistency across items
// (cycles, same group, bidirectional links) is checked by core/relationship-rules.js.
export function validateTodo(todo) {
    const problems = [];
    const bad = (field, code = "invalid") => problems.push({ field, code });

    if (todo === null || typeof todo !== "object" || Array.isArray(todo)) return [{ field: "todo", code: "notObject" }];

    if (!isUuid(todo.id)) bad("id");
    if (!validateTitle(todo.title).ok) bad("title");
    if (!isIsoDate(todo.createdAt)) bad("createdAt");
    if (!isIsoDate(todo.modifiedAt)) bad("modifiedAt");
    if (!isNullOr(todo.doneAt, isIsoDate)) bad("doneAt");
    if (!isNullOr(todo.closedByParentId, isUuid)) bad("closedByParentId");
    if (!isNullOr(todo.stateBeforeClose, (s) => s === STATES.NEW || s === STATES.OPENED)) bad("stateBeforeClose");
    if (typeof todo.comments !== "string") bad("comments");
    if (!PRIORITY_LIST.includes(todo.priority)) bad("priority");
    if (!isValidColor(todo.color)) bad("color");
    if (!STATE_LIST.includes(todo.state)) bad("state");
    if (!isNullOr(todo.parentId, isUuid)) bad("parentId");
    if (!isUuid(todo.groupId)) bad("groupId");
    if (!isSortOrder(todo.sortOrder)) bad("sortOrder");

    if (!Array.isArray(todo.urls)) {
        bad("urls");
    } else {
        todo.urls.forEach((entry, i) => {
            const ok = entry !== null && typeof entry === "object" && isUuid(entry.id)
                && typeof entry.label === "string" && isAllowedUrl(entry.url);
            if (!ok) bad(`urls[${i}]`);
        });
    }

    if (!Array.isArray(todo.linkedItemIds)) bad("linkedItemIds");
    else if (!todo.linkedItemIds.every(isUuid)) bad("linkedItemIds", "badId");
    else if (new Set(todo.linkedItemIds).size !== todo.linkedItemIds.length) bad("linkedItemIds", "duplicate");
    else if (todo.linkedItemIds.includes(todo.id)) bad("linkedItemIds", "selfLink");

    if (todo.parentId !== null && todo.parentId === todo.id) bad("parentId", "selfParent");

    // doneAt is set exactly while the item is Done (plan 3.2).
    if (STATE_LIST.includes(todo.state) && isNullOr(todo.doneAt, isIsoDate) && (todo.state === STATES.DONE) !== (todo.doneAt !== null)) {
        bad("doneAt", "mismatch");
    }
    return problems;
}
