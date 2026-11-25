// URL section of the editor (feature 2.3): add, edit and remove links, open and copy each one.
// The component holds the list it shows; every change goes out through onChange(urls) and the owner (the editor) saves it.
// Labels and URLs are set as text or as the href of a link that was validated by normalizeUrlInput; never as HTML.
import { h, clear } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";
import { addUrl, editUrl, filePathFromUrl, isFileUrl, removeUrl, urlDisplayLabel } from "../utils/url-utils.js";

// host: element to fill; onChange(urls): called after every accepted change; clipboard: navigator.clipboard (tests replace it);
// announce(text): screen-reader message (optional).
export function createUrlList({ host, onChange = () => {}, clipboard = globalThis.navigator?.clipboard, announce = () => {} }) {
    let urls = [];
    let editingId = null;
    let hintId = null;

    const list = h("ul", { class: "url-list", "aria-label": t("urlSectionTitle") });
    const error = h("p", { class: "field-error", role: "alert", hidden: true });
    const urlInput = h("input", { type: "text", class: "url-input", "aria-label": t("urlInputLabel"), placeholder: t("urlInputLabel"), autocomplete: "off" });
    const labelInput = h("input", { type: "text", class: "url-label-input", "aria-label": t("urlLabelLabel"), placeholder: t("urlLabelLabel"), autocomplete: "off" });
    const addButton = h("button", { type: "button", class: "url-add", onclick: () => add() }, t("urlAdd"));
    const form = h("div", { class: "url-add-form" }, urlInput, labelInput, addButton);
    for (const input of [urlInput, labelInput]) input.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); add(); } });
    host.append(h("h3", { class: "section-title" }, t("urlSectionTitle")), list, form, error);

    function showError(errorKey) {
        error.hidden = errorKey === null;
        error.textContent = errorKey === null ? "" : t(errorKey);
    }

    function apply(result) {
        if (!result.ok) { showError(result.errorKey); return false; }
        showError(null);
        urls = result.urls;
        render();
        onChange(urls);
        return true;
    }

    function add() {
        if (apply(addUrl(urls, { url: urlInput.value, label: labelInput.value }))) {
            urlInput.value = "";
            labelInput.value = "";
            urlInput.focus();
        }
    }

    async function copy(entry) {
        const text = isFileUrl(entry.url) ? filePathFromUrl(entry.url) : entry.url;
        try {
            await clipboard.writeText(text);
            announce(t("urlCopied"));
        } catch {
            announce(t("urlCopyFailed"), { assertive: true });
            showError("urlCopyFailed");
        }
    }

    function row(entry) {
        if (entry.id === editingId) return editRow(entry);
        const file = isFileUrl(entry.url);
        const name = urlDisplayLabel(entry);
        const open = h("a", { class: "url-open button", href: entry.url, target: "_blank", rel: "noopener noreferrer", "aria-label": t("urlOpenNamed", [name]),
            onclick: () => { if (file) { hintId = entry.id; render(); } } }, t("urlOpen"));
        return h("li", { class: "url-row", dataset: { id: entry.id, kind: file ? "file" : "web" } },
            h("span", { class: "url-icon", "aria-hidden": "true" }, file ? "\u{1F4C4}" : "\u{1F517}"),
            h("span", { class: "url-text" }, h("span", { class: "url-name" }, name), h("span", { class: "url-address" }, entry.url)),
            open,
            h("button", { type: "button", class: "url-copy", "aria-label": t(file ? "urlCopyPathNamed" : "urlCopyNamed", [name]), onclick: () => copy(entry) }, t(file ? "urlCopyPath" : "urlCopy")),
            h("button", { type: "button", class: "url-edit", "aria-label": t("urlEditNamed", [name]), onclick: () => { editingId = entry.id; render(); } }, t("urlEdit")),
            h("button", { type: "button", class: "url-remove", "aria-label": t("urlRemoveNamed", [name]), onclick: () => { if (apply(removeUrl(urls, entry.id))) announce(t("urlRemoved")); } }, t("urlRemove")),
            file && hintId === entry.id ? h("p", { class: "url-hint", role: "note" }, t("urlFileBlockedHint")) : null);
    }

    function editRow(entry) {
        const url = h("input", { type: "text", class: "url-input", value: entry.url, "aria-label": t("urlInputLabel") });
        const label = h("input", { type: "text", class: "url-label-input", value: entry.label, "aria-label": t("urlLabelLabel") });
        const save = () => {
            if (!apply(editUrl(urls, entry.id, { url: url.value, label: label.value }))) return;
            editingId = null;
            render();
        };
        for (const input of [url, label]) input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") { event.preventDefault(); save(); }
            if (event.key === "Escape") { event.preventDefault(); editingId = null; showError(null); render(); }
        });
        return h("li", { class: "url-row url-editing", dataset: { id: entry.id } }, url, label,
            h("button", { type: "button", class: "url-save", onclick: save }, t("urlSave")),
            h("button", { type: "button", class: "url-cancel", onclick: () => { editingId = null; showError(null); render(); } }, t("urlCancel")));
    }

    function render() {
        clear(list).append(...urls.map(row));
        list.hidden = urls.length === 0;
    }

    render();
    return {
        // Replaces the shown list (another item was selected, or a change came from another tab).
        setUrls(next) { urls = next.map((entry) => ({ ...entry })); editingId = null; hintId = null; showError(null); render(); },
        getUrls: () => urls.map((entry) => ({ ...entry })),
        root: list
    };
}
