// Pure helpers for the URL list of an item (feature 2.3). No DOM, no storage.
// Validation and conversion of typed input live in utils/validation.js (normalizeUrlInput); this file builds on it.
import { createUrlEntry } from "../models/todo-model.js";
import { normalizeUrlInput } from "./validation.js";

export const isFileUrl = (url) => typeof url === "string" && url.toLowerCase().startsWith("file:");

// The text shown for an entry: its label, otherwise the host name, or the file name for file: links.
export function urlDisplayLabel(entry) {
    if (entry.label.trim() !== "") return entry.label;
    try {
        const url = new URL(entry.url);
        if (url.protocol === "file:") {
            const name = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
            return name !== "" ? name : url.host || entry.url;
        }
        return url.host || entry.url;
    } catch {
        return entry.url;
    }
}

// The path a file: link stands for, as Windows shows it: file:///C:/docs/a%20b.txt -> C:\docs\a b.txt,
// file://server/share/a.txt -> \\server\share\a.txt. Used by "Copy path".
export function filePathFromUrl(url) {
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname);
    if (parsed.host !== "") return `\\\\${parsed.host}${path.replaceAll("/", "\\")}`;
    return path.replace(/^\/([A-Za-z]:)/, "$1").replaceAll("/", "\\");
}

// ---- list operations: each returns { ok: true, urls, entry } (a new array) or { ok: false, errorKey }. The input list is never changed.

export function addUrl(urls, { url, label = "" }) {
    const checked = normalizeUrlInput(url);
    if (!checked.ok) return checked;
    const entry = createUrlEntry({ url: checked.url, label: label.trim() });
    return { ok: true, urls: [...urls, entry], entry };
}

export function editUrl(urls, id, { url, label }) {
    const index = urls.findIndex((entry) => entry.id === id);
    if (index < 0) return { ok: false, errorKey: "urlNotFound" };
    const next = { ...urls[index] };
    if (url !== undefined) {
        const checked = normalizeUrlInput(url);
        if (!checked.ok) return checked;
        next.url = checked.url;
    }
    if (label !== undefined) next.label = label.trim();
    return { ok: true, urls: urls.map((entry, i) => (i === index ? next : entry)), entry: next };
}

export function removeUrl(urls, id) {
    if (!urls.some((entry) => entry.id === id)) return { ok: false, errorKey: "urlNotFound" };
    return { ok: true, urls: urls.filter((entry) => entry.id !== id) };
}
