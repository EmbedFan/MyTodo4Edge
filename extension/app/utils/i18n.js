// Thin wrapper around chrome.i18n. Every user-visible text comes from _locales/<lang>/messages.json.
//   t(key)                     one message; optional substitutions: t(key, [3, name])
//   tPlural(base, count)       picks <base>One or <base>Other with Intl.PluralRules
// Numbers and dates use the browser locale.

let provider = (key, substitutions) => {
    // chrome.i18n.getMessage returns "" for a missing key.
    return globalThis.chrome?.i18n?.getMessage?.(key, substitutions) ?? "";
};

// Tests (and pages outside an extension) can replace the message source.
export function setMessageProvider(fn) {
    provider = fn;
}

export function getLocale() {
    return globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || "en";
}

export function t(key, substitutions) {
    const text = provider(key, substitutions);
    return text === "" ? `[${key}]` : text;
}

export function tPlural(baseKey, count, substitutions = [count]) {
    const form = new Intl.PluralRules(getLocale()).select(count) === "one" ? "One" : "Other";
    return t(`${baseKey}${form}`, substitutions.map(String));
}

export function formatNumber(value) {
    return new Intl.NumberFormat(getLocale()).format(value);
}

// Fills elements marked data-i18n (text), data-i18n-placeholder and data-i18n-aria-label.
export function translateDocument(root = document) {
    for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
    for (const el of root.querySelectorAll("[data-i18n-placeholder]")) el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder));
    for (const el of root.querySelectorAll("[data-i18n-aria-label]")) el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel));
    for (const el of root.querySelectorAll("[data-i18n-title]")) el.setAttribute("title", t(el.dataset.i18nTitle));
}
