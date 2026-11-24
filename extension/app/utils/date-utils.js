// Dates are stored as ISO 8601 UTC strings and shown with the browser locale.

export function nowIso() {
    return new Date().toISOString();
}

// True for an ISO 8601 UTC timestamp such as "2026-11-17T10:00:00Z" or "2026-11-17T10:00:00.000Z"
// (the form toISOString() produces) that is a real calendar date and time.
export function isIsoDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 19) === value.slice(0, 19);
}

export function formatDate(iso, locale) {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
}

export function formatDateTime(iso, locale) {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}
