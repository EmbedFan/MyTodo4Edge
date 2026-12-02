// The Settings dialog (feature 3.5): one place for every preference, built on the SettingsManager.
//
// Sections: General, Editor, Undo, Views, Appearance and, from the later features of Phase 3, Data and About (plugged in through
// `extraSections`). A change is applied as soon as it is committed (a select changed, Enter or leaving a number field) and is
// live in every open tab; an invalid value is refused inline with the reason and nothing is written. Every field has
// "Reset to default"; "Reset all settings" asks first and never touches the data. Settings are not undoable.
// The open dialog follows changes made in other tabs without disturbing the field being typed in.
// Modal dialog with a focus trap, Escape closes, focus returns to the gear button. All texts are set as text.
import { EVENTS, PRIORITY_LIST } from "../core/constants.js";
import { defaultSettings, VIEW_KEYS } from "../managers/settings-manager.js";
import { h } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";
import { createColorPicker } from "./color-picker.js";
import { confirmDialog, openModalDialog } from "./dialog-base.js";
import { openColorDialog } from "./group-dialogs.js";

const VIEW_NAME_KEYS = { all: "viewNameAll", opened: "viewNameOpened", new: "viewNameNew", done: "viewNameDone" };
const TILE_SIZES = ["small", "medium", "large"];

// settings: SettingsManager; groups: GroupManager; events: the event bus; announce(text); opener: the gear button;
// extraSections: [{ id, title, build(context) -> Node[] }] from later features (Data, About); confirm / chooseColor: tests replace dialogs.
export function openSettingsDialog({ settings, groups, events, announce = () => {}, opener, extraSections = [], confirm = confirmDialog, chooseColor = openColorDialog, doc = document }) {
    const id = `settings-${Math.random().toString(36).slice(2, 8)}`;
    const defaults = defaultSettings();
    const refreshers = [];                                     // each re-reads one field from the settings
    const closers = [];                                        // run when the dialog closes (sections remove their listeners)

    // ---------------------------------------------------------------- field helpers

    // One labelled row: label, control(s), a hint, an inline error and "Reset to default".
    function row({ key, label, control, hint = null, onReset = null }) {
        const controlId = control.id || `${id}-${key}`;
        control.id = controlId;
        const error = h("p", { class: "field-error", role: "alert", hidden: true, id: `${controlId}-error` });
        const reset = h("button", { type: "button", class: "link-button settings-reset", onclick: async () => { await (onReset ?? (() => settings.reset(key)))(); error.hidden = true; control.removeAttribute("aria-invalid"); refresh(); announce(t("settingsResetDone", [label])); } }, t("settingsReset"));
        control.setAttribute("aria-describedby", [hint ? `${controlId}-hint` : null, `${controlId}-error`].filter(Boolean).join(" "));
        const showError = (errorKey) => {
            error.hidden = errorKey === null;
            error.textContent = errorKey === null ? "" : t(errorKey);
            if (errorKey === null) control.removeAttribute("aria-invalid"); else control.setAttribute("aria-invalid", "true");
        };
        return { element: h("div", { class: "settings-row", dataset: { setting: key } }, h("label", { for: controlId }, label), h("div", { class: "settings-control" }, control, reset), hint ? h("p", { class: "settings-hint", id: `${controlId}-hint` }, hint) : null, error), showError };
    }

    // Commits one value; shows the reason inline when it is refused.
    async function commit(key, value, showError) {
        const result = await settings.set(key, value);
        if (!result.ok) { showError(result.errorKey ?? "settingsInvalidValue"); return false; }
        showError(null);
        announce(t("settingsSaved"));
        return true;
    }

    function selectRow({ key, label, options, hint }) {
        const select = h("select", { class: "settings-select" }, options.map(({ value, text }) => h("option", { value: String(value) }, text)));
        const { element, showError } = row({ key, label, control: select, hint });
        const read = () => String(settings.get(key));
        select.addEventListener("change", () => commit(key, select.value, showError));
        refreshers.push(() => { if (doc.activeElement !== select) select.value = read(); });
        select.value = read();
        return element;
    }

    // A number in other units than the stored one: toStored(shown) / fromStored(stored).
    function numberRow({ key, label, hint, min, max, toStored = (v) => v, fromStored = (v) => v, confirmBefore = null }) {
        const input = h("input", { type: "number", class: "settings-number", min: String(min), max: String(max), step: "1", inputmode: "numeric" });
        const { element, showError } = row({ key, label, control: input, hint });
        const apply = async () => {
            const stored = toStored(Number(input.value));
            if (confirmBefore && !(await confirmBefore(stored))) { input.value = String(fromStored(settings.get(key))); showError(null); return; }
            await commit(key, stored, showError);
        };
        input.addEventListener("change", apply);
        input.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); apply(); } });
        refreshers.push(() => { if (doc.activeElement !== input) input.value = String(fromStored(settings.get(key))); });
        input.value = String(fromStored(settings.get(key)));
        return element;
    }

    // ---------------------------------------------------------------- sections

    const groupOptions = () => groups.normal().map((g) => ({ value: g.id, text: g.name }));

    function general() {
        const defaultGroup = h("select", { class: "settings-select" });
        const fillGroups = () => { defaultGroup.replaceChildren(...groupOptions().map(({ value, text }) => h("option", { value }, text))); defaultGroup.value = settings.get("defaultGroupId") ?? ""; };
        const groupRow = row({ key: "defaultGroupId", label: t("settingsDefaultGroup"), control: defaultGroup });
        defaultGroup.addEventListener("change", () => commit("defaultGroupId", defaultGroup.value, groupRow.showError));
        refreshers.push(() => { if (doc.activeElement !== defaultGroup) fillGroups(); });
        fillGroups();

        const colorHost = h("div", { class: "settings-color" });
        const picker = createColorPicker({ host: colorHost, idPrefix: `${id}-defcolor`, onChange: async (color) => { await settings.set("defaultColor", color); announce(t("settingsSaved")); } });
        picker.setColor(settings.get("defaultColor"));
        colorHost.id = `${id}-defaultColor`;
        const colorRow = row({ key: "defaultColor", label: t("settingsDefaultColor"), control: colorHost, onReset: async () => { await settings.reset("defaultColor"); } });
        refreshers.push(() => picker.setColor(settings.get("defaultColor")));

        return [
            selectRow({ key: "defaultView", label: t("settingsDefaultView"), options: [{ value: "list", text: t("settingsViewList") }, { value: "tiles", text: t("settingsViewTiles") }] }),
            groupRow.element,
            selectRow({ key: "defaultPriority", label: t("settingsDefaultPriority"), options: PRIORITY_LIST.map((p) => ({ value: p, text: t(`priority${p}`) })) }),
            colorRow.element,
            selectRow({ key: "newTodoState", label: t("settingsNewState"), options: [{ value: "new", text: t("stateNew") }, { value: "opened", text: t("stateOpened") }] })
        ];
    }

    const editorSection = () => [numberRow({ key: "autosaveDebounceMs", label: t("settingsAutosave"), hint: t("settingsAutosaveHint"), min: 5, max: 3600, toStored: (s) => Math.round(s * 1000), fromStored: (ms) => Math.round(ms / 1000) })];

    // Lowering the limit below the number of stored steps drops the oldest ones: ask first.
    const undoSection = () => [numberRow({
        key: "undoLevels", label: t("settingsUndoLevels"), hint: t("settingsUndoHint"), min: 1, max: 200,
        confirmBefore: async (levels) => {
            if (!Number.isInteger(levels) || levels < 1 || levels > 200) return true;           // an invalid value is refused by the setting itself
            const drop = settings.undoStepsToDrop(levels);
            return drop === 0 || confirm({ title: t("settingsUndoTrimTitle"), message: tPlural("undoTrimConfirm", drop, [String(drop)]), confirmLabel: t("settingsUndoTrimConfirm"), destructive: true });
        }
    })];

    function viewsSection() {
        return VIEW_KEYS.map((key) => {
            const defaultName = t(VIEW_NAME_KEYS[key]);
            const name = h("input", { type: "text", class: "settings-text", maxlength: "64" });
            const color = h("button", { type: "button", class: "settings-view-color", onclick: (event) => chooseColor({ title: t("sidebarColorTitle", [settings.getVirtualView(key).name]), color: settings.getVirtualView(key).color, opener: event.currentTarget, onChange: (c) => { settings.setVirtualView(key, { color: c }); } }) }, t("sidebarMenuColor"));
            const swatch = h("span", { class: "settings-swatch", "aria-hidden": "true" });
            const { element, showError } = row({ key: `view-${key}`, label: defaultName, control: name, onReset: () => settings.resetVirtualView(key) });
            element.querySelector(".settings-control").append(swatch, color);
            name.setAttribute("aria-label", t("settingsViewNameOf", [defaultName]));
            const paint = () => { if (doc.activeElement !== name) name.value = settings.getVirtualView(key).name; swatch.style.backgroundColor = settings.getVirtualView(key).color ?? ""; swatch.hidden = settings.getVirtualView(key).color === null; };
            const apply = async () => {
                const result = await settings.setVirtualView(key, { name: name.value });
                if (!result.ok) { showError(result.errorKey ?? "settingsInvalidValue"); return; }
                showError(null);
                announce(t("settingsSaved"));
            };
            name.addEventListener("change", apply);
            name.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); apply(); } });
            refreshers.push(paint);
            paint();
            return element;
        });
    }

    function appearanceSection() {
        const tile = h("select", { class: "settings-select" }, TILE_SIZES.map((size) => h("option", { value: size }, t(`settingsTile${size[0].toUpperCase()}${size.slice(1)}`))));
        const tileRow = row({ key: "tileSize", label: t("settingsTileSize"), control: tile, onReset: async () => { settings.setUiState({ tileSize: "medium" }); events.emit(EVENTS.LAYOUT_CHANGED, { key: null }); } });
        tile.addEventListener("change", () => { settings.setUiState({ tileSize: tile.value }); events.emit(EVENTS.LAYOUT_CHANGED, { key: null }); announce(t("settingsSaved")); });
        refreshers.push(() => { tile.value = settings.getUiState().tileSize ?? "medium"; });
        tile.value = settings.getUiState().tileSize ?? "medium";
        return [
            selectRow({ key: "theme", label: t("settingsTheme"), options: [{ value: "system", text: t("settingsThemeSystem") }, { value: "light", text: t("settingsThemeLight") }, { value: "dark", text: t("settingsThemeDark") }] }),
            tileRow.element
        ];
    }

    const sections = [
        { id: "general", title: t("settingsSectionGeneral"), build: general },
        { id: "editor", title: t("settingsSectionEditor"), build: editorSection },
        { id: "undo", title: t("settingsSectionUndo"), build: undoSection },
        { id: "views", title: t("settingsSectionViews"), build: viewsSection },
        { id: "appearance", title: t("settingsSectionAppearance"), build: appearanceSection },
        ...extraSections
    ];

    function refresh() { for (const fn of refreshers) fn(); }

    // ---------------------------------------------------------------- dialog

    const body = h("div", { class: "settings-body" }, sections.map((section) => h("section", { class: "settings-section", dataset: { section: section.id }, "aria-labelledby": `${id}-${section.id}` },
        h("h3", { id: `${id}-${section.id}` }, section.title), section.build({ settings, groups, events, announce, refresh, dialogId: id, onClose: (fn) => closers.push(fn) }))));

    let handle;
    const resetAll = h("button", { type: "button", class: "settings-reset-all", onclick: async () => {
        const sure = await confirm({ title: t("settingsResetAllTitle"), message: t("settingsResetAllMessage"), confirmLabel: t("settingsResetAllConfirm"), destructive: true, opener: resetAll });
        if (!sure) return;
        await settings.resetAll();
        refresh();
        announce(t("settingsResetAllDone"));
    } }, t("settingsResetAll"));
    const close = h("button", { type: "button", class: "primary", onclick: () => handle.close() }, t("dialogClose"));
    handle = openModalDialog({
        labelledBy: `${id}-title`, opener, className: "settings-dialog",
        content: [h("h2", { id: `${id}-title` }, t("settingsTitle")), body, h("div", { class: "dialog-actions" }, resetAll, close)]
    });

    // Changes made in other tabs, and groups that appear or go away, update the open fields.
    const offs = [EVENTS.SETTINGS_CHANGED, EVENTS.STORAGE_SYNCED, EVENTS.GROUP_CREATED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED, EVENTS.UNDO_PERFORMED].map((name) => events.on(name, refresh));
    handle.closed.then(() => { for (const off of offs) off(); for (const fn of closers.splice(0)) fn(); });
    return { element: handle.element, close: handle.close, closed: handle.closed, refresh };
}
