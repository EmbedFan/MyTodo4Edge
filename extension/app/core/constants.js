// Shared constants. Plain values only; no logic.

export const STATES = Object.freeze({ NEW: "new", OPENED: "opened", DONE: "done" });
export const STATE_LIST = Object.freeze(Object.values(STATES));

export const PRIORITIES = Object.freeze({ NONE: 0, LOW: 1, NORMAL: 2, HIGH: 3, CRITICAL: 4 });
export const PRIORITY_LIST = Object.freeze(Object.values(PRIORITIES));

export const LIMITS = Object.freeze({
    TITLE_MAX: 1024,
    GROUP_NAME_MAX: 64,
    MAX_DEPTH: 10,
    SORT_STEP: 1024
});

// Top-level keys of the stored data (plan section 14).
export const STORAGE_KEYS = Object.freeze({
    SCHEMA_VERSION: "schemaVersion",
    TODOS: "todos",
    GROUPS: "groups",
    SETTINGS: "settings",
    UI_STATE: "uiState",
    META: "meta",
    BACKUP: "backup",
    UNDO_HISTORY: "undoHistory"
});

// Event names used on the event bus (plan section 17).
export const EVENTS = Object.freeze({
    TODO_CREATED: "todo:created",
    TODO_UPDATED: "todo:updated",
    TODO_DELETED: "todo:deleted",
    TODO_SELECTED: "todo:selected",
    TODO_MOVED: "todo:moved",
    TODO_LINKED: "todo:linked",
    TODO_UNLINKED: "todo:unlinked",
    GROUP_CREATED: "group:created",
    GROUP_UPDATED: "group:updated",
    GROUP_SELECTED: "group:selected",
    GROUP_DELETED: "group:deleted",
    VIEW_CHANGED: "view:changed",
    STORAGE_SYNCED: "storage:synced",
    SETTINGS_CHANGED: "settings:changed",
    UNDO_PERFORMED: "undo:performed",
    IMPORT_COMPLETED: "import:completed",
    EXPORT_COMPLETED: "export:completed",
    LAYOUT_CHANGED: "layout:changed",
    FIND_CHANGED: "find:changed"
});
