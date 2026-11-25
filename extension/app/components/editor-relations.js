// The three relationship sections of the editor (feature 5.3): Subitems, Parent, Linked items.
//   Subitems      "+ Create Subitem" (a title field), "+ Attach Existing TODO" (item picker), the direct children with state icons and the
//                 count "3 subitems, 1 done", each with Detach
//   Parent        none or the parent's title (a link that opens it), Detach, and "+ Set Parent" / "Change parent" (item picker)
//   Linked items  the links with their group names, "+ Add Link" (item picker), Remove; a click opens the item
// Every change goes through the RelationshipManager (one transaction, one undo step) and is announced; a refusal is shown under the
// section with its reason and announced assertively. The sections follow changes made elsewhere (undo, other tabs) through the events.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

const REFRESH = [EVENTS.TODO_UPDATED, EVENTS.TODO_CREATED, EVENTS.TODO_DELETED, EVENTS.TODO_MOVED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED, EVENTS.GROUP_UPDATED, EVENTS.GROUP_DELETED];
const ICONS = { new: "○", opened: "◐", done: "●" };
const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);
let counter = 0;

// todo: the open item; rel: RelationshipManager; makePicker(options): components/item-picker; onOpen(id): follows a relationship to an item.
// notifier + undo (optional): an undo toast after each change.
// dropZone(element, itemId, "subitems" | "links"): makes a section a drop zone (feature 6.4).
export function createEditorRelations({ todo, storage, rel, makePicker, events, announce, onOpen, notifier = null, undo = null, dropZone = null }) {
    const id = todo.id;
    const uid = `rel-${++counter}`;
    const children = () => Object.values(storage.getAllTodos()).filter((item) => item.parentId === id).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    const groupName = (item) => storage.getGroup(item.groupId)?.name ?? "";
    const titleOf = (itemId) => storage.getTodo(itemId)?.title ?? "";

    const errors = h("p", { class: "field-error rel-error", role: "alert", hidden: true });
    function refuse(text) {
        errors.textContent = text;
        errors.hidden = false;
        announce(text, { assertive: true });
    }
    async function run(promise, message, key) {
        const outcome = await promise;
        if (!outcome.ok) { refuse(outcome.message ?? t("pickerReasonOther")); return outcome; }
        errors.hidden = true;
        announce(message);
        if (notifier && undo) notifier.undoToast({ message, undo, storage, events, key: `rel-${key}` });
        return outcome;
    }

    // A toggled area: a button that shows an element (the picker or the form) and puts the focus into it; Escape hides it again.
    function reveal(button, area, focusTarget) {
        area.hidden = true;
        const api = {
            show() { area.hidden = false; button.setAttribute("aria-expanded", "true"); focusTarget().focus(); },
            hide({ focus = true } = {}) { area.hidden = true; button.setAttribute("aria-expanded", "false"); if (focus) button.focus(); }
        };
        button.setAttribute("aria-expanded", "false");
        button.addEventListener("click", () => (area.hidden ? api.show() : api.hide()));
        area.addEventListener("keydown", (event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); api.hide(); } });
        return api;
    }

    // ---- subitems
    const subList = h("ul", { class: "rel-list", "aria-labelledby": `${uid}-subs` });
    const subCount = h("p", { class: "rel-count" });
    const createInput = h("input", { type: "text", class: "rel-new-title", maxlength: "1024", "aria-label": t("relSubitemTitleLabel") });
    const createForm = h("form", { class: "rel-create", onsubmit: (event) => { event.preventDefault(); createSubitem(); } }, createInput, h("button", { type: "submit", class: "primary" }, t("relCreate")));
    const createButton = h("button", { type: "button", class: "rel-create-button" }, t("relCreateSubitem"));
    const attachPicker = makePicker({ mode: "subitem", subjectId: id, label: t("relAttach"), onPick: (pickedId) => attach(pickedId) });
    const attachArea = h("div", { class: "rel-picker" }, attachPicker.element);
    const attachButton = h("button", { type: "button", class: "rel-attach-button" }, t("relAttach"));
    const createToggle = reveal(createButton, createForm, () => createInput);
    const attachToggle = reveal(attachButton, attachArea, () => attachPicker.input);

    async function createSubitem() {
        const title = createInput.value.trim();
        if (title === "") { refuse(t("titleEmpty")); createInput.focus(); return; }
        const outcome = await run(rel.createSubitem(id, { title }), t("relAnnCreated", [title]), "create");
        if (outcome.ok) { createInput.value = ""; createInput.focus(); }
    }
    async function attach(childId) { const name = titleOf(childId); await run(rel.attach(childId, id), t("relAnnAttached", [name]), "attach"); attachToggle.hide(); }
    const detachChild = (child) => run(rel.detach(child.id), t("relAnnDetached", [child.title]), "detach");

    // ---- parent
    const parentText = h("span", { class: "rel-parent-text" });
    const parentPicker = makePicker({ mode: "parent", subjectId: id, label: t("relSetParent"),
        onPick: async (pickedId) => { const name = titleOf(pickedId); await run(rel.reparent(id, pickedId), t("relAnnParent", [name]), "parent"); parentToggle.hide(); } });
    const parentArea = h("div", { class: "rel-picker" }, parentPicker.element);
    const parentButton = h("button", { type: "button", class: "rel-parent-button" }, t("relSetParent"));
    const parentToggle = reveal(parentButton, parentArea, () => parentPicker.input);
    const parentDetach = h("button", { type: "button", class: "rel-detach-parent" }, t("relDetach"));
    parentDetach.addEventListener("click", () => run(rel.detach(id), t("relAnnDetached", [titleOf(id)]), "detach"));

    // ---- links
    const linkList = h("ul", { class: "rel-list", "aria-labelledby": `${uid}-links` });
    const linkPicker = makePicker({ mode: "link", subjectId: id, label: t("relAddLink"),
        onPick: async (pickedId) => { const name = titleOf(pickedId); await run(rel.addLink(id, pickedId), t("relAnnLinked", [name]), "link"); linkToggle.hide(); } });
    const linkArea = h("div", { class: "rel-picker" }, linkPicker.element);
    const linkButton = h("button", { type: "button", class: "rel-link-button" }, t("relAddLink"));
    const linkToggle = reveal(linkButton, linkArea, () => linkPicker.input);

    const openButton = (item, extra = []) => h("button", { type: "button", class: "link-button rel-open", title: item.title, "aria-label": t("relOpenItem", [item.title]), onclick: () => onOpen(item.id) },
        h("span", { class: "state-icon", "aria-hidden": "true" }, ICONS[item.state] ?? ""), h("span", { class: "visually-hidden" }, `${stateLabel(item.state)}: `), h("span", { class: "rel-title" }, item.title), ...extra);

    function render() {
        const current = storage.getTodo(id);
        if (!current) return;
        const kids = children();
        const done = kids.filter((kid) => kid.state === "done").length;
        subCount.textContent = kids.length > 0 ? t("tileSubitems", [String(kids.length), String(done)]) : t("relNoSubitems");
        subList.replaceChildren(...kids.map((kid) => h("li", { class: "rel-item" }, openButton(kid),
            h("button", { type: "button", class: "rel-remove", "aria-label": t("relDetachLabel", [kid.title]), title: t("relDetach"), onclick: () => detachChild(kid) }, "×"))));

        const parent = current.parentId ? storage.getTodo(current.parentId) : null;
        parentText.replaceChildren(...(parent ? [openButton(parent)] : [t("relNoParent")]));
        parentDetach.hidden = parent === null;
        parentButton.textContent = parent ? t("relChangeParent") : t("relSetParent");

        const links = current.linkedItemIds.map((linkId) => storage.getTodo(linkId)).filter(Boolean);
        linkList.replaceChildren(...(links.length > 0
            ? links.map((item) => h("li", { class: "rel-item" }, openButton(item, [h("span", { class: "rel-group" }, ` · ${groupName(item)}`)]),
                h("button", { type: "button", class: "rel-remove", "aria-label": t("relRemoveLinkLabel", [item.title]), title: t("relRemoveLink"), onclick: () => run(rel.removeLink(id, item.id), t("relAnnUnlinked", [item.title]), "unlink") }, "×")))
            : [h("li", { class: "rel-empty" }, t("relNoLinks"))]));
    }

    const element = h("div", { class: "editor-relations" },
        h("section", { class: "rel-section rel-subitems" },
            h("h3", { class: "section-title", id: `${uid}-subs` }, t("relSubitemsTitle")), subCount, subList,
            h("div", { class: "rel-actions" }, createButton, attachButton), createForm, attachArea),
        h("section", { class: "rel-section rel-parent" },
            h("h3", { class: "section-title" }, t("relParentTitle")), h("p", { class: "rel-parent-line" }, parentText, " ", parentDetach, " ", parentButton), parentArea),
        h("section", { class: "rel-section rel-links" },
            h("h3", { class: "section-title", id: `${uid}-links` }, t("relLinksTitle")), linkList, h("div", { class: "rel-actions" }, linkButton), linkArea),
        errors);

    dropZone?.(element.querySelector(".rel-subitems"), id, "subitems");
    dropZone?.(element.querySelector(".rel-links"), id, "links");

    // The sections follow the events; a section that left the page (the editor drew another item) stops listening.
    let seen = false;
    const offs = REFRESH.map((name) => events.on(name, () => {
        if (element.isConnected) { seen = true; render(); }
        else if (seen) offs.forEach((off) => off());
    }));
    render();
    return Object.assign(element, { refresh: render, createToggle, attachToggle, parentToggle, linkToggle });
}
