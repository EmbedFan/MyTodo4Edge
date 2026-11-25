// Contrast helpers (WCAG 2.x). Pure functions, no DOM access, so they can be unit tested anywhere.

export const MIN_TEXT_CONTRAST = 4.5;
export const MIN_BACKGROUND_CONTRAST = 1.5;

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export function isHexColor(value) {
    return typeof value === "string" && HEX_COLOR.test(value);
}

function parseHex(hex) {
    if (!isHexColor(hex)) throw new TypeError(`Not a #RRGGBB color: ${String(hex)}`);
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function channel(value) {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex) {
    const [r, g, b] = parseHex(hex);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(hexA, hexB) {
    const a = relativeLuminance(hexA);
    const b = relativeLuminance(hexB);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export const LIGHT_TEXT = "#ffffff";
export const DARK_TEXT = "#000000";

// Picks the text color (light or dark) that reads better on the background.
// Pure black and white are used because with them the better one always reaches 4.58:1 or more
// (softer text colors leave mid-tone backgrounds below 4.5:1).
export function textColorFor(backgroundHex) {
    return contrastRatio(backgroundHex, DARK_TEXT) >= contrastRatio(backgroundHex, LIGHT_TEXT)
        ? DARK_TEXT
        : LIGHT_TEXT;
}

// Number for the color picker's "Contrast 7.2:1" label (rounded down, never flatters).
export function formatContrast(ratio) {
    return (Math.floor(ratio * 10) / 10).toFixed(1);
}

// True when a color is so close to the page background that it blends in (below 1.5:1).
export function blendsIntoBackground(colorHex, pageBackgroundHex) {
    return contrastRatio(colorHex, pageBackgroundHex) < MIN_BACKGROUND_CONTRAST;
}

// Everything the UI needs about a user-chosen background color.
export function describeColor(colorHex, pageBackgroundHex) {
    const textColor = textColorFor(colorHex);
    const ratio = contrastRatio(colorHex, textColor);
    return {
        textColor,
        ratio,
        meetsText: ratio >= MIN_TEXT_CONTRAST,
        blendsIntoPage: blendsIntoBackground(colorHex, pageBackgroundHex)
    };
}
