// The help page (FEAT-0001): the user guide is static HTML (generated from docs/USERGUIDE.md by tools/build-docs.mjs). This script only
// fills in the texts from messages.json, follows the theme of the application, and adds the example TODO lists with their
// "Add this example to my TODOs" buttons. Adding goes through ExampleManager (one transaction, one undo step in the application).
import { createChromeAdapter } from "./core/chrome-adapter.js";
import { eventBus } from "./core/event-bus.js";
import { bindTheme } from "./core/theme-apply.js";
import { StorageManager } from "./managers/storage-manager.js";
import { SettingsManager } from "./managers/settings-manager.js";
import { ExampleManager } from "./managers/example-manager.js";
import { h } from "./utils/dom-utils.js";
import { newId } from "./utils/id-utils.js";
import { t, tPlural, translateDocument } from "./utils/i18n.js";

translateDocument();

const countsText = ({ groups, items, subitems, links }) => [
    tPlural("helpExampleGroups", groups), tPlural("helpExampleItems", items),
    subitems > 0 ? tPlural("helpExampleSubitems", subitems) : null, links > 0 ? tPlural("helpExampleLinks", links) : null
].filter(Boolean).join(", ");

// host: the element to fill; manager: ExampleManager. Returns { status } (the live region, for tests).
export function renderExamples(host, manager) {
    const status = h("p", { class: "help-example-status", role: "status" });
    const list = manager.list().map((example) => {
        const button = h("button", { type: "button", class: "primary", "aria-describedby": `help-ex-${example.id}-counts` }, t("helpExampleAdd"));
        button.setAttribute("aria-label", `${t("helpExampleAdd")}: ${t(example.title)}`);
        button.addEventListener("click", async () => {
            button.disabled = true;
            try {
                const result = await manager.add(example.id);
                if (result.ok) status.textContent = t("helpExampleAdded", [result.groups.join(", "), String(result.items)]);
                else status.textContent = t(result.reason === "notReady" ? "helpExampleNotReady" : "helpExampleFailed");
            } catch {
                status.textContent = t("helpExampleFailed");
            } finally {
                button.disabled = false;
            }
        });
        return h("article", { class: "help-example", "aria-labelledby": `help-ex-${example.id}-title` },
            h("h4", { id: `help-ex-${example.id}-title` }, t(example.title)),
            h("p", {}, t(example.summary)),
            h("p", { id: `help-ex-${example.id}-counts`, class: "help-example-counts" }, countsText(example.counts)),
            button);
    });
    host.replaceChildren(h("h3", { id: "help-examples-title" }, t("helpExamplesTitle")), h("p", {}, t("helpExamplesIntro")), ...list, status);
    host.setAttribute("aria-labelledby", "help-examples-title");
    return { status };
}

async function start() {
    const writerId = newId();
    const storage = new StorageManager(createChromeAdapter(writerId), { writerId });
    try {
        await storage.load();
        bindTheme({ settings: new SettingsManager(storage), events: eventBus });
    } catch {
        // The guide still reads without the data; adding an example then says that it could not be done.
    }
    const host = document.getElementById("help-examples");
    if (host) renderExamples(host, new ExampleManager(storage));
}

// Only on the real help page (the test pages have no example place and must not start the storage).
if (document.getElementById("help-examples")) start();
