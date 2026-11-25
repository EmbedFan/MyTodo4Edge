// The address of the page carries the place the user is at (feature 4.10): `#view=group:<id>&item=<id>`. A reload or a bookmark returns
// there. The hash is UNTRUSTED text: it is parsed strictly, and its ids are checked against the data before anything uses them.
import { parseViewKey, groupViewKey } from "./views.js";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_HASH_LENGTH = 300;

// view: a view key or null; item: an item id or null. The colon of a view key stays readable.
export function buildHash(view, item) {
    const parts = [];
    if (view) parts.push(`view=${encodeURIComponent(view).replace(/%3A/gi, ":")}`);
    if (item) parts.push(`item=${encodeURIComponent(item)}`);
    return parts.length > 0 ? `#${parts.join("&")}` : "";
}

// Anything that is not well formed gives null for that part. Never throws.
export function parseHash(hash) {
    const result = { view: null, item: null };
    const text = String(hash ?? "").replace(/^#/, "");
    if (text === "" || text.length > MAX_HASH_LENGTH) return result;
    let params;
    try { params = new URLSearchParams(text); } catch { return result; }
    const view = params.get("view");
    const item = params.get("item");
    const parsed = view === null ? null : parseViewKey(view);
    if (parsed !== null && (parsed.type === "virtual" || ID.test(parsed.id))) result.view = view;
    if (item !== null && ID.test(item)) result.item = item;
    return result;
}

// Checks a parsed place against the data: an unknown item is dropped; an unknown view is replaced by the group of the item (if there is one)
// or dropped. Returns { view, item } with null for what does not exist.
export function resolveLocation({ view, item }, { groups, todos }) {
    const known = item !== null && Object.hasOwn(todos, item) ? item : null;
    let resolved = null;
    if (view !== null) {
        const parsed = parseViewKey(view);
        if (parsed?.type === "virtual" || (parsed?.type === "group" && Object.hasOwn(groups, parsed.id))) resolved = view;
    }
    if (resolved === null && known !== null && Object.hasOwn(groups, todos[known].groupId)) resolved = groupViewKey(todos[known].groupId);
    return { view: resolved, item: known };
}
