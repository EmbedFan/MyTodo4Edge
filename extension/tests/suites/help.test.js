// Runtime documents (FEAT-0001): the example TODO lists, adding them, the Help launcher (button and F1), and the user guide / help page
// built from docs/USERGUIDE.md. AC-95 (guide and help page agree), AC-96 (help opens from the application), AC-97 (examples are valid
// data and are only ever added). Node: data, manager, launcher, generated files. Edge: the help page widget and the real button.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { TodoManager } from "../../app/managers/todo-manager.js";
import { UndoManager } from "../../app/managers/undo-manager.js";
import { ExampleManager } from "../../app/managers/example-manager.js";
import { ImportExportManager } from "../../app/managers/import-export-manager.js";
import { describeExample, EXAMPLE_GROUP_PREFIX, HELP_EXAMPLES, instantiateExample } from "../../app/core/help-examples.js";
import { findProblems } from "../../app/core/relationship-rules.js";
import { SHORTCUT_GROUPS } from "../../app/core/shortcuts.js";
import { bindHelp, HELP_URL } from "../../app/components/help-launcher.js";
import { createGroup } from "../../app/models/group-model.js";
import { validateTodo } from "../../app/models/todo-model.js";
import { validateGroup } from "../../app/models/group-model.js";
import { t } from "../../app/utils/i18n.js";
import { validateGroupName } from "../../app/utils/validation.js";

suite("Help");

const NOW = "2026-11-26T10:00:00.000Z";

async function openStorage({ seed = true } = {}) {
    let tick = 0;
    const now = () => new Date(Date.parse(NOW) + 1000 * tick++).toISOString();
    const events = createEventBus();
    const storage = new StorageManager(new MemoryStorageAdapter(), { events, now });
    await storage.load();
    const settings = new SettingsManager(storage, { events });
    const inbox = createGroup({ name: "Inbox", sortOrder: 1024 });
    if (seed) await storage.transaction((tx) => { tx.putGroup(inbox); tx.setSetting("defaultGroupId", inbox.id); tx.setSchemaVersion(1); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, settings, { events, now });
    const examples = new ExampleManager(storage, { events, now });
    const undo = new UndoManager(storage, { events });
    return { storage, settings, todos, examples, undo, inbox, events, now };
}

// ---------------------------------------------------------------- the example sets as data

test("AC-97: every example set is valid data: valid items and groups, no relationship problem, names with the Example prefix, depth at most 10", () => {
    assert.equal(HELP_EXAMPLES.length, 5);
    for (const example of HELP_EXAMPLES) {
        const made = instantiateExample(example, { existingGroups: [], now: NOW });
        assert.ok(made.groups.length >= 1 && made.todos.length >= 4, `${example.id} has content`);
        for (const group of made.groups) {
            assert.deepEqual(validateGroup(group), [], `${example.id}: group ${group.name}`);
            assert.ok(group.name.startsWith(EXAMPLE_GROUP_PREFIX), `${example.id}: "${group.name}" starts with "${EXAMPLE_GROUP_PREFIX}"`);
        }
        assert.equal(validateGroupName(made.groups[0].name, made.groups.slice(1)).ok, true);
        const byId = Object.fromEntries(made.todos.map((todo) => [todo.id, todo]));
        for (const todo of made.todos) {
            assert.deepEqual(validateTodo(todo), [], `${example.id}: ${todo.title}`);
            let depth = 1;
            for (let parent = todo.parentId; parent !== null; parent = byId[parent].parentId) { depth++; assert.equal(byId[parent].groupId, todo.groupId, "a subitem is in the group of its parent"); }
            assert.ok(depth <= 10, `${example.id}: ${todo.title} is ${depth} levels deep`);
            for (const other of todo.linkedItemIds) assert.ok(byId[other].linkedItemIds.includes(todo.id), "links are on both sides");
            if (todo.state === "done" && made.todos.some((kid) => kid.parentId === todo.id)) {
                assert.ok(made.todos.filter((kid) => kid.parentId === todo.id).every((kid) => kid.state === "done"), "a Done parent has only Done subitems");
            }
        }
        assert.deepEqual(findProblems(byId), [], `${example.id}: the integrity check finds nothing`);
        const counts = describeExample(example);
        assert.deepEqual([counts.groups, counts.items, counts.subitems], [made.groups.length, made.todos.length, made.todos.filter((x) => x.parentId !== null).length]);
        assert.equal(counts.links, made.todos.reduce((n, x) => n + x.linkedItemIds.length, 0) / 2);
        assert.ok(!t(example.title).startsWith("[") && !t(example.summary).startsWith("["), "title and summary are in messages.json");
    }
});

test("AC-97: every set passes the import check without a single repair (the same sanitizer a backup file goes through)", async () => {
    const { storage, events } = await openStorage();
    const importer = new ImportExportManager(storage, { events });
    for (const example of HELP_EXAMPLES) {
        const made = instantiateExample(example, { existingGroups: [], now: NOW });
        const file = { schemaVersion: 1, appVersion: "1.0.0", exportedAt: NOW, todos: Object.fromEntries(made.todos.map((x) => [x.id, x])), groups: Object.fromEntries(made.groups.map((g) => [g.id, g])), settings: {} };
        const result = importer.prepareImport(JSON.stringify(file));
        assert.equal(result.ok, true, example.id);
        assert.deepEqual(result.prepared.report, [], `${example.id}: nothing had to be repaired`);
    }
});

test("making a set twice gives different ids; a taken group name gets (2), (3); the new groups go to the end of the sidebar", () => {
    const example = HELP_EXAMPLES.find((e) => e.id === "weekly");
    const first = instantiateExample(example, { existingGroups: [createGroup({ name: "Inbox", sortOrder: 5120 })], now: NOW });
    const second = instantiateExample(example, { existingGroups: [createGroup({ name: "Inbox", sortOrder: 5120 }), ...first.groups], now: NOW });
    assert.deepEqual(first.groups.map((g) => g.sortOrder), [6144, 7168]);
    assert.deepEqual(second.groups.map((g) => g.name), ["Example – Work week (2)", "Example – Home (2)"]);
    const ids = new Set([...first.todos, ...second.todos, ...first.groups, ...second.groups].map((x) => x.id));
    assert.equal(ids.size, first.todos.length + second.todos.length + 4, "all ids are new");
    assert.ok(instantiateExample(example, { existingGroups: [createGroup({ name: "EXAMPLE – work week", sortOrder: 1024 })], now: NOW }).groups[0].name.endsWith("(2)"), "names are compared ignoring case");
});

// ---------------------------------------------------------------- adding

test("AC-97: adding an example only adds: existing items and groups stay exactly as they were; the preview numbers are right", async () => {
    const { storage, todos, examples } = await openStorage();
    await todos.create({ title: "Mine" });
    const before = structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() });
    const listed = examples.list().find((e) => e.id === "project");
    assert.deepEqual(listed.counts, { groups: 1, items: 6, subitems: 4, links: 1, maxDepth: 3 });
    const result = await examples.add("project");
    assert.deepEqual([result.ok, result.groups, result.items], [true, ["Example – Website project"], 6]);
    for (const [id, todo] of Object.entries(before.todos)) assert.deepEqual(storage.getAllTodos()[id], todo, "an existing item is untouched");
    for (const [id, group] of Object.entries(before.groups)) assert.deepEqual(storage.getGroups()[id], group, "an existing group is untouched");
    assert.equal(Object.keys(storage.getAllTodos()).length, 1 + 6);
    assert.equal(Object.keys(storage.getGroups()).length, 2);
    const again = await examples.add("project");
    assert.deepEqual(again.groups, ["Example – Website project (2)"]);
    assert.deepEqual(findProblems(storage.getAllTodos()), []);
});

test("AC-97: adding an example is one undo step that takes everything back; before the first start or for an unknown set nothing is written", async () => {
    const { storage, todos, examples, undo } = await openStorage();
    await todos.create({ title: "Mine" });
    const before = structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() });
    await examples.add("checklist");
    assert.ok(Object.keys(storage.getAllTodos()).length > 5);
    assert.equal(undo.list()[0].label, "Add the example “Release checklist”", "the history names the step");
    await undo.undo();
    assert.deepEqual(structuredClone({ todos: storage.getAllTodos(), groups: storage.getGroups() }), before, "one Undo restores the data from before");

    assert.deepEqual(await examples.add("nope"), { ok: false, reason: "unknown" });
    const empty = await openStorage({ seed: false });
    assert.equal(empty.examples.isReady(), false);
    assert.deepEqual(await empty.examples.add("project"), { ok: false, reason: "notReady" });
    assert.deepEqual(Object.keys(empty.storage.getAllTodos()), []);
});

// ---------------------------------------------------------------- opening the help

test("AC-96: F1 and the Help button open the help page; F1 with Ctrl, Alt or Shift does not; the browser's own help is suppressed", () => {
    const doc = new EventTarget();
    const button = new EventTarget();
    const opened = [];
    const unbind = bindHelp({ button, doc, open: (url) => opened.push(url) });
    const key = (init) => Object.assign(new Event("keydown", { cancelable: true }), init);
    const f1 = key({ key: "F1" });
    doc.dispatchEvent(f1);
    assert.equal(f1.defaultPrevented, true);
    doc.dispatchEvent(key({ key: "F1", ctrlKey: true }));
    doc.dispatchEvent(key({ key: "F1", shiftKey: true }));
    doc.dispatchEvent(key({ key: "F2" }));
    assert.deepEqual(opened, [HELP_URL]);
    button.dispatchEvent(new Event("click"));
    assert.deepEqual(opened, [HELP_URL, HELP_URL]);
    unbind();
    doc.dispatchEvent(key({ key: "F1" }));
    button.dispatchEvent(new Event("click"));
    assert.equal(opened.length, 2, "after unbinding nothing opens");
});

test("AC-96: F1 is in the shortcuts cheat sheet", () => {
    const general = SHORTCUT_GROUPS.find((g) => g.title === "shortcutsGroupGeneral");
    assert.ok(general.rows.some((row) => row.keys.join("+") === "F1" && t(row.action) === "Open the Help page"));
});

// ---------------------------------------------------------------- the guide and the help page (files)

if (isBrowser) {
    test.skip("the generated guide and help page", "reads docs/ and tools/ from disk; runs in Node (node extension/tests/run-node.mjs)");
} else {
    const { readFileSync } = await import("node:fs");
    const read = (relative) => readFileSync(new URL(`../../../${relative}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const { buildAll, convert } = await import("../../../tools/build-docs.mjs");
    const headingsOf = (html) => [...html.matchAll(/<h([1-4]) id="([^"]+)">(.*?)<\/h\1>/g)].map((m) => ({ level: Number(m[1]), id: m[2], text: m[3].replace(/<[^>]+>/g, "").replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">") }));

    test("AC-95: docs/USERGUIDE.html and the help page are exactly what tools/build-docs.mjs makes from docs/USERGUIDE.md (run: node tools/build-docs.mjs)", () => {
        const built = buildAll(read("docs/USERGUIDE.md"));
        const guide = read("docs/USERGUIDE.html");
        const help = read("extension/app/help.html");
        assert.equal(guide, Object.values(built).find((v) => typeof v === "string" && v.includes("<style>")), "docs/USERGUIDE.html is up to date");
        assert.equal(help, Object.values(built).find((v) => typeof v === "string" && v.includes('src="help.js"')), "extension/app/help.html is up to date");
    });

    test("AC-95: the Markdown, the HTML guide and the help page have the same headings, in the same order, with the same anchors", () => {
        const md = convert(read("docs/USERGUIDE.md")).headings.map(({ level, text, id }) => ({ level, text, id }));
        assert.ok(md.length > 30, "the guide has its sections");
        assert.deepEqual(headingsOf(read("docs/USERGUIDE.html")), md);
        assert.deepEqual(headingsOf(read("extension/app/help.html")), md);
        const ids = md.map((h) => h.id);
        assert.equal(new Set(ids).size, ids.length, "anchors are unique");
        for (const page of ["docs/USERGUIDE.html", "extension/app/help.html"]) for (const [, anchor] of read(page).matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(anchor) || anchor === "guide", `${page}: #${anchor} exists`);
    });

    test("AC-95: the guide and the help page load nothing from the internet and contain no inline script; the help page has the example place and its script", () => {
        const guide = read("docs/USERGUIDE.html");
        const help = read("extension/app/help.html");
        for (const [name, html] of [["guide", guide], ["help", help]]) {
            assert.ok(!/(?:src|href)\s*=\s*"https?:/i.test(html), `${name}: no remote src or href`);
            assert.ok(!/url\(\s*["']?https?:/i.test(html) && !/@import/.test(html), `${name}: no remote CSS`);
            assert.ok(!/\son[a-z]+\s*=/i.test(html), `${name}: no inline event handlers`);
            assert.ok(!/<(iframe|object|embed|img|link rel="stylesheet" href="https?)/i.test(html), `${name}: no embedded content from elsewhere`);
        }
        assert.ok(!/<script/i.test(guide), "the HTML guide has no script at all");
        assert.deepEqual([...help.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]), ['<script type="module" src="help.js">'], "the help page has only its own module script");
        assert.ok(help.includes('id="help-examples"') && help.includes('href="index.html"'));
        const messages = JSON.parse(read("extension/_locales/en/messages.json"));
        for (const [, key] of help.matchAll(/data-i18n(?:-aria-label)?="(\w+)"/g)) assert.ok(messages[key], `help.html: message ${key} exists`);
    });

    test("AC-95: the guide says everything the cheat sheet says: every shortcut text and every example set appears in the guide", () => {
        const md = read("docs/USERGUIDE.md").replaceAll("`", "");          // keys are set as code in the guide
        for (const group of SHORTCUT_GROUPS) {
            assert.ok(md.includes(`### ${t(group.title)}`), `the guide has the heading "${t(group.title)}"`);
            for (const row of group.rows) assert.ok(md.includes(t(row.action)), `the guide has "${t(row.action)}"`);
        }
        for (const example of HELP_EXAMPLES) assert.ok(md.includes(`| ${t(example.title)} |`), `the guide lists the example "${t(example.title)}"`);
        assert.ok(md.includes("Add this example to my TODOs") && md.includes(t("helpExampleAdd")));
    });

    test("AC-96: the header has a Help button with a name, and the About section links to the help page", () => {
        const index = read("extension/app/index.html");
        assert.ok(/<button[^>]*id="help"[^>]*data-i18n-aria-label="headerHelp"/.test(index));
        assert.ok(read("extension/app/components/about-section.js").includes('href: "help.html"'));
        assert.ok(read("extension/app/main.js").includes("bindHelp({ button: document.getElementById(\"help\") })"));
    });
}

// ---------------------------------------------------------------- the help page widget (Edge)

if (!isBrowser) {
    test.skip("the example widget of the help page and the real Help button", "needs a DOM; runs on the test pages in Edge");
} else {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    test("the widget lists the five sets with their numbers; Add works, announces the result and leaves existing data alone; a button names its set", async () => {
        const { renderExamples } = await import("../../app/help.js");
        const { storage, todos, examples } = await openStorage();
        await todos.create({ title: "Mine" });
        const host = document.createElement("div");
        document.body.append(host);
        try {
            const { status } = renderExamples(host, examples);
            const articles = [...host.querySelectorAll("article.help-example")];
            assert.equal(articles.length, 5);
            assert.equal(articles[1].querySelector("h4").textContent, "Website project");
            assert.equal(articles[1].querySelector(".help-example-counts").textContent, "1 group, 6 items, 4 subitems, 1 link between items");
            const button = articles[1].querySelector("button");
            assert.equal(button.getAttribute("aria-label"), "Add this example to my TODOs: Website project");
            assert.equal(status.getAttribute("role"), "status");
            button.click();
            await sleep(60);
            assert.equal(status.textContent, "Added “Example – Website project” with 6 items. Open My TODO List to see it; Undo there takes it back.");
            assert.equal(Object.keys(storage.getAllTodos()).length, 7);
            assert.equal(button.disabled, false);
        } finally { host.remove(); }
    });

    test("before the application has started once, Add explains what to do and writes nothing", async () => {
        const { renderExamples } = await import("../../app/help.js");
        const { storage, examples } = await openStorage({ seed: false });
        const host = document.createElement("div");
        document.body.append(host);
        try {
            const { status } = renderExamples(host, examples);
            host.querySelector("button").click();
            await sleep(40);
            assert.equal(status.textContent, "Open My TODO List once first, so that your data exists, and then add the example.");
            assert.deepEqual(Object.keys(storage.getAllTodos()), []);
        } finally { host.remove(); }
    });

    test("AC-96: the real Help button and F1 call open with the help page; typing F1 in a text field works too", () => {
        const button = document.createElement("button");
        const input = document.createElement("input");
        document.body.append(button, input);
        const opened = [];
        const unbind = bindHelp({ button, open: (url) => opened.push(url) });
        try {
            button.click();
            input.focus();
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "F1", bubbles: true, cancelable: true }));
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "F1", ctrlKey: true, bubbles: true, cancelable: true }));
            assert.deepEqual(opened, ["help.html", "help.html"]);
        } finally { unbind(); button.remove(); input.remove(); }
    });
}
