// The workspace shows ONE of the two views of the active view: the table or the tiles (the mode is remembered per view, feature 4.7).
// This object has the API of both, so the rest of the application (selection, delete, duplicate, move, new item) does not care which one is shown.
import { EVENTS } from "../core/constants.js";

// table / tiles: the two components; tableHost / tilesHost: their elements.
export function createWorkspaceViews({ table, tiles, tableHost, tilesHost, viewLayout, events }) {
    const current = () => (viewLayout.get().mode === "tiles" ? tiles : table);

    function paint() {
        const tilesMode = viewLayout.get().mode === "tiles";
        tableHost.hidden = tilesMode;
        tilesHost.hidden = !tilesMode;
    }
    for (const name of [EVENTS.LAYOUT_CHANGED, EVENTS.VIEW_CHANGED, EVENTS.STORAGE_SYNCED]) events.on(name, paint);
    paint();

    return {
        render: () => { table.render(); tiles.render(); },
        select: (id, options) => current().select(id, options),
        focusItem: (id) => current().focusItem(id),
        focusAfterRemoval: (index) => current().focusAfterRemoval(index),
        ids: () => current().ids(),
        rows: () => current().rows(),
        selectedId: () => current().selectedId(),
        mode: () => viewLayout.get().mode
    };
}
