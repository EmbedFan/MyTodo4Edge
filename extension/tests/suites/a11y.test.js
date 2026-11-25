// Accessibility baseline (AC-34 baseline part): dialog bases, focus rules, the ARIA role helper and its use on the
// components that exist. The DOM tests run in Edge; the pure focus rule runs everywhere.
import { assert, isBrowser, messages, readText, suite, test } from "../lib/harness.js";
import { pickIndexAfterRemoval } from "../../app/utils/focus-utils.js";

suite("Accessibility");

test("focus after a removal: the next item, else the previous one, else the list", () => {
    assert.equal(pickIndexAfterRemoval(0, 3), 0, "removed the first: the item that moved up");
    assert.equal(pickIndexAfterRemoval(1, 3), 1);
    assert.equal(pickIndexAfterRemoval(3, 3), 2, "removed the last: the previous item");
    assert.equal(pickIndexAfterRemoval(5, 3), 2);
    assert.equal(pickIndexAfterRemoval(0, 0), -1, "nothing left: the list itself");
    assert.equal(pickIndexAfterRemoval(-1, 2), 0);
});

test("accessibility texts exist in messages.json", () => {
    for (const key of ["dialogConfirm", "dialogCancel", "searchResultsOne", "searchResultsOther"]) assert.ok(messages[key], key);
});

if (!isBrowser) {
    test.skip("dialog bases, focus helpers and the ARIA helper", "needs a DOM; runs on the test pages in Edge");
} else {
    const { checkAria, accessibleName, ARIA_PATTERNS } = await import("../lib/aria.js");
    const { openModalDialog, openNonModalDialog, confirmDialog } = await import("../../app/components/dialog-base.js");
    const { focusAfterRemoval, focusRestored, announceResultCount, getFocusable } = await import("../../app/utils/focus-utils.js");
    const { renderSafeMode } = await import("../../app/components/safe-mode.js");
    const { createNotifier } = await import("../../app/components/toast.js");

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const html = (markup) => { const box = document.createElement("div"); box.innerHTML = markup; document.body.append(box); return box; };
    const button = (text, id) => Object.assign(document.createElement("button"), { type: "button", textContent: text, id: id ?? "" });
    const mountButton = (text = "Opener") => { const b = button(text); document.body.append(b); return b; };

    // ------------------------------------------------------------ the ARIA helper itself
    test("ARIA helper: the plan's patterns are known", () => {
        assert.deepEqual([...ARIA_PATTERNS].sort(), ["alert", "combobox", "form", "listbox", "menu", "modal-dialog", "preview", "sidebar", "status", "treegrid"]);
        assert.throws(() => checkAria("nope", document.body), TypeError);
        assert.deepEqual(checkAria("status", null), ["no element for pattern status"]);
    });

    test("ARIA helper: accepts correct markup for every pattern", () => {
        const box = html(`
            <div id="tg" role="treegrid" aria-label="Items"><div role="row" aria-level="1" aria-expanded="true"><div role="gridcell">A</div></div><div role="row" aria-level="2"><div role="gridcell">B</div></div></div>
            <div id="lb" role="listbox" aria-label="Tiles" aria-activedescendant="o1"><div role="option" id="o1">T1</div><div role="option" id="o2">T2</div></div>
            <nav id="nv" aria-label="Groups"><ul role="tree"><li role="treeitem" aria-level="1" aria-expanded="false">Inbox</li></ul></nav>
            <form id="fm" aria-label="Editor"></form>
            <dialog id="pv" role="dialog" aria-modal="false" aria-label="Preview"></dialog>
            <dialog id="md" role="dialog" aria-modal="true" aria-labelledby="mt"><h2 id="mt">Title</h2></dialog>
            <div id="mn" role="menu" aria-label="Actions"><button role="menuitem">Open</button><div role="separator"></div><button role="menuitem">Delete</button></div>
            <input id="cb" role="combobox" aria-label="Pick" aria-expanded="true" aria-controls="pop" aria-activedescendant="p1"><div id="pop" role="listbox"><div role="option" id="p1">One</div><div role="option" id="p2" aria-disabled="true">Two (already linked)</div></div>
            <div id="st" role="status"></div><div id="al" role="alert"></div>`);
        const pick = (id) => box.querySelector(`#${id}`);
        for (const [pattern, id] of [["treegrid", "tg"], ["listbox", "lb"], ["sidebar", "nv"], ["form", "fm"], ["preview", "pv"], ["modal-dialog", "md"], ["menu", "mn"], ["combobox", "cb"], ["status", "st"], ["alert", "al"]]) {
            assert.deepEqual(checkAria(pattern, pick(id)), [], pattern);
        }
        assert.equal(accessibleName(pick("md")), "Title");
        box.remove();
    });

    test("ARIA helper: finds the violations of every pattern", () => {
        const box = html(`
            <div id="tg" role="grid"><div role="row"><div>no cell role</div></div></div>
            <div id="lb" role="listbox" aria-activedescendant="ghost"><div role="option">no id</div><div role="button"></div></div>
            <nav id="nv"><ul><li>no tree</li></ul></nav><div id="notnav" aria-label="x"><ul role="tree"><li role="treeitem" aria-level="1">a</li></ul></div>
            <div id="fm"></div>
            <dialog id="pv" role="dialog" aria-modal="true"></dialog>
            <dialog id="md" aria-label="x"></dialog>
            <div id="mn" role="menu"><div role="listitem"></div></div>
            <input id="cb" role="combobox" aria-expanded="true"><input id="cb2" role="combobox" aria-label="p" aria-expanded="true" aria-controls="pop2" aria-activedescendant="zzz"><div id="pop2" role="listbox"><div role="option" id="q1" disabled>Bad</div></div>
            <div id="st"></div><div id="al" role="status"></div>`);
        const bad = (pattern, id) => checkAria(pattern, box.querySelector(`#${id}`)).join(" | ");
        assert.match(bad("treegrid", "tg"), /expected role=treegrid/);
        assert.match(bad("treegrid", "tg"), /no gridcell/);
        assert.match(bad("listbox", "lb"), /no id/);
        assert.match(bad("listbox", "lb"), /not an option/);
        assert.match(bad("listbox", "lb"), /options only/);
        assert.match(bad("sidebar", "nv"), /no accessible name/);
        assert.match(bad("sidebar", "nv"), /must contain role=tree/);
        assert.match(bad("sidebar", "notnav"), /navigation landmark/);
        assert.match(bad("form", "fm"), /expected a form/);
        assert.match(bad("preview", "pv"), /non-modal/);
        assert.match(bad("preview", "pv"), /no accessible name/);
        assert.match(bad("modal-dialog", "md"), /aria-modal/);
        assert.match(bad("menu", "mn"), /menuitems/);
        assert.match(bad("combobox", "cb"), /aria-controls/);
        assert.match(bad("combobox", "cb2"), /not an option/);
        assert.match(bad("combobox", "cb2"), /aria-disabled/);
        assert.match(bad("status", "st"), /expected role=status/);
        assert.match(bad("alert", "al"), /expected role=alert/);
        const nav = html(`<nav aria-label="n"><div role="tree"></div></nav><nav aria-label="m"><ul role="tree"><li role="treeitem">no level</li><li role="treeitem" aria-level="1" aria-expanded="maybe">x</li></ul></nav>`);
        assert.match(checkAria("sidebar", nav.querySelector("nav")).join(" | "), /no treeitem/);
        assert.match(checkAria("sidebar", nav.querySelectorAll("nav")[1]).join(" | "), /aria-level/);
        assert.match(checkAria("sidebar", nav.querySelectorAll("nav")[1]).join(" | "), /aria-expanded="maybe"/);
        box.remove(); nav.remove();
    });

    // ------------------------------------------------------------ modal dialog
    test("modal dialog: role, name, modality, focus inside, Escape closes, focus returns to the opener", async () => {
        const opener = mountButton("Open settings");
        opener.focus();
        const ok = button("OK");
        const dialog = openModalDialog({ label: "Settings", content: [Object.assign(document.createElement("h2"), { id: "h", textContent: "Settings" }), ok], opener });
        assert.deepEqual(checkAria("modal-dialog", dialog.element), []);
        assert.equal(dialog.element.matches(":modal"), true, "background is inert while it is open");
        assert.equal(document.activeElement, ok, "focus moves to the first control");
        dialog.element.dispatchEvent(new Event("cancel", { cancelable: true }));              // what Escape does
        assert.equal(await Promise.race([dialog.closed, sleep(50).then(() => "open")]), undefined);
        assert.equal(dialog.element.isConnected, false);
        assert.equal(document.activeElement, opener, "focus returned to the opener");
        opener.remove();
    });

    test("modal dialog: needs a name, can ignore Escape, reports a result, falls back when the opener is gone", async () => {
        assert.throws(() => openModalDialog({ content: button("x") }), /needs a label/);
        const opener = mountButton();
        opener.focus();
        const fallback = mountButton("Fallback");
        const d = openModalDialog({ label: "Locked", content: button("Stay"), opener, closeOnEscape: false, fallbackFocus: fallback });
        d.element.dispatchEvent(new Event("cancel", { cancelable: true }));
        assert.equal(d.element.isConnected, true, "closeOnEscape:false keeps it open");
        opener.remove();                                                                    // the opener no longer exists
        d.close("done");
        assert.equal(await d.closed, "done");
        assert.equal(document.activeElement, fallback, "the fallback gets the focus");
        d.close("again");                                                                  // closing twice is harmless
        fallback.remove();
    });

    test("modal dialog: a form with method=dialog closes it with its value; initialFocus is honoured; the real tab order stays inside", async () => {
        const opener = mountButton();
        const form = document.createElement("form");
        form.method = "dialog";
        const a = button("A"); const b = Object.assign(button("B"), { value: "chosen", type: "submit" });
        form.append(a, b);
        const d = openModalDialog({ label: "Form", content: form, opener, initialFocus: b });
        assert.equal(document.activeElement, b);
        assert.deepEqual(getFocusable(d.element), [a, b]);
        b.click();
        assert.equal(await d.closed, "chosen");
        opener.remove();
    });

    test("confirm dialog: true on confirm, false on cancel or Escape, destructive focuses Cancel, named and described", async () => {
        const opener = mountButton("Delete");
        opener.focus();
        const asked = confirmDialog({ title: "Delete 3 items?", message: "Their links will be removed.", confirmLabel: "Delete", destructive: true, opener });
        const dialog = document.querySelector("dialog[open]");
        assert.deepEqual(checkAria("modal-dialog", dialog), []);
        assert.equal(accessibleName(dialog), "Delete 3 items?");
        assert.equal(document.getElementById(dialog.getAttribute("aria-describedby")).textContent, "Their links will be removed.");
        assert.equal(document.activeElement.textContent, "Cancel", "a destructive question starts on Cancel");
        assert.equal(dialog.querySelector("button.danger").textContent, "Delete");
        dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
        assert.equal(await asked, false);
        assert.equal(document.activeElement, opener);

        const second = confirmDialog({ title: "Replace?", message: "Sure?", opener });
        assert.equal(document.activeElement.textContent, "OK", "a normal question starts on the confirm button");
        document.querySelector("dialog[open] .primary").click();
        assert.equal(await second, true);
        const third = confirmDialog({ title: "Replace?", message: "Sure?", opener });
        [...document.querySelectorAll("dialog[open] button")].find((x) => x.textContent === "Cancel").click();
        assert.equal(await third, false);
        opener.remove();
    });

    // ------------------------------------------------------------ non-modal dialog (preview)
    test("non-modal dialog: aria-modal false, page stays usable, Escape closes from anywhere, focus returns to the opener", async () => {
        const opener = mountButton("Item row");
        const elsewhere = mountButton("Elsewhere");
        opener.focus();
        const preview = openNonModalDialog({ label: "Preview of Item", content: Object.assign(document.createElement("p"), { textContent: "Read-only" }), opener });
        assert.deepEqual(checkAria("preview", preview.element), []);
        assert.equal(preview.element.matches(":modal"), false);
        assert.equal(preview.element.open, true);
        assert.equal(document.activeElement, preview.element, "the preview takes the focus");
        elsewhere.focus();                                                                  // the user clicks back into the page
        assert.equal(document.activeElement, elsewhere, "the page behind is not blocked");
        elsewhere.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        assert.equal(await preview.closed, undefined);
        assert.equal(preview.element.isConnected, false);
        assert.equal(document.activeElement, opener);
        // after it is closed Escape does nothing more
        elsewhere.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        opener.remove(); elsewhere.remove();
    });

    // ------------------------------------------------------------ focus rules
    test("focus rules: after a delete, after an undo, after a search", async () => {
        const list = document.createElement("ul");
        list.setAttribute("aria-label", "Items");
        const rows = ["a", "b", "c"].map((name) => { const li = document.createElement("li"); li.tabIndex = 0; li.textContent = name; list.append(li); return li; });
        document.body.append(list);
        rows[1].focus();
        rows[1].remove();
        assert.equal(focusAfterRemoval({ items: [rows[0], rows[2]], removedIndex: 1, fallback: list }), rows[2]);
        assert.equal(document.activeElement, rows[2], "the next item");
        rows[2].remove();
        assert.equal(focusAfterRemoval({ items: [rows[0]], removedIndex: 1, fallback: list }), rows[0]);
        assert.equal(document.activeElement, rows[0], "no next item: the previous one");
        rows[0].remove();
        focusAfterRemoval({ items: [], removedIndex: 0, fallback: list });
        assert.equal(document.activeElement, list, "an empty list takes the focus itself");
        assert.equal(list.getAttribute("tabindex"), "-1");

        const restored = document.createElement("li");
        restored.tabIndex = 0;
        list.append(restored);
        assert.equal(focusRestored(restored), restored);
        assert.equal(document.activeElement, restored, "after an undo the restored item has the focus");

        const search = Object.assign(document.createElement("input"), { type: "search" });
        document.body.append(search);
        search.focus();
        const timers = { setTimeout: (f) => { f(); return 1; }, clearTimeout() {} };
        const region = document.createElement("div");
        const notifier = createNotifier({ elements: { toastHost: document.createElement("div"), bannerHost: document.createElement("div"), politeRegion: region, assertiveRegion: document.createElement("div") }, timers });
        announceResultCount(notifier.announce, 12);
        assert.equal(region.textContent, "12 results");
        announceResultCount(notifier.announce, 1);
        assert.equal(region.textContent, "1 result");
        announceResultCount(notifier.announce, 0);
        assert.equal(region.textContent, "0 results");
        assert.equal(document.activeElement, search, "the focus stays in the search box");
        list.remove(); search.remove();
    });

    // ------------------------------------------------------------ the components that exist now
    test("existing components follow the ARIA patterns", async () => {
        // safe mode: a modal dialog (alertdialog)
        const host = html("<div></div>").firstElementChild;
        const { element } = renderSafeMode(host, { result: { reason: "invalid" }, hasBackup: false, actions: { exportRaw: async () => "", download() {}, startEmpty: async () => {}, reload() {} } });
        assert.deepEqual(checkAria("modal-dialog", element), []);
        host.parentElement.remove();

        // the real page: live regions, save status, undo menu, landmarks
        const page = new DOMParser().parseFromString(await readText(new URL("../../app/index.html", import.meta.url)), "text/html");
        for (const id of ["toasts", "live-polite", "save-status"]) assert.deepEqual(checkAria("status", page.getElementById(id)), [], id);
        assert.deepEqual(checkAria("alert", page.getElementById("live-assertive")), []);
        assert.equal(page.getElementById("undo-menu").getAttribute("role"), "menu");
        assert.equal(page.getElementById("undo-menu").hasAttribute("data-i18n-aria-label"), true, "the menu is named by a message");
        assert.equal(page.querySelector("nav")?.hasAttribute("data-i18n-aria-label"), true, "the sidebar navigation is named");
        assert.ok(page.querySelector("main"), "a main landmark exists");
        assert.ok(page.querySelector("header"), "a banner landmark exists");
        assert.ok(page.querySelector("footer"), "a contentinfo landmark exists");
        assert.equal(page.documentElement.getAttribute("lang"), "en");
        for (const sep of page.querySelectorAll(".separator")) assert.ok(sep.hasAttribute("data-i18n-aria-label"), "separators are named buttons");
    });
}
