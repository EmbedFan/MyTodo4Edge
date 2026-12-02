// The find controls (feature 4.4): the search field of the header with its scope selector and the "start of field" checkbox,
// and the filter bar under the header (State, Priority, Group, Color, Has links, Has subitems). Text and filters live in
// core/find-state; this component only shows them and changes them. Result counts are announced politely.
import { EVENTS, PRIORITY_LIST, STATE_LIST } from "../core/constants.js";
import { DEFAULT_COLOR, hasActiveFilters } from "../core/filters.js";
import { SCOPE_ALL, SCOPE_VIEW } from "../core/find-state.js";
import { normalGroups } from "../models/group-model.js";
import { h } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";
import { openContextMenu } from "./context-menu.js";

const ANNOUNCE_DELAY_MS = 500;

// input: the header's search field; extras: where the scope selector and the checkbox go (after the field);
// filterHost: where the filter bar goes; pipeline: core/find-state pipeline (for the result count).
export function createFindBar({ input, filterHost, find, pipeline, storage, activeView, notifier, events }) {
    input.disabled = false;
    input.setAttribute("aria-label", t("findLabel"));

    const scope = h("select", { id: "search-scope", class: "find-scope", "aria-label": t("findScopeLabel"), onchange: () => find.setScope(scope.value) },
        h("option", { value: SCOPE_VIEW }, t("findScopeView")), h("option", { value: SCOPE_ALL }, t("findScopeAll")));
    const fieldStart = h("input", { type: "checkbox", id: "search-field-start", onchange: () => find.setWordStart(!fieldStart.checked) });
    const fieldStartLabel = h("label", { class: "find-field-start", for: "search-field-start" }, fieldStart, t("findFieldStart"));
    input.after(scope, fieldStartLabel);
    input.addEventListener("input", () => find.setText(input.value));
    input.addEventListener("keydown", (event) => { if (event.key === "Escape" && input.value !== "") { event.preventDefault(); input.value = ""; find.setText(""); } });

    // ---- the filter bar
    const menuButtons = {};
    const menuButton = (key, labelKey, itemsFor) => {
        const button = h("button", { type: "button", class: "filter-button", "aria-haspopup": "menu", dataset: { filter: key }, onclick: (event) => openContextMenu({ items: itemsFor(), at: event.currentTarget, opener: event.currentTarget, label: t(labelKey) }) }, t(labelKey));
        menuButtons[key] = { button, labelKey };
        return button;
    };
    const toggleItems = (key, options) => () => options.map(({ value, label }) => {
        const current = find.get().filters[key];
        return { label, checked: current.includes(value), onSelect: () => find.setFilters({ [key]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] }) };
    });
    const colorOptions = () => {
        const used = [...new Set(Object.values(storage.getAllTodos()).map((todo) => todo.color).filter((color) => color !== null).map((color) => color.toLowerCase()))].sort();
        return [{ value: DEFAULT_COLOR, label: t("filterColorDefault") }, ...used.map((color) => ({ value: color, label: color }))];
    };
    const groupOptions = () => normalGroups(storage.getGroups()).map((group) => ({ value: group.id, label: group.name }));
    const switchButton = (key, labelKey) => {
        const button = h("button", { type: "button", class: "filter-switch", dataset: { filter: key }, "aria-pressed": "false", onclick: () => find.setFilters({ [key]: !find.get().filters[key] }) }, t(labelKey));
        return button;
    };
    const links = switchButton("hasLinks", "filterHasLinks");
    const subitems = switchButton("hasSubitems", "filterHasSubitems");
    const clear = h("button", { type: "button", class: "filter-clear", onclick: () => { find.clearFilters(); notifier.announce(t("filtersCleared")); } }, t("filterClear"));
    const bar = h("div", { class: "filter-bar", role: "group", "aria-label": t("filterBarLabel") },
        menuButton("states", "filterState", toggleItems("states", STATE_LIST.map((value) => ({ value, label: t(`state${value[0].toUpperCase()}${value.slice(1)}`) })))),
        menuButton("priorities", "filterPriority", toggleItems("priorities", PRIORITY_LIST.map((value) => ({ value, label: t(`priority${value}`) })))),
        menuButton("groupIds", "filterGroup", () => toggleItems("groupIds", groupOptions())()),
        menuButton("colors", "filterColor", () => toggleItems("colors", colorOptions())()),
        links, subitems, clear);
    (filterHost.querySelector("h2") ?? { after: (el) => filterHost.prepend(el) }).after(bar);

    function paint() {
        const state = find.get();
        if (input.value !== state.text) input.value = state.text;
        scope.value = state.scope;
        fieldStart.checked = !state.wordStart;
        for (const [key, { button, labelKey }] of Object.entries(menuButtons)) {
            const n = state.filters[key].length;
            button.textContent = n > 0 ? t("filterCount", [t(labelKey), String(n)]) : t(labelKey);
            button.classList.toggle("is-active", n > 0);
        }
        for (const button of [links, subitems]) {
            const on = state.filters[button.dataset.filter] === true;
            button.setAttribute("aria-pressed", String(on));
            button.classList.toggle("is-active", on);
        }
        clear.hidden = !hasActiveFilters(state.filters);
        paintBanner(state);
    }

    // Searching all groups while a group is selected: the result is not "the group", so say so, with a way back.
    function paintBanner(state) {
        const group = activeView.groupId();
        if (state.scope === SCOPE_ALL && state.text.trim() !== "" && group) {
            const name = storage.getGroup(group)?.name ?? "";
            notifier.banner({ id: "find-all", message: t("findAllBanner", [state.text.trim(), name]), dismissible: false,
                actions: [{ label: t("findBackTo", [name]), onClick: () => { find.setScope(SCOPE_VIEW); input.focus(); return true; } }] });
        } else if (notifier.hasBanner("find-all")) notifier.closeBanner("find-all");
    }

    let timer = null;
    function announceResult() {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (!find.active()) return;
            const count = pipeline.count();
            if (count !== null) notifier.announce(count === 0 ? t("findNoResults") : tPlural("findResults", count));
        }, ANNOUNCE_DELAY_MS);
    }

    events.on(EVENTS.FIND_CHANGED, () => { paint(); announceResult(); });
    events.on(EVENTS.VIEW_CHANGED, paint);
    paint();
    return { paint, element: bar, input, scope, fieldStart };
}
