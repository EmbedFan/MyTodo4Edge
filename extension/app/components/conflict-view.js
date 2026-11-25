// The Compare view of an edit conflict (feature 2.10): my unsaved version beside the version saved in the other tab,
// field by field. A field that differs is marked with the word "differs" (not by color alone) and gets a Mine / Theirs choice
// (Mine is the default); [Apply] resolves with the chosen value of every field, or null when the user cancelled.
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { deepEqual } from "../utils/object-utils.js";
import { openModalDialog } from "./dialog-base.js";

// The editable fields a conflict is about, in the order of the editor.
export const COMPARE_FIELDS = Object.freeze(["title", "state", "priority", "color", "comments", "urls"]);

const LABELS = { title: "editorTitleLabel", state: "editorStateLabel", priority: "editorPriorityLabel", color: "colorSectionTitle", comments: "editorCommentsLabel", urls: "urlSectionTitle" };

// Compares by what the user sees: two URL lists are the same when their addresses and labels are, whatever the entry ids.
const comparable = (field, value) => (field === "urls" ? value.map(({ url, label }) => [url, label]) : value);
export const fieldDiffers = (field, mine, theirs) => !deepEqual(comparable(field, mine[field]), comparable(field, theirs[field]));
export const differingFields = (mine, theirs) => COMPARE_FIELDS.filter((field) => fieldDiffers(field, mine, theirs));

// The text of one field for the view: always text, never markup.
export function displayValue(field, value) {
    switch (field) {
        case "state": return t(`state${value[0].toUpperCase()}${value.slice(1)}`);
        case "priority": return t(`priority${value}`);
        case "color": return value === null ? t("colorDefault") : value;
        case "urls": return value.length === 0 ? t("compareNone") : value.map((entry) => (entry.label ? `${entry.label} — ${entry.url}` : entry.url)).join("\n");
        default: return value === "" ? t("compareNone") : value;
    }
}

// mine / theirs: { title, state, priority, color, comments, urls }. Resolves the merged fields object or null.
export async function openCompareDialog({ mine, theirs, opener }) {
    const id = `compare-${Math.random().toString(36).slice(2, 8)}`;
    const choices = {};
    const rows = COMPARE_FIELDS.map((field) => {
        const differs = fieldDiffers(field, mine, theirs);
        const cell = (side, value) => h("td", { class: "compare-value" }, h("pre", {}, displayValue(field, value)));
        const radio = (side, label) => {
            const input = h("input", { type: "radio", name: `${id}-${field}`, value: side, id: `${id}-${field}-${side}`, checked: side === "mine" });
            input.addEventListener("change", () => { choices[field] = side; });
            return h("label", { for: input.id, class: "compare-choice" }, input, label);
        };
        choices[field] = "mine";
        return h("tr", { class: differs ? "compare-diff" : "", dataset: { field, differs: String(differs) } },
            h("th", { scope: "row" }, t(LABELS[field]), differs ? h("span", { class: "compare-flag" }, ` (${t("compareDiffers")})`) : null),
            cell("mine", mine[field]), cell("theirs", theirs[field]),
            h("td", { class: "compare-pick" }, differs ? h("span", { role: "radiogroup", "aria-label": t(LABELS[field]) }, radio("mine", t("compareMine")), radio("theirs", t("compareTheirs"))) : t("compareSame")));
    });

    let handle;
    const cancel = h("button", { type: "button", onclick: () => handle.close(null) }, t("dialogCancel"));
    const apply = h("button", { type: "button", class: "primary", onclick: () => {
        handle.close(Object.fromEntries(COMPARE_FIELDS.map((field) => [field, structuredClone(choices[field] === "theirs" ? theirs[field] : mine[field])])));
    } }, t("compareApply"));
    handle = openModalDialog({
        labelledBy: `${id}-title`, opener, className: "compare-dialog",
        content: [
            h("h2", { id: `${id}-title` }, t("compareTitle")),
            h("table", { class: "compare-table" },
                h("thead", {}, h("tr", {}, h("th", {}, t("compareField")), h("th", {}, t("compareMine")), h("th", {}, t("compareTheirs")), h("th", {}, t("compareUse")))),
                h("tbody", {}, rows)),
            h("div", { class: "dialog-actions" }, cancel, apply)
        ]
    });
    return (await handle.closed) ?? null;
}
