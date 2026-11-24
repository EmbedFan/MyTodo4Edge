// The one place where the text-matching rule exists. Search, group-name uniqueness and
// import group matching all use normalizeText and nothing else.

// Unicode NFD, drop combining marks, lower-case in the browser locale, trim, collapse whitespace.
export function normalizeText(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/\p{M}+/gu, "")
        .toLocaleLowerCase()
        .trim()
        .replace(/\s+/gu, " ");
}

// True when the normalized text starts with the normalized query,
// or, with wordStart, when any word of it does. Linear in the length of the text.
export function matchesPrefix(text, query, { wordStart = true } = {}) {
    const q = normalizeText(query);
    if (q === "") return true;
    const t = normalizeText(text);
    if (!wordStart) return t.startsWith(q);
    for (let i = 0; i < t.length;) {
        if (t.startsWith(q, i)) return true;
        const space = t.indexOf(" ", i);
        if (space === -1) break;
        i = space + 1;
    }
    return false;
}

// Cuts text to at most max characters, ending with an ellipsis when it was cut
// (the result is exactly max characters long). Counts code points, not UTF-16 units.
export function truncateWithEllipsis(value, max) {
    const chars = Array.from(String(value ?? ""));
    if (chars.length <= max) return chars.join("");
    return chars.slice(0, Math.max(0, max - 1)).join("") + "…";
}
