// Color picker (feature 2.4): the Default swatch, 12 presets, a validated hex field, a Custom... button (native color input)
// and a "Use default color" button, with the live contrast result under it. Reused for groups and views in Phase 3.
// Colors reach CSS only as validated "#RRGGBB" values; the value null means "follow the theme".
import { PRESET_COLORS, parseHexInput, presetFor } from "../core/palette.js";
import { describeColor, formatContrast, textColorFor } from "../core/theme.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

// host: element to fill; onChange(color): called with null or "#RRGGBB" after an accepted pick;
// pageBackground(): the page background as "#RRGGBB" for the "blends in" warning (default: read from the page).
export function createColorPicker({ host, onChange = () => {}, pageBackground = readPageBackground, idPrefix = "color" }) {
    let value = null;

    const swatches = [];
    const group = h("div", { class: "color-swatches", role: "radiogroup", "aria-label": t("colorSectionTitle") });
    const addSwatch = (color, name) => {
        const button = h("button", {
            type: "button", class: "color-swatch", role: "radio", "aria-checked": "false", "aria-label": name, title: name,
            dataset: { color: color ?? "default" },
            onclick: () => choose(color)
        });
        if (color !== null) { button.style.backgroundColor = color; button.style.color = textColorFor(color); } else button.classList.add("color-swatch-default");
        swatches.push({ color, button });
        group.append(button);
    };
    addSwatch(null, t("colorDefault"));
    for (const preset of PRESET_COLORS) addSwatch(preset.hex, t(preset.nameKey));

    // Arrow keys move through the swatches like a radio group; only the checked one is in the Tab order.
    group.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        const index = swatches.findIndex((s) => s.button === document.activeElement);
        const next = swatches[(Math.max(index, 0) + step + swatches.length) % swatches.length];
        next.button.focus();
        choose(next.color);
    });

    const hexId = `${idPrefix}-hex`;
    const hexInput = h("input", { type: "text", id: hexId, class: "color-hex", maxlength: "7", autocomplete: "off", spellcheck: "false", "aria-label": t("colorHexLabel"), placeholder: "#RRGGBB" });
    const hexError = h("p", { class: "field-error", role: "alert", hidden: true });
    hexInput.addEventListener("input", () => {
        const text = hexInput.value.trim();
        if (text === "") { hexInput.removeAttribute("aria-invalid"); hexError.hidden = true; return; }
        const parsed = parseHexInput(text);
        // While typing, "#a" is merely unfinished; the error shows only when the field cannot become valid any more or loses focus.
        if (parsed !== null) { hexInput.removeAttribute("aria-invalid"); hexError.hidden = true; choose(parsed, { fromHex: true }); } else hexInput.setAttribute("aria-invalid", "true");
    });
    hexInput.addEventListener("blur", () => {
        if (hexInput.value.trim() !== "" && parseHexInput(hexInput.value) === null) { hexError.textContent = t("colorHexInvalid"); hexError.hidden = false; }
    });
    hexInput.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); hexInput.dispatchEvent(new Event("blur")); } });

    const native = h("input", { type: "color", class: "color-native", tabindex: "-1", "aria-hidden": "true" });
    native.addEventListener("input", () => choose(native.value));
    const custom = h("button", { type: "button", class: "color-custom", onclick: () => { native.value = value ?? "#ffffff"; (native.showPicker ?? native.click).call(native); } }, t("colorCustom"));
    const useDefault = h("button", { type: "button", class: "color-use-default", onclick: () => choose(null) }, t("colorUseDefault"));
    const result = h("p", { class: "color-result", role: "status", "aria-live": "polite" });

    host.append(group, h("div", { class: "color-controls" }, hexInput, custom, native, useDefault), hexError, result);

    function choose(color, { fromHex = false } = {}) {
        set(color, { fromHex });
        onChange(color);
    }

    function set(color, { fromHex = false } = {}) {
        value = color;
        const preset = color === null ? null : presetFor(color);
        const isChecked = (swatchColor) => (swatchColor === null ? color === null : preset !== null && swatchColor === preset.hex);
        // A custom color checks no swatch; then the Default swatch stays the one stop in the Tab order.
        const tabStop = swatches.find((s) => isChecked(s.color)) ?? swatches[0];
        for (const { color: swatchColor, button } of swatches) {
            const checked = isChecked(swatchColor);
            button.setAttribute("aria-checked", String(checked));
            button.tabIndex = button === tabStop.button ? 0 : -1;
            button.textContent = checked ? "✓" : "";
        }
        if (!fromHex) { hexInput.value = color ?? ""; hexInput.removeAttribute("aria-invalid"); hexError.hidden = true; }
        showResult();
    }

    function showResult() {
        if (value === null) { result.textContent = t("colorFollowsTheme"); result.dataset.level = "info"; return; }
        const info = describeColor(value, pageBackground());
        const parts = [t(info.meetsText ? "colorContrastOk" : "colorContrastLow", [formatContrast(info.ratio)])];
        // The presets are offered on purpose (the soft ones are meant to be subtle); only a custom color gets the "blends in" warning.
        const blends = info.blendsIntoPage && presetFor(value) === null;
        if (blends) parts.push(t("colorBlends"));
        result.textContent = parts.join(" ");
        result.dataset.level = info.meetsText && !blends ? "ok" : "warn";
    }

    set(null);
    return {
        // Shows the color of the selected item without reporting a change.
        setColor(color) { set(color ?? null); },
        getColor: () => value,
        refreshContrast: showResult
    };
}

// The page background as #RRGGBB, for the contrast warning. Falls back to white when it cannot be read.
export function readPageBackground() {
    try {
        const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(document.body).backgroundColor);
        if (match) return `#${[1, 2, 3].map((i) => Number(match[i]).toString(16).padStart(2, "0")).join("")}`;
    } catch { /* no DOM */ }
    return "#ffffff";
}
