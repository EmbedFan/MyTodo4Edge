// Applies the "theme" setting (feature 3.6): "system" (default) follows prefers-color-scheme; "light" and "dark" force a theme by
// setting data-theme on the root element, which styles/theme.css turns into the matching tokens. Live in every open tab.
import { EVENTS } from "./constants.js";

// root: the <html> element (anything with a `dataset`); theme: "system" | "light" | "dark". Returns the theme that was applied.
export function applyTheme(root, theme) {
    if (theme === "light" || theme === "dark") root.dataset.theme = theme;
    else delete root.dataset.theme;                       // "system" and anything unknown: the system decides
    return root.dataset.theme ?? "system";
}

// Applies the stored theme now and again whenever the setting changes here or in another tab.
export function bindTheme({ settings, events, root = document.documentElement }) {
    const apply = () => applyTheme(root, settings.get("theme"));
    apply();
    return events.on(EVENTS.SETTINGS_CHANGED, (detail) => { if (detail.keys === null || detail.keys.includes("theme")) apply(); });
}
