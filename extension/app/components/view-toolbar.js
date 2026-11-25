// The toolbar above the workspace (feature 4.1; the mode switch, filters and search are added by 4.2 and 4.4): the sort control
// (manual order, title, priority, creation date, modification date, state, with a direction button) and the Columns menu
// (visibility of each column and "Reset this view's layout"). Everything is stored per view through core/view-layout.js.
import { EVENTS } from "../core/constants.js";
import { GROUP_COLUMN } from "../core/view-layout.js";
import { SORT_COLUMNS, defaultSort } from "../core/view-rows.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { openContextMenu } from "./context-menu.js";

const SORT_KEYS = { manual: "sortManual", title: "sortTitle", priority: "sortPriority", created: "sortCreated", modified: "sortModified", state: "sortState" };
const COLUMN_KEYS = { color: "tableColColor", priority: "tableColPriority", state: "tableColState", modified: "tableColModified", links: "tableColLinks", [GROUP_COLUMN]: "tableColGroup" };

// host: the element to fill; viewLayout: core/view-layout; announce(text): screen-reader message.
// settings: SettingsManager (the tile size lives in uiState.tileSize).
export function createViewToolbar({ host, viewLayout, events, settings = null, announce = () => {} }) {
    const select = h("select", { id: "sort-select", class: "toolbar-select" }, ["manual", ...SORT_COLUMNS].map((key) => h("option", { value: key }, t(SORT_KEYS[key]))));
    const direction = h("button", { type: "button", class: "toolbar-direction" });
    const columns = h("button", { type: "button", class: "toolbar-columns", "aria-haspopup": "menu", onclick: (event) => openColumnsMenu(event.currentTarget, event.currentTarget) }, t("columnsButton"));
    const modeButtons = [["list", "modeList"], ["tiles", "modeTiles"]].map(([mode, key]) => h("button", { type: "button", class: `toolbar-mode mode-${mode}`, dataset: { mode }, "aria-pressed": "false", onclick: () => { viewLayout.patch({ mode }); announce(t(mode === "tiles" ? "modeAnnouncedTiles" : "modeAnnouncedList")); } }, t(key)));
    const modeGroup = h("div", { class: "toolbar-modes", role: "group", "aria-label": t("modeLabel") }, modeButtons);
    const sizes = ["small", "medium", "large"];
    const sizeInput = h("input", { type: "range", id: "tile-size", class: "toolbar-size", min: "0", max: "2", step: "1" });
    const sizeWrap = h("span", { class: "toolbar-size-wrap", hidden: true }, h("label", { for: "tile-size" }, t("tileSizeLabel")), sizeInput);
    sizeInput.addEventListener("input", () => { settings?.setUiState({ tileSize: sizes[Number(sizeInput.value)] }); events.emit(EVENTS.LAYOUT_CHANGED, { key: viewLayout.get().key }); });
    const bar = h("div", { class: "view-toolbar", role: "toolbar", "aria-label": t("toolbarLabel") },
        modeGroup, h("label", { for: "sort-select" }, t("sortLabel")), select, direction, columns, sizeWrap);
    host.append(bar);

    select.addEventListener("change", () => {
        const value = select.value;
        const current = viewLayout.get();
        const sort = value === "manual" ? "manual" : { column: value, direction: current.sort !== "manual" && current.sort.column === value ? current.sort.direction : defaultDirection(value) };
        viewLayout.patch({ sort });
        announce(t("sortAnnounced", [t(SORT_KEYS[value])]));
    });
    direction.addEventListener("click", () => {
        const current = viewLayout.get();
        if (current.sort === "manual") return;
        const next = { column: current.sort.column, direction: current.sort.direction === "asc" ? "desc" : "asc" };
        viewLayout.patch({ sort: next });
        announce(t(next.direction === "asc" ? "sortAscendingAnnounced" : "sortDescendingAnnounced"));
    });

    // Newest first and highest first read naturally for dates and priority.
    const defaultDirection = (column) => (["modified", "created", "priority"].includes(column) ? "desc" : "asc");

    const sizeName = (size) => t(`settingsTile${size[0].toUpperCase()}${size.slice(1)}`);
    function paint() {
        const layout = viewLayout.get();
        for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.mode === layout.mode));
        sizeWrap.hidden = layout.mode !== "tiles" || !settings;                         // the slider is shown only in the tile view
        const size = settings?.getUiState().tileSize ?? "medium";
        sizeInput.value = String(Math.max(0, sizes.indexOf(size)));
        sizeInput.setAttribute("aria-valuetext", sizeName(size));
        const manual = layout.sort === "manual";
        select.value = manual ? "manual" : layout.sort.column;
        direction.disabled = manual;
        direction.textContent = manual ? "↕" : layout.sort.direction === "asc" ? "▲" : "▼";
        direction.title = direction.ariaLabel = t(manual ? "sortDirectionManual" : layout.sort.direction === "asc" ? "sortAscending" : "sortDescending");
        direction.setAttribute("aria-label", direction.title);
    }

    // The items of the Columns menu and of the context menu of the table header.
    function columnItems() {
        const layout = viewLayout.get();
        const ids = viewLayout.columnsOf(layout).filter((c) => c.id !== "title");
        return [
            ...ids.map((column) => ({
                label: t(COLUMN_KEYS[column.id]), checked: !column.hidden,
                onSelect: () => { viewLayout.patch({ columns: { [column.id]: { ...(layout.columns[column.id] ?? {}), hidden: !column.hidden } } }); announce(t(column.hidden ? "columnShown" : "columnHidden", [t(COLUMN_KEYS[column.id])])); }
            })),
            { separator: true },
            { label: t("columnsReset"), onSelect: () => { viewLayout.reset(); announce(t("layoutResetDone")); } }
        ];
    }

    function openColumnsMenu(at, opener) {
        openContextMenu({ items: columnItems(), at, opener, label: t("columnsMenuLabel") });
    }

    for (const name of [EVENTS.LAYOUT_CHANGED, EVENTS.VIEW_CHANGED, EVENTS.STORAGE_SYNCED]) events.on(name, paint);
    paint();
    return { paint, openColumnsMenu, element: bar, defaultSort };
}
