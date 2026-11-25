// The browser tab title (feature 2.12): tells several open tabs apart.
//   "<item title> — My TODO List"   while an item is open
//   "<group> — My TODO List"        otherwise (the group name is wired to the sidebar in Phase 3)
//   "● " in front                   while the editor has unsaved changes
// The text is set with document.title only (never as markup) and a very long item title is cut with an ellipsis.
import { t } from "../utils/i18n.js";
import { truncateWithEllipsis } from "../utils/text-utils.js";

export const TAB_TITLE_PART_MAX = 60;

// itemTitle: the open item's title or null; viewName: the group or view name or null; dirty: unsaved changes.
export function buildTabTitle({ itemTitle = null, viewName = null, dirty = false } = {}) {
    const appName = t("appTitle");
    const first = itemTitle !== null && itemTitle.trim() !== "" ? itemTitle : viewName;
    const base = first === null || first.trim() === "" ? appName : t("tabTitleWithName", [truncateWithEllipsis(first.replace(/\s+/g, " ").trim(), TAB_TITLE_PART_MAX), appName]);
    return dirty ? t("tabTitleUnsaved", [base]) : base;
}

// editor: the editor component (currentId, isDirty, getDraft); todos: TodoManager (stored title as fallback);
// viewName(): the active group or view name (null: none). Call update() whenever the editor, the group or the item changes.
export function bindTabTitle({ editor, todos, viewName = () => null, doc = document }) {
    function update() {
        const id = editor.currentId();
        const stored = id === null ? null : todos.get(id);
        // While typing, the title shows what is typed; an empty draft title falls back to the saved one.
        const draftTitle = editor.getDraft()?.title ?? "";
        const itemTitle = id === null ? null : (draftTitle.trim() !== "" ? draftTitle : (stored?.title ?? null));
        doc.title = buildTabTitle({ itemTitle, viewName: viewName(), dirty: id !== null && editor.isDirty() });
    }
    update();
    return { update };
}
