// The 12 preset colors of the color picker (feature 2.4): 6 pastel, 6 stronger. The text color on each is chosen
// automatically (utils of core/theme.js), so every preset is readable in both themes. Names are message keys
// (a swatch needs a text name for screen readers); the hex values are the only colors that ever reach CSS from here.
export const PRESET_COLORS = Object.freeze([
    { id: "softRed", nameKey: "colorSoftRed", hex: "#f8d7da" },
    { id: "softOrange", nameKey: "colorSoftOrange", hex: "#fde7c8" },
    { id: "softYellow", nameKey: "colorSoftYellow", hex: "#fff3b0" },
    { id: "softGreen", nameKey: "colorSoftGreen", hex: "#d4edda" },
    { id: "softBlue", nameKey: "colorSoftBlue", hex: "#cfeaf4" },
    { id: "softPurple", nameKey: "colorSoftPurple", hex: "#e8d5f2" },
    { id: "red", nameKey: "colorRed", hex: "#d64545" },
    { id: "orange", nameKey: "colorOrange", hex: "#e8912d" },
    { id: "yellow", nameKey: "colorYellow", hex: "#e6c619" },
    { id: "green", nameKey: "colorGreen", hex: "#3fa35b" },
    { id: "blue", nameKey: "colorBlue", hex: "#3b82c4" },
    { id: "purple", nameKey: "colorPurple", hex: "#8e5bc0" }
]);

// The preset with this color (any letter case), or null for a custom color or the default.
export function presetFor(color) {
    if (typeof color !== "string") return null;
    const lower = color.toLowerCase();
    return PRESET_COLORS.find((preset) => preset.hex === lower) ?? null;
}

// What the hex field accepts while the user types: "#abc" is not valid yet, "#aabbcc" is. Returns the stored form
// ("#RRGGBB", as typed) or null when it is not valid. A missing "#" is added so a pasted "aabbcc" works.
export function parseHexInput(text) {
    const trimmed = String(text ?? "").trim();
    const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    return /^#[0-9A-Fa-f]{6}$/.test(withHash) ? withHash : null;
}
