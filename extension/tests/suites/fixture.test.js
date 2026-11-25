// The 1,000-item fixture generator (AC-41 prerequisite): deterministic, realistic, and valid by the integrity routine.
import { assert, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { describeFixture, fixtureToStored, generateFixture } from "../fixtures/generate-fixture.js";
import { runIntegrityCheck, validateStoredData } from "../../app/core/integrity-check.js";
import { findProblems } from "../../app/core/relationship-rules.js";
import { StorageManager } from "../../app/managers/storage-manager.js";
import { AppController } from "../../app/core/app-controller.js";
import { SettingsManager } from "../../app/managers/settings-manager.js";
import { createEventBus } from "../../app/core/event-bus.js";
import { validateTodo } from "../../app/models/todo-model.js";
import { validateGroup } from "../../app/models/group-model.js";
import { isAllowedUrl } from "../../app/utils/validation.js";
import { normalizeText } from "../../app/utils/text-utils.js";

suite("Fixture");

const fixture = generateFixture({ seed: 1, items: 1000 });
const info = describeFixture(fixture);

test("about 1,000 items with groups, depth 10, links across groups, long comments and many URLs", () => {
    assert.equal(info.items, 1000);
    assert.ok(info.groups >= 8, `${info.groups} groups`);
    assert.equal(info.maxDepth, 10, "the deepest chain reaches the limit and not beyond");
    assert.ok(info.roots > 200 && info.roots < 600, `${info.roots} root items`);
    assert.ok(info.links > 800, `${info.links} links`);
    assert.ok(info.crossGroupLinks > 300, `${info.crossGroupLinks} links across groups`);
    assert.ok(info.urls > 1500 && info.maxUrls >= 16, `${info.urls} urls, at most ${info.maxUrls} on one item`);
    assert.ok(info.longestComment >= 8000 && info.longestComment <= 20000, `longest comment ${info.longestComment}`);
    assert.equal(info.longestTitle, 1024, "one title of exactly 1,024 characters");
    assert.ok(info.cascaded > 0, "Done cascades produced closed children");
    assert.deepEqual(Object.keys(info.states).sort(), ["done", "new", "opened"]);
    assert.deepEqual(Object.keys(info.priorities).sort(), ["0", "1", "2", "3", "4"]);
    assert.ok(info.coloredItems > 300 && info.uncoloredItems > 300, "colors are null and hex");
    assert.ok(info.bytes > 500000, `${info.bytes} bytes of data`);
});

test("every record is valid and the relationship rules find no problem", () => {
    for (const todo of Object.values(fixture.todos)) assert.deepEqual(validateTodo(todo), [], todo.id);
    for (const group of Object.values(fixture.groups)) assert.deepEqual(validateGroup(group), [], group.id);
    assert.deepEqual(findProblems(fixture.todos), []);
    for (const todo of Object.values(fixture.todos)) for (const entry of todo.urls) assert.ok(isAllowedUrl(entry.url), entry.url);
    const names = Object.values(fixture.groups).map((g) => normalizeText(g.name));
    assert.equal(new Set(names).size, names.length, "group names are unique ignoring case and accents");
    // parents and children share their group
    for (const todo of Object.values(fixture.todos)) if (todo.parentId) assert.equal(fixture.todos[todo.parentId].groupId, todo.groupId);
    assert.ok(Object.values(fixture.todos).some((t) => /[áéíóöőúüű]/i.test(t.title)), "Hungarian letters occur in titles");
    assert.ok(Object.values(fixture.todos).some((t) => t.urls.some((u) => u.url.startsWith("file:"))), "file: URLs occur");
});

test("the integrity routine accepts the generated data (no repair, no structural problem)", async () => {
    const stored = fixtureToStored(fixture);
    assert.deepEqual(validateStoredData(stored), { problems: [], total: 0 });
    const adapter = new MemoryStorageAdapter(stored);
    const storage = new StorageManager(adapter, { events: createEventBus() });
    await storage.load();
    const result = await runIntegrityCheck(storage, { force: true });
    assert.deepEqual(result.repairs, [], "nothing needed repairing");
    // and the application starts on it without a repair or a safe-mode screen
    const events = createEventBus();
    const app = new StorageManager(new MemoryStorageAdapter(stored), { events });
    const controller = new AppController({ storage: app, settings: new SettingsManager(app, { events }) });
    const start = await controller.startup();
    assert.equal(start.mode, "ready");
    assert.deepEqual(start.repairs, []);
    assert.equal(Object.keys(app.getAllTodos()).length, 1000);
});

test("deterministic: the same seed gives the same data byte for byte, another seed differs", () => {
    const again = generateFixture({ seed: 1, items: 1000 });
    assert.equal(JSON.stringify(again), JSON.stringify(fixture));
    const other = generateFixture({ seed: 2, items: 1000 });
    assert.notEqual(JSON.stringify(other), JSON.stringify(fixture));
    assert.deepEqual(findProblems(other.todos), []);
    assert.equal(describeFixture(other).items, 1000);
});

test("other sizes work: small, odd and large", () => {
    for (const items of [10, 11, 57, 3000]) {
        const f = generateFixture({ seed: 7, items });
        assert.equal(Object.keys(f.todos).length, items);
        assert.deepEqual(findProblems(f.todos), [], `${items} items`);
        for (const todo of Object.values(f.todos)) assert.deepEqual(validateTodo(todo), []);
    }
    assert.equal(describeFixture(generateFixture({ seed: 3, items: 5 })).items, 5);
});

test("the stored form loads into a test adapter and a StorageManager can change it", async () => {
    const adapter = new MemoryStorageAdapter(fixtureToStored(fixture));
    const storage = new StorageManager(adapter, { events: createEventBus() });
    assert.equal((await storage.load()).empty, false);
    const id = Object.keys(fixture.todos)[500];
    await storage.transaction((tx) => tx.putTodo({ ...tx.getTodo(id), title: "Changed in the fixture" }), { label: "edit" });
    assert.equal(storage.getTodo(id).title, "Changed in the fixture");
    assert.equal(adapter.snapshot().meta.revision, 2);
    assert.equal(storage.getUndoHistory().length, 1);
});
