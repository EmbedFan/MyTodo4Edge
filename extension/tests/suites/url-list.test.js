// URL list: pure operations (Node and Edge) and the component (Edge only). AC-08, AC-50.
import { assert, isBrowser, MemoryStorageAdapter, suite, test } from "../lib/harness.js";
import { addUrl, editUrl, filePathFromUrl, isFileUrl, removeUrl, urlDisplayLabel } from "../../app/utils/url-utils.js";

suite("URL list");

const entry = (url, label = "") => ({ id: "11111111-1111-4111-8111-111111111111", label, url });

test("AC-08: any number of URLs can be added, the same URL twice, and each gets its own id", () => {
    let urls = [];
    for (let i = 0; i < 60; i++) urls = addUrl(urls, { url: `https://example.com/page/${i % 3}`, label: `L${i}` }).urls;
    assert.equal(urls.length, 60);
    assert.equal(new Set(urls.map((u) => u.id)).size, 60, "unique ids");
    assert.equal(urls[0].url, urls[3].url, "the same URL may appear twice");
    const long = addUrl([], { url: `https://example.com/${"a".repeat(5000)}` });
    assert.equal(long.ok, true, "no length limit");
});

test("AC-08: edit changes label and URL, remove drops one entry, the input list is never changed", () => {
    const first = addUrl([], { url: "example.com", label: "  Docs  " });
    assert.equal(first.entry.url, "https://example.com", "a scheme-less address gets https://");
    assert.equal(first.entry.label, "Docs", "the label is trimmed");
    const second = addUrl(first.urls, { url: "http://localhost:3000/x" });
    const before = structuredClone(second.urls);

    const edited = editUrl(second.urls, first.entry.id, { url: "https://example.org/a", label: "New" });
    assert.deepEqual([edited.ok, edited.entry.url, edited.entry.label, edited.entry.id], [true, "https://example.org/a", "New", first.entry.id]);
    assert.deepEqual(second.urls, before, "the original array is untouched");
    assert.equal(editUrl(second.urls, first.entry.id, { label: "Only label" }).entry.url, "https://example.com", "label only keeps the URL");

    const removed = removeUrl(second.urls, first.entry.id);
    assert.deepEqual(removed.urls.map((u) => u.url), ["http://localhost:3000/x"]);
    assert.deepEqual(removeUrl(second.urls, "nope"), { ok: false, errorKey: "urlNotFound" });
    assert.deepEqual(editUrl(second.urls, "nope", { label: "x" }), { ok: false, errorKey: "urlNotFound" });
});

test("AC-08 / AC-50: javascript:, data: and vbscript: are refused with the message, bad input is refused, nothing is added", () => {
    for (const bad of ["javascript:alert(1)", "  JavaScript:alert(1)", "data:text/html,<b>x</b>", "vbscript:msgbox(1)"]) {
        assert.deepEqual(addUrl([], { url: bad }), { ok: false, errorKey: "urlNotAllowed" }, bad);
    }
    assert.deepEqual(addUrl([], { url: "   " }), { ok: false, errorKey: "urlEmpty" });
    assert.deepEqual(addUrl([], { url: "https://exa mple.com" }), { ok: false, errorKey: "urlInvalid" });
    assert.deepEqual(addUrl([], { url: "ftp://example.com/x" }), { ok: false, errorKey: "urlNotAllowed" });
    const kept = addUrl([], { url: "https://example.com" }).urls;
    assert.equal(editUrl(kept, kept[0].id, { url: "javascript:1" }).ok, false);
    assert.equal(kept[0].url, "https://example.com", "a refused edit changes nothing");
});

test("AC-50: Windows and UNC paths become file: URLs; the path can be shown again for Copy path", () => {
    const win = addUrl([], { url: "C:\\docs\\my file.txt" }).entry;
    assert.equal(win.url, "file:///C:/docs/my%20file.txt");
    assert.equal(isFileUrl(win.url), true);
    assert.equal(filePathFromUrl(win.url), "C:\\docs\\my file.txt");
    const unc = addUrl([], { url: "\\\\server\\share\\a.txt" }).entry;
    assert.equal(unc.url, "file://server/share/a.txt");
    assert.equal(filePathFromUrl(unc.url), "\\\\server\\share\\a.txt");
    assert.equal(addUrl([], { url: "file:///C:/x/y.txt" }).ok, true, "a file: URL typed as such is accepted");
    assert.equal(isFileUrl("https://example.com/"), false);
});

test("the shown label: the label, else the host name, else the file name", () => {
    assert.equal(urlDisplayLabel(entry("https://example.com/a/b", "My docs")), "My docs");
    assert.equal(urlDisplayLabel(entry("https://example.com:8080/a/b")), "example.com:8080");
    assert.equal(urlDisplayLabel(entry("file:///C:/docs/report%20v2.pdf")), "report v2.pdf");
    assert.equal(urlDisplayLabel(entry("file://server/share/")), "share");
});

test("AC-08: URLs survive in the stored item and are validated by the model", async () => {
    const { StorageManager } = await import("../../app/managers/storage-manager.js");
    const { SettingsManager } = await import("../../app/managers/settings-manager.js");
    const { TodoManager } = await import("../../app/managers/todo-manager.js");
    const { createGroup } = await import("../../app/models/group-model.js");
    const adapter = new MemoryStorageAdapter();
    const storage = new StorageManager(adapter);
    await storage.load();
    const group = createGroup({ name: "Inbox", sortOrder: 1024 });
    await storage.transaction((tx) => { tx.putGroup(group); tx.setSetting("defaultGroupId", group.id); }, { label: "seed", undo: false });
    const todos = new TodoManager(storage, new SettingsManager(storage));
    const { todo } = await todos.create({ title: "Links" });
    const urls = addUrl(addUrl([], { url: "example.com", label: "A" }).urls, { url: "C:\\x\\y.txt" }).urls;
    assert.equal((await todos.update(todo.id, { urls })).ok, true);
    const reloaded = new StorageManager(adapter);
    await reloaded.load();
    assert.deepEqual(reloaded.getTodo(todo.id).urls, urls);
    // A hand-made entry with a forbidden scheme is refused by the store itself (defense in depth).
    await assert.rejects(() => todos.update(todo.id, { urls: [{ id: "22222222-2222-4222-8222-222222222222", label: "", url: "javascript:alert(1)" }] }));
});

if (!isBrowser) {
    test.skip("the URL list component", "needs a DOM; runs on the test pages in Edge");
} else {
    const { createUrlList } = await import("../../app/components/url-list.js");

    function mount({ clipboard } = {}) {
        const host = document.createElement("div");
        document.body.append(host);
        const changes = [];
        const announced = [];
        const api = createUrlList({ host, clipboard, announce: (text) => announced.push(text), onChange: (urls) => changes.push(urls) });
        const type = (selector, value) => { const input = host.querySelector(selector); input.value = value; return input; };
        return { host, api, changes, announced, type, cleanup: () => host.remove() };
    }

    test("component: add, edit and remove with the buttons; every change is reported", () => {
        const { host, api, changes, type, cleanup } = mount();
        try {
            type(".url-add-form .url-input", "example.com");
            type(".url-add-form .url-label-input", "Docs");
            host.querySelector(".url-add").click();
            assert.equal(host.querySelectorAll(".url-row").length, 1);
            assert.equal(host.querySelector(".url-name").textContent, "Docs");
            assert.equal(host.querySelector(".url-address").textContent, "https://example.com");
            assert.equal(host.querySelector(".url-add-form .url-input").value, "", "the form is cleared after adding");

            host.querySelector(".url-edit").click();
            host.querySelector(".url-editing .url-label-input").value = "Renamed";
            host.querySelector(".url-save").click();
            assert.equal(host.querySelector(".url-name").textContent, "Renamed");

            host.querySelector(".url-remove").click();
            assert.equal(host.querySelectorAll(".url-row").length, 0);
            assert.equal(changes.length, 3);
            assert.deepEqual(api.getUrls(), []);
        } finally { cleanup(); }
    });

    test("component: a refused address shows the message and adds nothing", () => {
        const { host, changes, type, cleanup } = mount();
        try {
            type(".url-add-form .url-input", "javascript:alert(1)");
            host.querySelector(".url-add").click();
            const error = host.querySelector(".field-error");
            assert.equal(error.hidden, false);
            assert.equal(error.textContent, "This kind of link is not allowed");
            assert.equal(error.getAttribute("role"), "alert");
            assert.equal(changes.length, 0);
            assert.equal(host.querySelectorAll(".url-row").length, 0);
        } finally { cleanup(); }
    });

    test("component: links open safely; file links offer Copy path and a hint; labels are text, never markup", async () => {
        const copied = [];
        const { host, api, cleanup } = mount({ clipboard: { writeText: async (text) => { copied.push(text); } } });
        try {
            api.setUrls([
                { id: "11111111-1111-4111-8111-111111111111", label: "<img src=x onerror=alert(1)>", url: "https://example.com/" },
                { id: "22222222-2222-4222-8222-222222222222", label: "", url: "file:///C:/docs/a%20b.txt" }
            ]);
            const rows = host.querySelectorAll(".url-row");
            assert.equal(host.querySelector("img"), null, "no element was created from the label");
            assert.equal(rows[0].querySelector(".url-name").textContent, "<img src=x onerror=alert(1)>");
            const web = rows[0].querySelector("a.url-open");
            assert.deepEqual([web.rel, web.target, web.getAttribute("href")], ["noopener noreferrer", "_blank", "https://example.com/"]);
            assert.equal(rows[0].querySelector(".url-copy").textContent, "Copy");

            assert.equal(rows[1].dataset.kind, "file");
            assert.equal(rows[1].querySelector(".url-name").textContent, "a b.txt");
            assert.equal(rows[1].querySelector(".url-copy").textContent, "Copy path");
            rows[1].querySelector(".url-copy").click();
            rows[0].querySelector(".url-copy").click();
            await new Promise((resolve) => setTimeout(resolve, 20));
            assert.deepEqual(copied, ["C:\\docs\\a b.txt", "https://example.com/"]);

            const file = rows[1].querySelector("a.url-open");
            file.addEventListener("click", (event) => event.preventDefault());       // do not really navigate in the test
            file.click();
            assert.ok(host.querySelector('[data-id="22222222-2222-4222-8222-222222222222"] .url-hint').textContent.includes("Allow access to file URLs"));
        } finally { cleanup(); }
    });

    test("component: a failing clipboard is reported", async () => {
        const { host, api, announced, cleanup } = mount({ clipboard: { writeText: async () => { throw new Error("denied"); } } });
        try {
            api.setUrls([{ id: "11111111-1111-4111-8111-111111111111", label: "", url: "https://example.com/" }]);
            host.querySelector(".url-copy").click();
            await new Promise((resolve) => setTimeout(resolve, 20));
            assert.deepEqual(announced, ["Could not copy to the clipboard."]);
            assert.equal(host.querySelector(".field-error").hidden, false);
        } finally { cleanup(); }
    });
}
