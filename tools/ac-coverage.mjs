// Development-only: checks the acceptance criteria of plan section 23 against the tests and the manual checklist (features 7.4 / AC-73).
//  - every criterion AC-01..AC-94 is in the table of section 23 with a test tag;
//  - a criterion tagged [todo-tests] / [relationship-tests] / [storage-tests] is named in at least one suite of extension/tests/suites/;
//  - a criterion tagged [manual] is named in a section of extension/tests/manual-checklist.md (AC-73), and that section has
//    a results table.
// Usage: node tools/ac-coverage.mjs      Prints the gaps; exit code 1 when there are any. Writes tools/ac-coverage-result.json.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const plan = readFileSync(join(root, "AIPrompt", "my-todo-list-system-plan.md"), "utf8");
const suitesDir = join(root, "extension", "tests", "suites");
const suites = readdirSync(suitesDir).filter((f) => f.endsWith(".js")).map((f) => ({ name: f, text: readFileSync(join(suitesDir, f), "utf8") }));
const checklist = readFileSync(join(root, "extension", "tests", "manual-checklist.md"), "utf8");

// the table of section 23: | AC-01 | Name | Expected ... [tags] |
const criteria = [];
for (const line of plan.split(/\r?\n/)) {
    const m = line.match(/^\| (AC-\d{2}) \| ([^|]+) \| (.*) \|\s*$/);
    if (!m) continue;
    const tags = [...m[3].matchAll(/\[([^\]]+)\]\s*\.?\s*$/g)].flatMap((x) => x[1].split(",").map((s) => s.trim()));
    criteria.push({ id: m[1], name: m[2].trim(), tags });
}

// the sections of the checklist: "## title" up to the next "## "
const sections = checklist.split(/^## /m).slice(1).map((block) => ({ title: block.split(/\r?\n/, 1)[0], body: block }));
const idPattern = (id) => new RegExp(`${id}(?!\\d)`);
// in the checklist a criterion counts only when a section names it in a bold line ("**AC-nn** - ..."), not in running text
const headerPattern = (id) => new RegExp(`^\\*\\*[^\\n]*${id}(?!\\d)`, "m");

const gaps = { missingInTable: [], noTag: [], noTest: [], noChecklist: [], noResultsTable: [] };
const rows = [];
const last = Math.max(94, ...criteria.map((c) => Number(c.id.slice(3))));
for (let n = 1; n <= last; n++) {
    const id = `AC-${String(n).padStart(2, "0")}`;
    const ac = criteria.find((c) => c.id === id);
    if (!ac) { gaps.missingInTable.push(id); continue; }
    const automated = ac.tags.filter((t) => ["todo-tests", "relationship-tests", "storage-tests"].includes(t));
    const manual = ac.tags.some((t) => t === "manual" || t === "manual, fixture" || t.startsWith("manual"));
    if (automated.length === 0 && !manual) gaps.noTag.push(id);
    const suitesNaming = suites.filter((s) => idPattern(id).test(s.text)).map((s) => s.name);
    if (automated.length > 0 && suitesNaming.length === 0) gaps.noTest.push(`${id} (${automated.join(", ")})`);
    const sectionsNaming = sections.filter((s) => headerPattern(id).test(s.body));
    if (manual && sectionsNaming.length === 0) gaps.noChecklist.push(id);
    if (manual && sectionsNaming.length > 0 && !sectionsNaming.some((s) => /\| Last run \| Result \| Tester \|/.test(s.body))) gaps.noResultsTable.push(id);
    rows.push({ id, name: ac.name, tags: ac.tags, suites: suitesNaming, checklistSections: sectionsNaming.map((s) => s.title) });
}

const manualCount = rows.filter((r) => r.tags.some((t) => t.startsWith("manual"))).length;
console.log(`${criteria.length} criteria in section 23; ${rows.length} checked (AC-01..AC-${String(last).padStart(2, "0")}); ${manualCount} with a manual part; ${sections.length} checklist sections.`);
for (const [key, list] of Object.entries(gaps)) console.log(`${key.padEnd(16)} ${list.length === 0 ? "none" : list.join(", ")}`);
writeFileSync(join(import.meta.dirname, "ac-coverage-result.json"), JSON.stringify({ checkedAt: new Date().toISOString(), gaps, rows }, null, 2));
process.exit(Object.values(gaps).every((l) => l.length === 0) ? 0 : 1);
