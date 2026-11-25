// The import result (feature 3.10): the sentences of the report (Node and Edge) and the dialog (Edge). AC-35 (the user is told of every repair).
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { buildReportSections, describeReport, describeReportEntry, reportAsText, sectionOfEntry } from "../../app/core/import-report.js";
import { REPAIR_MESSAGE_KEYS } from "../../app/core/integrity-check.js";

suite("Import result");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const lookup = { todoTitle: (id) => ({ [uuid(1)]: "Write report", [uuid(2)]: "Pay <b>rent</b>" })[id] ?? null, groupName: (id) => ({ [uuid(10)]: "Inbox" })[id] ?? null };

test("AC-35: every repair, dropped link and detached item is a plain sentence that names the item and keeps the original text", () => {
    const sentences = describeReport([
        { code: "repairColor", id: uuid(1), kind: "todo", original: "tomato" },
        { code: "repairColor", id: uuid(10), kind: "group", original: "red" },
        { code: "repairTitle", id: uuid(1), original: "x".repeat(300) },
        { code: "repairUrlFixed", id: uuid(1), original: "example.org/a", fixed: "https://example.org/a" },
        { code: "repairUrlRemoved", id: uuid(2), original: "javascript:alert(1)" },
        { code: "danglingLink", id: uuid(1), linkedId: uuid(99) },
        { code: "danglingParent", id: uuid(2) },
        { code: "differentGroupParent", id: uuid(2) },
        { code: "parentCycle", id: uuid(1) },
        { code: "tooDeep", id: uuid(1) },
        { code: "groupMerged", id: uuid(11), into: uuid(10) },
        { code: "unknownGroup", id: uuid(2) },
        { code: "renumbered", count: 12 },
        { code: "invalidSetting", id: "undoLevels" }
    ], lookup);
    assert.deepEqual(sentences, [
        "The color of “Write report” was not valid (“tomato”) and was reset to the default.",
        "The color of the group “Inbox” was not valid (“red”) and was reset to the default.",
        `The title of “Write report” was empty or too long and was fixed. Original: “${"x".repeat(120)}…”`,
        "A link of “Write report” was corrected: “example.org/a” became “https://example.org/a”.",
        "A link of “Pay <b>rent</b>” was not valid and was removed: “javascript:alert(1)”",
        "A link from “Write report” to an item that does not exist was dropped.",
        "“Pay <b>rent</b>” was detached from its parent: the parent is not in the data.",
        "“Pay <b>rent</b>” was detached from its parent: the parent is in another group.",
        "“Write report” was detached from its parent: the parents formed a loop.",
        "“Write report” was detached from its parent: the hierarchy was deeper than 10 levels.",
        "A group of the file was merged into your group “Inbox” (same name).",
        "“Pay <b>rent</b>” belonged to a group that is not in the file and was put in the default group.",
        "The order of 12 items was renumbered because positions clashed.",
        "The setting “undoLevels” in the file was not valid and was ignored."
    ]);
});

test("an item that is no longer there is named '(an item)'; the integrity check's repairs use their own plain words; unknown codes still say something", () => {
    assert.equal(describeReportEntry({ code: "danglingLink", id: uuid(77) }, lookup), "A link from “(an item)” to an item that does not exist was dropped.");
    for (const [code, key] of Object.entries(REPAIR_MESSAGE_KEYS)) {
        const sentence = describeReportEntry({ code, id: uuid(1) }, lookup);
        assert.ok(sentence.length > 0 && !sentence.startsWith("["), `${code} -> ${sentence}`);
    }
    assert.equal(describeReportEntry({ code: "somethingNew" }, lookup), "A repair was made (somethingNew).");
});

test("every code the import can produce has a sentence (no missing message)", () => {
    const codes = ["repairColor", "repairTitle", "repairUrlFixed", "repairUrlRemoved", "repairGroupName", "groupMerged", "unknownGroup", "danglingLink", "selfLink", "duplicateLink", "oneSidedLink",
        "danglingParent", "differentGroupParent", "selfParent", "parentCycle", "tooDeep", "renumbered", "invalidSetting", "noGroup", "groupNameDuplicate", "defaultGroup", "staleMarker", "doneAtMismatch"];
    for (const code of codes) {
        const sentence = describeReportEntry({ code, id: uuid(1), into: uuid(10), original: "o", fixed: "f", count: 3 }, lookup);
        assert.ok(sentence && !sentence.includes("[import") && !sentence.includes("[repair"), `${code}: ${sentence}`);
    }
});

test("AC-51 / 7.1: the report is sorted into sections; Added and Overwritten list titles; empty sections are left out", () => {
    const outcome = {
        counts: { added: 1, overwritten: 1, removed: 0, groupsAdded: 0, groupsMerged: 1 },
        items: { added: [uuid(1)], overwritten: [uuid(2)] },
        report: [
            { code: "repairColor", id: uuid(1), kind: "todo", original: "tomato" },
            { code: "danglingLink", id: uuid(1) }, { code: "selfLink", id: uuid(2) },
            { code: "parentCycle", id: uuid(2) }, { code: "groupMerged", id: uuid(11), into: uuid(10) },
            { code: "oneSidedLink", id: uuid(1) }
        ]
    };
    const sections = buildReportSections(outcome, lookup);
    assert.deepEqual(sections.map((s) => s.key), ["added", "overwritten", "repaired", "linksDropped", "detached", "merged"]);
    const by = Object.fromEntries(sections.map((s) => [s.key, s.lines]));
    assert.deepEqual(by.added, ["Write report"]);
    assert.deepEqual(by.overwritten, ["Pay <b>rent</b>"]);
    assert.equal(by.repaired.length, 2, "a color repair and a link made two-sided");
    assert.equal(by.linksDropped.length, 2);
    assert.equal(by.detached.length, 1);
    assert.equal(by.merged.length, 1);
    assert.deepEqual(buildReportSections({ counts: outcome.counts, report: [] }, lookup), [], "an outcome without items or entries has no sections");
    assert.equal(sectionOfEntry({ code: "somethingNew" }), "repaired");
});

test("AC-51 / 7.1: the text of the report has the counts, every section with its count, and nothing is cut", () => {
    const report = Array.from({ length: 400 }, () => ({ code: "danglingLink", id: uuid(1) }));
    const text = reportAsText({ counts: { added: 0, overwritten: 0, removed: 0, groupsAdded: 0, groupsMerged: 0 }, items: { added: [], overwritten: [] }, report }, lookup);
    assert.ok(text.startsWith("Import finished\n0 new, 0 overwritten, 0 removed\n"));
    assert.ok(text.includes("Links dropped (400)"));
    assert.equal(text.split("\n").filter((l) => l.startsWith("- ")).length, 400);
    const clean = reportAsText({ counts: { added: 2, overwritten: 0, removed: 0, groupsAdded: 0, groupsMerged: 0 }, items: { added: [uuid(1)], overwritten: [] }, report: [] }, lookup);
    assert.ok(clean.includes("Nothing needed to be repaired.") && clean.includes("Added (1)\n- Write report"));
});

if (!isBrowser) {
    test.skip("the result dialog", "needs a DOM; runs on the test pages in Edge");
} else {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    test("AC-35 / 3.10: the dialog shows the counts, the repairs as a list and [Restore] and [Close]; Restore puts the data back", async () => {
        const { createEventBus } = await import("../../app/core/event-bus.js");
        const { StorageManager } = await import("../../app/managers/storage-manager.js");
        const { SettingsManager } = await import("../../app/managers/settings-manager.js");
        const { TodoManager } = await import("../../app/managers/todo-manager.js");
        const { GroupManager } = await import("../../app/managers/group-manager.js");
        const { ImportExportManager } = await import("../../app/managers/import-export-manager.js");
        const { createRestoreFlow } = await import("../../app/components/restore-flow.js");
        const { openImportResultDialog } = await import("../../app/components/import-result-dialog.js");
        const { createGroup } = await import("../../app/models/group-model.js");
        const { createTodo } = await import("../../app/models/todo-model.js");

        const events = createEventBus();
        const storage = new StorageManager(new MemoryStorageAdapter(), { events });
        await storage.load();
        const settings = new SettingsManager(storage, { events });
        const inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
        await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
        const todos = new TodoManager(storage, settings, { events });
        const groups = new GroupManager(storage, { events });
        const manager = new ImportExportManager(storage, { events });
        await todos.create({ title: "Mine" });
        const before = structuredClone(storage.getAllTodos());

        const T = "2026-11-20T10:00:00.000Z";
        const bad = createTodo({ groupId: inbox.id, title: "Fixed title", sortOrder: 1024, color: "tomato" }, { id: uuid(1), now: T });
        bad.linkedItemIds = [uuid(404)];
        bad.urls = [{ id: uuid(60), label: "", url: "example.org" }];
        const prepared = manager.prepareImport(JSON.stringify({ schemaVersion: 1, appVersion: "1.0.0", exportedAt: T, todos: { [uuid(1)]: bad }, groups: { [inbox.id]: inbox }, settings: {} })).prepared;
        const outcome = await manager.applyImport(prepared, { mode: "replace" });
        assert.equal(outcome.ok, true);

        const restoreFlow = createRestoreFlow({ manager, editor: { flushForOperation: async () => true }, notifier: { announce() {}, toast() {} }, confirm: async () => true });
        const opener = document.createElement("button");
        document.body.append(opener);
        const closed = openImportResultDialog({ outcome, todos, groups, restoreFlow, opener });
        await sleep(30);
        try {
            const d = document.querySelector("dialog[open]");
            assert.equal(d.getAttribute("aria-modal"), "true");
            assert.equal(d.querySelector("h2").textContent, "Import finished");
            assert.equal(d.querySelector(".import-preview").textContent, "1 new, 0 overwritten, 1 removed");
            const listOf = (key) => [...d.querySelectorAll(`details[data-section="${key}"] li`)].map((li) => li.textContent);
            assert.deepEqual(listOf("added"), ["Fixed title"]);
            assert.deepEqual(new Set(listOf("repaired")), new Set([
                "A link of “Fixed title” was corrected: “example.org” became “https://example.org”.",
                "The color of “Fixed title” was not valid (“tomato”) and was reset to the default."
            ]));
            assert.deepEqual(listOf("linksDropped"), ["A link from “Fixed title” to an item that does not exist was dropped."]);
            assert.equal(d.querySelector('details[data-section="added"]').open, false, "the long list of titles starts collapsed");
            assert.equal(d.querySelector('details[data-section="repaired"]').open, true);
            assert.equal(d.querySelector('details[data-section="repaired"] summary').textContent, "Repaired (2)");
            assert.equal(d.querySelector(".import-notes").getAttribute("tabindex"), "0", "the list can be scrolled with the keyboard");
            assert.ok(d.querySelector(".import-result-restore"), "the Restore button of 3.9");

            d.querySelector(".import-result-restore").click();
            await sleep(120);
            assert.deepEqual(structuredClone(storage.getAllTodos()), before, "Restore returned the data to how it was before the import");
            await closed;
            assert.equal(document.querySelector("dialog[open]"), null, "the dialog closes after a restore");
        } finally { opener.remove(); document.querySelectorAll("dialog").forEach((x) => x.remove()); }
    });

    test("AC-51 / 7.1: [Copy report] and [Save as text file] hand over the whole text and announce it", async () => {
        const { openImportResultDialog } = await import("../../app/components/import-result-dialog.js");
        const outcome = { ok: true, counts: { added: 1, overwritten: 0, removed: 0, groupsAdded: 0, groupsMerged: 0 }, items: { added: [uuid(1)], overwritten: [] }, report: [{ code: "danglingLink", id: uuid(1) }] };
        const titles = new Map([[uuid(1), { title: "Write report" }]]);
        const copied = [], saved = [], said = [];
        const closed = openImportResultDialog({
            outcome, todos: titles, groups: new Map(), notifier: { announce: (text) => said.push(text) },
            clipboard: { writeText: async (text) => { copied.push(text); } }, download: (name, text, mime) => saved.push({ name, text, mime }), now: () => new Date("2026-11-25T10:00:00Z")
        });
        await sleep(30);
        const d = document.querySelector("dialog[open]");
        d.querySelector(".import-report-copy").click();
        await sleep(20);
        d.querySelector(".import-report-save").click();
        assert.equal(copied.length, 1);
        assert.ok(copied[0].includes("Links dropped (1)\n- A link from “Write report” to an item that does not exist was dropped."));
        assert.equal(saved[0].name, "mytodo-import-report-2026-11-25.txt");
        assert.equal(saved[0].text, copied[0]);
        assert.deepEqual(said, ["Import report copied", "Import report saved as mytodo-import-report-2026-11-25.txt"]);
        [...d.querySelectorAll("button")].find((b) => b.textContent === "Close").click();
        await closed;
    });

    test("a clean import says that nothing needed repair; Close ends the dialog; without a restore flow there is no Restore button", async () => {
        const { openImportResultDialog } = await import("../../app/components/import-result-dialog.js");
        const outcome = { ok: true, counts: { added: 3, overwritten: 1, removed: 0, groupsAdded: 1, groupsMerged: 2 }, report: [] };
        const closed = openImportResultDialog({ outcome, todos: { get: () => null }, groups: { get: () => null } });
        await sleep(30);
        const d = document.querySelector("dialog[open]");
        assert.equal(d.querySelector(".import-preview").textContent, "3 new, 1 overwritten, 0 removed");
        assert.ok(d.textContent.includes("1 groups added, 2 merged into existing groups."));
        assert.ok(d.textContent.includes("Nothing needed to be repaired."));
        assert.equal(d.querySelector(".import-result-restore"), null);
        [...d.querySelectorAll("button")].find((b) => b.textContent === "Close").click();
        await closed;
    });
}
