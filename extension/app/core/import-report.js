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

// ---------------------------------------------------------------- the sections of the report (feature 7.1)

const LINK_CODES = new Set(["danglingLink", "selfLink", "duplicateLink"]);
const DETACH_CODES = new Set(["danglingParent", "differentGroupParent", "selfParent", "parentCycle", "tooDeep"]);

// Which section a report entry belongs to: "linksDropped", "detached", "merged" or (everything else) "repaired".
export function sectionOfEntry(entry) {
    if (LINK_CODES.has(entry.code)) return "linksDropped";
    if (DETACH_CODES.has(entry.code)) return "detached";
    if (entry.code === "groupMerged") return "merged";
    return "repaired";
}

// The sections in display order. title: the messages.json key of the heading (takes the count as $1);
// open: whether the section starts expanded (the ones about repairs do, the long lists of titles do not).
export const REPORT_SECTIONS = Object.freeze([
    { key: "added", title: "importSectionAdded", open: false },
    { key: "overwritten", title: "importSectionOverwritten", open: false },
    { key: "repaired", title: "importSectionRepaired", open: true },
    { key: "linksDropped", title: "importSectionLinksDropped", open: true },
    { key: "detached", title: "importSectionDetached", open: true },
    { key: "merged", title: "importSectionMerged", open: true }
]);

// outcome: the result of ImportExportManager.applyImport. Returns the non-empty sections in order:
// [{ key, title, open, lines: string[] }]. Added and Overwritten list the item titles, the others the plain sentences of 3.10.
export function buildReportSections(outcome, lookup) {
    const lines = { added: [], overwritten: [], repaired: [], linksDropped: [], detached: [], merged: [] };
    for (const id of outcome.items?.added ?? []) lines.added.push(lookup.todoTitle(id) ?? t("importReportUnknownItem"));
    for (const id of outcome.items?.overwritten ?? []) lines.overwritten.push(lookup.todoTitle(id) ?? t("importReportUnknownItem"));
    for (const entry of outcome.report ?? []) lines[sectionOfEntry(entry)].push(describeReportEntry(entry, lookup));
    return REPORT_SECTIONS.filter((section) => lines[section.key].length > 0).map((section) => ({ ...section, lines: lines[section.key] }));
}

// The whole report as one plain text (for Copy and "Save as text file"); nothing is cut.
export function reportAsText(outcome, lookup) {
    const { counts } = outcome;
    const out = [t("importResultTitle"), t("importPreview", [String(counts.added), String(counts.overwritten), String(counts.removed)])];
    if (counts.groupsAdded + counts.groupsMerged > 0) out.push(t("importResultGroups", [String(counts.groupsAdded), String(counts.groupsMerged)]));
    const sections = buildReportSections(outcome, lookup);
    if (sections.length === 0 || sections.every((s) => s.key === "added" || s.key === "overwritten")) out.push("", t("importResultNothing"));
    for (const section of sections) out.push("", t(section.title, [String(section.lines.length)]), ...section.lines.map((line) => `- ${line}`));
    return `${out.join("\n")}\n`;
}
