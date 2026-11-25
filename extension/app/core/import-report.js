// The report of an import as plain sentences (feature 3.10; Phase 7 replaces the presentation, not these sentences).
// Entries come from core/import-plan.js and the integrity check: { code, id?, linkedId?, original?, fixed?, into?, count?, ... }.
// Items and groups are named by their current title or name (user text, always shown as text). Never throws.
import { t, tPlural } from "../utils/i18n.js";
import { REPAIR_MESSAGE_KEYS } from "./integrity-check.js";

const SHOWN_ORIGINAL = 120;
const cut = (text) => (Array.from(String(text ?? "")).length > SHOWN_ORIGINAL ? `${Array.from(String(text)).slice(0, SHOWN_ORIGINAL).join("")}…` : String(text ?? ""));

// lookup: { todoTitle(id) -> string | null, groupName(id) -> string | null }.
export function describeReportEntry(entry, lookup) {
    const item = (id) => lookup.todoTitle(id) ?? t("importReportUnknownItem");
    const group = (id) => lookup.groupName(id) ?? t("importReportUnknownGroup");
    switch (entry.code) {
        case "repairColor": return t(entry.kind === "group" ? "importNoteColorGroup" : "importNoteColor", [entry.kind === "group" ? group(entry.id) : item(entry.id), cut(entry.original)]);
        case "repairTitle": return t("importNoteTitle", [item(entry.id), cut(entry.original)]);
        case "repairUrlFixed": return t("importNoteUrlFixed", [item(entry.id), cut(entry.original), cut(entry.fixed)]);
        case "repairUrlRemoved": return t("importNoteUrlRemoved", [item(entry.id), cut(entry.original)]);
        case "repairGroupName": return t("importNoteGroupName", [group(entry.id), cut(entry.original)]);
        case "groupMerged": return t("importNoteGroupMerged", [group(entry.into), group(entry.into)]);
        case "unknownGroup": return t("importNoteUnknownGroup", [item(entry.id)]);
        case "danglingLink": return t("importNoteDanglingLink", [item(entry.id)]);
        case "selfLink": return t("importNoteSelfLink", [item(entry.id)]);
        case "duplicateLink": return t("importNoteDuplicateLink", [item(entry.id)]);
        case "oneSidedLink": return t("importNoteOneSidedLink", [item(entry.id)]);
        case "danglingParent": return t("importNoteDetached", [item(entry.id), t("importReasonMissingParent")]);
        case "differentGroupParent": return t("importNoteDetached", [item(entry.id), t("importReasonOtherGroup")]);
        case "selfParent": return t("importNoteDetached", [item(entry.id), t("importReasonOwnParent")]);
        case "parentCycle": return t("importNoteDetached", [item(entry.id), t("importReasonCycle")]);
        case "tooDeep": return t("importNoteDetached", [item(entry.id), t("importReasonTooDeep")]);
        case "renumbered": return tPlural("importNoteRenumbered", entry.count ?? 0);
        case "invalidSetting": return t("importNoteSetting", [String(entry.id)]);
        default: {
            const key = REPAIR_MESSAGE_KEYS[entry.code];                  // the integrity check's own plain words
            return key ? t(key) : t("importNoteOther", [String(entry.code)]);
        }
    }
}

// All entries as sentences, in the order of the report.
export const describeReport = (report, lookup) => report.map((entry) => describeReportEntry(entry, lookup));
