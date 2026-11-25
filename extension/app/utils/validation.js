// Field rules of plan section 3.5, shared by every manager, the import and the integrity check.
// Functions return plain results; error values are message keys for utils/i18n.js, never text.
import { LIMITS } from "../core/constants.js";
import { t } from "./i18n.js";
import { normalizeText, truncateWithEllipsis } from "./text-utils.js";

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const length = (value) => Array.from(value).length;

// ---------------------------------------------------------------- color

// null (theme default) or #RRGGBB. Anything else is invalid.
export function isValidColor(value) {
    return value === null || (typeof value === "string" && HEX_COLOR.test(value));
}

// ---------------------------------------------------------------- title

// A title is required and 1-1024 characters (whitespace-only counts as empty).
export function validateTitle(title) {
    if (typeof title !== "string" || title.trim() === "") return { ok: false, errorKey: "titleEmpty" };
    if (length(title) > LIMITS.TITLE_MAX) return { ok: false, errorKey: "titleTooLong" };
    return { ok: true, value: title };
}

// The one helper for generated or repaired titles (duplicate, import repair): the prefix and
// suffix stay whole and the original part is cut, ending with an ellipsis, so the total is
// never longer than the limit (and exactly the limit when a cut was needed).
export function buildTitle(original, { prefix = "", suffix = "" } = {}, max = LIMITS.TITLE_MAX) {
    const whole = `${prefix}${original}${suffix}`;
    if (length(whole) <= max) return whole;
    const room = max - length(prefix) - length(suffix);
    if (room < 1) return truncateWithEllipsis(whole, max);
    return `${prefix}${truncateWithEllipsis(original, room)}${suffix}`;
}

// Repairs a stored or imported title: empty becomes the default title, too long is cut.
export function repairTitle(title, defaultTitle = t("todoDefaultTitle")) {
    if (typeof title !== "string" || title.trim() === "") return defaultTitle;
    return buildTitle(title);
}

// ---------------------------------------------------------------- URLs

const DANGEROUS_SCHEME = /^\s*(javascript|data|vbscript)\s*:/i;
const ANY_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const HOST_PORT = /^[^/\\:?#]+:\d+(?:[/?#]|$)/;     // "localhost:3000/x" is a host, not a scheme
const WINDOWS_PATH = /^[A-Za-z]:[\\/]/;
const UNC_PATH = /^\\\\[^\\/]+[\\/]/;

const encodeSegments = (path) => path.split("/").map((s) => encodeURIComponent(s)).join("/");

// Converts C:\docs\a.txt to file:///C:/docs/a.txt and \\server\share\a.txt to file://server/share/a.txt.
function fileUrlFromPath(input) {
    if (WINDOWS_PATH.test(input)) {
        const drive = input.slice(0, 2);
        return `file:///${drive}${encodeSegments(input.slice(2).replaceAll("\\", "/"))}`;
    }
    const parts = input.slice(2).replaceAll("\\", "/").split("/");
    return `file://${parts[0]}/${encodeSegments(parts.slice(1).join("/"))}`;
}

function wellFormed(text) {
    try {
        const url = new URL(text);
        if (url.protocol === "file:") return true;
        // Browsers differ on odd hosts (Edge accepts "exa mple.com" and encodes the space), so the host is checked here too.
        return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "" && !/[\s%<>^|\\]/u.test(url.hostname);
    } catch {
        return false;
    }
}

// True for a stored URL: already complete, an allowed scheme, well formed. No conversion is applied.
export function isAllowedUrl(text) {
    return typeof text === "string" && text !== "" && !CONTROL_CHARS.test(text) && !DANGEROUS_SCHEME.test(text) && wellFormed(text);
}

// Turns user input into a stored URL: { ok: true, url } or { ok: false, errorKey }.
// Scheme-less input gets https://; Windows and UNC paths become file: URLs; only http, https
// and file: are accepted; javascript:, data: and vbscript: are refused.
export function normalizeUrlInput(input) {
    if (typeof input !== "string") return { ok: false, errorKey: "urlEmpty" };
    const text = input.trim();
    if (text === "") return { ok: false, errorKey: "urlEmpty" };
    if (CONTROL_CHARS.test(text)) return { ok: false, errorKey: "urlInvalid" };
    if (DANGEROUS_SCHEME.test(text)) return { ok: false, errorKey: "urlNotAllowed" };

    let candidate;
    if (WINDOWS_PATH.test(text) || UNC_PATH.test(text)) candidate = fileUrlFromPath(text);
    else if (ANY_SCHEME.test(text) && !HOST_PORT.test(text)) candidate = text;
    else candidate = `https://${text.replace(/^\/\//, "")}`;

    const scheme = /^[A-Za-z][A-Za-z0-9+.-]*/.exec(candidate)[0].toLowerCase();
    if (scheme !== "http" && scheme !== "https" && scheme !== "file") return { ok: false, errorKey: "urlNotAllowed" };
    if (!wellFormed(candidate)) return { ok: false, errorKey: "urlInvalid" };
    return { ok: true, url: candidate };
}

// ---------------------------------------------------------------- group names

// Trim and collapse repeated whitespace inside the name.
export function cleanGroupName(name) {
    return String(name ?? "").trim().replace(/\s+/gu, " ");
}

// Required, at most 64 characters, unique ignoring case and accents among `groups`
// (an array of { id, name }); the group with id ignoreId is not compared with itself.
export function validateGroupName(name, groups = [], ignoreId = null) {
    const cleaned = cleanGroupName(name);
    if (cleaned === "") return { ok: false, errorKey: "groupNameEmpty" };
    if (length(cleaned) > LIMITS.GROUP_NAME_MAX) return { ok: false, errorKey: "groupNameTooLong" };
    const key = normalizeText(cleaned);
    if (groups.some((g) => g.id !== ignoreId && normalizeText(g.name) === key)) return { ok: false, errorKey: "groupNameTaken" };
    return { ok: true, value: cleaned };
}

// "New group 1", "New group 2", ... with the lowest number that is not taken.
export function generateGroupName(groups = []) {
    const taken = new Set(groups.map((g) => normalizeText(g.name)));
    for (let n = 1; ; n++) {
        const name = t("groupGeneratedName", [String(n)]);
        if (!taken.has(normalizeText(name))) return name;
    }
}

// ---------------------------------------------------------------- sortOrder

// Gap-based integer positions among siblings (plan 3.5).

// Position for a new item at the end of a sibling list: last + 1024 (the first one gets 1024).
export function sortOrderAtEnd(siblings) {
    const last = siblings.reduce((max, item) => Math.max(max, item.sortOrder), 0);
    return last + LIMITS.SORT_STEP;
}

// Position between two neighbours (either may be null at the ends of the list).
// Returns null when no integer gap is left: the caller then renumbers the list.
export function sortOrderBetween(before, after) {
    if (before === null && after === null) return LIMITS.SORT_STEP;
    if (before === null) return after - LIMITS.SORT_STEP;
    if (after === null) return before + LIMITS.SORT_STEP;
    const middle = Math.floor((before + after) / 2);
    return middle > before && middle < after ? middle : null;
}

// New positions for an ordered list of ids: 1024, 2048, ... as a Map id -> sortOrder.
export function renumber(orderedIds) {
    return new Map(orderedIds.map((id, i) => [id, (i + 1) * LIMITS.SORT_STEP]));
}
