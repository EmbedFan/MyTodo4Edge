// The counts in the status bar (feature 4.8): "42 items (8 subitems)", "Showing 12 of 42 items" while a filter or search is active, and
// in a group or All Items the numbers per state with the (renamed) names of the virtual views: "12 Opened | 25 New | 5 Done".
import { EVENTS } from "../core/constants.js";
import { statusCounts } from "../core/status-counts.js";
import { parseViewKey } from "../core/views.js";
import { t, tPlural } from "../utils/i18n.js";

const REFRESH = [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.VIEW_CHANGED,
    EVENTS.FIND_CHANGED, EVENTS.SETTINGS_CHANGED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED, EVENTS.IMPORT_COMPLETED];

// element: the status-bar span; pipeline: core/find-state pipeline (source, visible); settings: for the names of the virtual views.
export function createStatusCounts({ element, pipeline, settings, activeView, events }) {
    function render() {
        const items = pipeline.source();
        const counts = statusCounts(items, pipeline.visible(items));
        const text = counts.filtered
            ? t("statusShowing", [String(counts.shown), String(counts.total)])
            : counts.subitems > 0 ? `${tPlural("itemCount", counts.total)} (${tPlural("subitemCount", counts.subitems)})` : tPlural("itemCount", counts.total);
        const parsed = parseViewKey(activeView.key());
        const withStates = parsed !== null && (parsed.type === "group" || parsed.name === "all");
        const name = (key) => settings.getVirtualView(key)?.name ?? key;
        element.textContent = withStates
            ? `${text} · ${counts.byState.opened} ${name("opened")} | ${counts.byState.new} ${name("new")} | ${counts.byState.done} ${name("done")}`
            : text;
        return counts;
    }
    for (const name of REFRESH) events.on(name, render);
    render();
    return { render };
}
