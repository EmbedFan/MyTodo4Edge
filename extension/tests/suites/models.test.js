// Models (models/) and field validation (utils/validation.js).
import { assert, suite, test } from "../lib/harness.js";
import { createGroup, validateGroup } from "../../app/models/group-model.js";
import { createTodo, createUrlEntry, validateTodo } from "../../app/models/todo-model.js";
import {
    buildTitle, cleanGroupName, generateGroupName, isAllowedUrl, isValidColor, normalizeUrlInput, renumber,
    repairTitle, sortOrderAtEnd, sortOrderBetween, validateGroupName, validateTitle
} from "../../app/utils/validation.js";

const len = (s) => Array.from(s).length;


suite("Models and validation");

test("colors", () => {
    for (const ok of [null, "#000000", "#FFF3CD", "#abcdef"]) assert.equal(isValidColor(ok), true, String(ok));
    for (const bad of [undefined, "", "#fff", "#GGGGGG", "red", "#12345678", "#123456 ", "url(x)", 5, "#12345;"]) assert.equal(isValidColor(bad), false, String(bad));
});

test("titles (AC-74)", () => {
    assert.equal(validateTitle("x").ok, true);
    assert.equal(validateTitle("").errorKey, "titleEmpty");
    assert.equal(validateTitle("   ").errorKey, "titleEmpty");
    assert.equal(validateTitle(5).errorKey, "titleEmpty");
    assert.equal(validateTitle("a".repeat(1024)).ok, true);
    assert.equal(validateTitle("a".repeat(1025)).errorKey, "titleTooLong");
    assert.equal(validateTitle("😀".repeat(1024)).ok, true);                        // counted in characters, not UTF-16 units
    const full = "a".repeat(1024);
    assert.equal(buildTitle(full), full);                                            // untouched, stays 1024
    assert.equal(len(buildTitle(full, { suffix: " (copy)" })), 1024);               // cut in the original part
    assert.ok(buildTitle(full, { suffix: " (copy)" }).endsWith("\u2026 (copy)"));
    assert.equal(len(buildTitle(full, { prefix: "Copy of " })), 1024);
    assert.equal(len(repairTitle("b".repeat(5000))), 1024);
    assert.ok(repairTitle("b".repeat(5000)).endsWith("\u2026"));
    assert.equal(repairTitle(full), full);
    assert.equal(repairTitle(""), "New TODO");
    assert.equal(repairTitle(undefined), "New TODO");
});

test("URLs", () => {
    const ok = (input, expected) => { const r = normalizeUrlInput(input); assert.equal(r.ok, true, `${input}: ${r.errorKey}`); assert.equal(r.url, expected, input); };
    const no = (input, key) => { const r = normalizeUrlInput(input); assert.equal(r.ok, false, `${input} should be refused`); assert.equal(r.errorKey, key, input); };
    ok("example.com", "https://example.com");
    ok("  example.com/path?q=1  ", "https://example.com/path?q=1");
    ok("http://example.com", "http://example.com");
    ok("HTTPS://Example.com/A", "HTTPS://Example.com/A");
    ok("localhost:3000/x", "https://localhost:3000/x");
    ok("192.168.0.1:8080", "https://192.168.0.1:8080");
    ok("//example.com/x", "https://example.com/x");
    ok("file:///C:/docs/a.txt", "file:///C:/docs/a.txt");
    ok("C:\\docs\\a.txt", "file:///C:/docs/a.txt");
    ok("c:/docs/my file#1.txt", "file:///c:/docs/my%20file%231.txt");
    ok("\\\\server\\share\\dir\\a b.txt", "file://server/share/dir/a%20b.txt");
    no("javascript:alert(1)", "urlNotAllowed");
    no("  JaVaScRiPt:alert(1)", "urlNotAllowed");
    no("data:text/html,<b>x</b>", "urlNotAllowed");
    no("vbscript:msgbox(1)", "urlNotAllowed");
    no("ftp://example.com/x", "urlNotAllowed");
    no("mailto:a@b.hu", "urlNotAllowed");
    no("blob:https://example.com/1", "urlNotAllowed");
    no("", "urlEmpty");
    no("   ", "urlEmpty");
    no(null, "urlEmpty");
    no("https://", "urlInvalid");
    no("http://exa mple.com", "urlInvalid");
    no("https://exa\nmple.com", "urlInvalid");
    assert.equal(isAllowedUrl("https://example.com"), true);
    assert.equal(isAllowedUrl("file:///C:/x"), true);
    assert.equal(isAllowedUrl("example.com"), false);          // stored values are never scheme-less
    assert.equal(isAllowedUrl("javascript:alert(1)"), false);
    assert.equal(isAllowedUrl(""), false);
});

test("group names", () => {
    const groups = [{ id: "g1", name: "Projects" }, { id: "g2", name: "Árvíz" }];
    assert.equal(cleanGroupName("  a   b \t c "), "a b c");
    assert.deepEqual(validateGroupName("  New   one "), { ok: true, value: "New one" });
    assert.equal(validateGroupName("   ").errorKey, "groupNameEmpty");
    assert.equal(validateGroupName("x".repeat(65)).errorKey, "groupNameTooLong");
    assert.equal(validateGroupName("x".repeat(64)).ok, true);
    assert.equal(validateGroupName("PROJECTS", groups).errorKey, "groupNameTaken");
    assert.equal(validateGroupName("arviz", groups).errorKey, "groupNameTaken");    // ignores case and accents
    assert.equal(validateGroupName("Projects", groups, "g1").ok, true);             // renaming a group to itself
    assert.equal(generateGroupName([]), "New group 1");
    assert.equal(generateGroupName([{ name: "New group 1" }, { name: "New group 3" }]), "New group 2");
    assert.equal(generateGroupName([{ name: "NEW GROUP 1" }, { name: "new group 2" }]), "New group 3");
});

test("sortOrder", () => {
    assert.equal(sortOrderAtEnd([]), 1024);
    assert.equal(sortOrderAtEnd([{ sortOrder: 1024 }, { sortOrder: 5000 }]), 6024);
    assert.equal(sortOrderBetween(1024, 2048), 1536);
    assert.equal(sortOrderBetween(1024, 1026), 1025);
    assert.equal(sortOrderBetween(1024, 1025), null);       // no gap: renumber
    assert.equal(sortOrderBetween(7, 7), null);
    assert.equal(sortOrderBetween(null, 2048), 1024);
    assert.equal(sortOrderBetween(2048, null), 3072);
    assert.equal(sortOrderBetween(null, null), 1024);
    assert.deepEqual([...renumber(["a", "b", "c"])], [["a", 1024], ["b", 2048], ["c", 3072]]);
});

test("TODO model (the example object of plan 3.4 is valid)", () => {
    const example = {
        id: "3f1c0a52-8d4e-4b7a-9c61-2e5d7a1b0001", title: "Implement TODO editor",
        createdAt: "2026-11-17T10:00:00Z", modifiedAt: "2026-11-17T11:30:00Z", doneAt: null,
        closedByParentId: null, stateBeforeClose: null, comments: "Create the editor panel.", priority: 3, color: "#FFF3CD",
        urls: [{ id: "9b2e6d10-41aa-4c3f-8e07-5a6c1d2f0002", label: "Documentation", url: "https://example.com" }],
        linkedItemIds: ["3f1c0a52-8d4e-4b7a-9c61-2e5d7a1b0002", "3f1c0a52-8d4e-4b7a-9c61-2e5d7a1b0003"],
        parentId: null, groupId: "7a0d9e33-5b18-4f2c-a4d6-0c8e3b9f0001", state: "opened", sortOrder: 1024
    };
    assert.deepEqual(validateTodo(example), []);
    const mutate = (patch) => validateTodo({ ...example, ...patch }).map((p) => p.field + (p.code === "invalid" ? "" : `:${p.code}`));
    assert.deepEqual(mutate({ id: "x" }), ["id"]);
    assert.deepEqual(mutate({ title: "" }), ["title"]);
    assert.deepEqual(mutate({ title: "a".repeat(1025) }), ["title"]);
    assert.deepEqual(mutate({ priority: 5 }), ["priority"]);
    assert.deepEqual(mutate({ priority: "3" }), ["priority"]);
    assert.deepEqual(mutate({ state: "waiting" }), ["state"]);
    assert.deepEqual(mutate({ color: "red" }), ["color"]);
    assert.deepEqual(mutate({ color: null }), []);
    assert.deepEqual(mutate({ comments: null }), ["comments"]);
    assert.deepEqual(mutate({ createdAt: "yesterday" }), ["createdAt"]);
    assert.deepEqual(mutate({ modifiedAt: "2026-02-30T10:00:00Z" }), ["modifiedAt"]);
    assert.deepEqual(mutate({ sortOrder: 1.5 }), ["sortOrder"]);
    assert.deepEqual(mutate({ urls: [{ id: example.urls[0].id, label: "", url: "javascript:alert(1)" }] }), ["urls[0]"]);
    assert.deepEqual(mutate({ urls: "x" }), ["urls"]);
    assert.deepEqual(mutate({ linkedItemIds: [example.id] }), ["linkedItemIds:selfLink"]);
    assert.deepEqual(mutate({ linkedItemIds: [example.linkedItemIds[0], example.linkedItemIds[0]] }), ["linkedItemIds:duplicate"]);
    assert.deepEqual(mutate({ linkedItemIds: ["nope"] }), ["linkedItemIds:badId"]);
    assert.deepEqual(mutate({ parentId: example.id }), ["parentId:selfParent"]);
    assert.deepEqual(mutate({ state: "done" }), ["doneAt:mismatch"]);
    assert.deepEqual(mutate({ doneAt: "2026-11-17T12:00:00Z" }), ["doneAt:mismatch"]);
    assert.deepEqual(mutate({ state: "done", doneAt: "2026-11-17T12:00:00Z" }), []);
    assert.deepEqual(mutate({ stateBeforeClose: "done" }), ["stateBeforeClose"]);
    assert.deepEqual(validateTodo(null), [{ field: "todo", code: "notObject" }]);
    assert.deepEqual(validateTodo([]), [{ field: "todo", code: "notObject" }]);

    const created = createTodo({ groupId: example.groupId, sortOrder: 1024 });
    assert.deepEqual(validateTodo(created), []);
    assert.equal(created.title, "New TODO");
    assert.equal(created.state, "new");
    assert.deepEqual(created.linkedItemIds, []);
    assert.equal(created.createdAt, created.modifiedAt);
    assert.equal(createTodo({ groupId: example.groupId, state: "done" }).doneAt !== null, true);
    assert.deepEqual(validateTodo(createTodo({ groupId: example.groupId, state: "done" })), []);
    assert.deepEqual(validateTodo({ ...created, urls: [createUrlEntry({ url: "https://example.com" })] }), []);
    assert.notEqual(createTodo({ groupId: example.groupId }).id, createTodo({ groupId: example.groupId }).id);
});

test("group model", () => {
    const group = createGroup({ name: "Inbox", sortOrder: 1024 });
    assert.deepEqual(validateGroup(group), []);
    assert.deepEqual(validateGroup({ ...group, name: "  " }).map((p) => p.field), ["name"]);
    assert.deepEqual(validateGroup({ ...group, color: "blue" }).map((p) => p.field), ["color"]);
    assert.deepEqual(validateGroup({ ...group, id: "x", sortOrder: "1" }).map((p) => p.field), ["id", "sortOrder"]);
    assert.deepEqual(validateGroup(null), [{ field: "group", code: "notObject" }]);
});
