// The item picker (feature 5.4): one component to choose another item - for Add Link, Attach Existing TODO, the Parent field and the
// move target of the delete-parent dialog. A text field with a popover list under it (ARIA combobox + listbox): the search of section 15
// narrows the list, at most 50 results are shown with the hint "Keep typing to narrow the list", and items that may not be chosen are
// listed disabled with the reason as text ("Already linked", "In another group", ...). Up/Down move, Enter chooses, Escape closes.
import { PICKER_LIMIT, pickerEntries, pickerReason } from "../core/picker-rules.js";
import { h } from "../utils/dom-utils.js";
import { t, tPlural } from "../utils/i18n.js";

const stateIcon = { new: "○", opened: "◐", done: "●" };
const stateLabel = (state) => t(`state${state[0].toUpperCase()}${state.slice(1)}`);
let counter = 0;

// mode: "link" | "subitem" | "parent" | "custom"; subjectId: the open item; rel: RelationshipManager (for the rules);
// check(todo): replaces the rules in "custom" mode; onPick(id): called with the chosen id; announce(text): polite messages.
export function createItemPicker({ storage, search, rel = null, mode, subjectId = null, check = null, onPick, label, announce = () => {}, wordStart = () => true, doc = document }) {
    const uid = `picker-${++counter}`;
    let open = false;
    let active = -1;
    let entries = [];

    const input = h("input", { type: "text", class: "picker-input", id: `${uid}-input`, role: "combobox", autocomplete: "off", "aria-autocomplete": "list",
        "aria-expanded": "false", "aria-controls": `${uid}-list`, "aria-label": label ?? t("pickerLabel") });
    const list = h("ul", { class: "picker-list", id: `${uid}-list`, role: "listbox", "aria-label": label ?? t("pickerLabel") });
    const hint = h("p", { class: "picker-hint", id: `${uid}-hint`, hidden: true }, t("pickerKeepTyping"));
    const popup = h("div", { class: "picker-popup", hidden: true }, list, hint);
    // A click in the popup must not take the focus away from the field (that would close the popup before the click arrives).
    popup.addEventListener("mousedown", (event) => event.preventDefault());
    const element = h("div", { class: "item-picker" }, input, popup);

    function ruleCheck(todo) {
        if (check) return check(todo);
        if (todo.id === subjectId) return { ok: false, reason: "self" };
        if (mode === "link") return rel.canLink(subjectId, todo.id);
        if (mode === "subitem") return todo.parentId === subjectId ? { ok: false, reason: "alreadyChild" } : rel.canSetParent(todo.id, subjectId);
        if (mode === "parent") return storage.getTodo(subjectId)?.parentId === todo.id ? { ok: false, reason: "alreadyParent" } : rel.canSetParent(subjectId, todo.id);
        return { ok: true };
    }

    function refresh() {
        const todos = storage.getAllTodos();
        const groups = storage.getGroups();
        const query = input.value;
        const candidates = Object.values(todos);
        const matchIds = query.trim() === "" ? null : search.search(query, { wordStart: wordStart(), candidates });
        const result = pickerEntries({ candidates, matchIds, check: ruleCheck, limit: PICKER_LIMIT });
        entries = result.entries;
        list.replaceChildren(...entries.map((entry, index) => {
            const { todo, allowed, reason } = entry;
            const text = [h("span", { class: "picker-title" }, h("span", { class: "state-icon", "aria-hidden": "true" }, stateIcon[todo.state] ?? ""), todo.title),
                h("span", { class: "picker-meta" }, `${groups[todo.groupId]?.name ?? ""} · ${stateLabel(todo.state)}`),
                allowed ? null : h("span", { class: "picker-reason" }, t(pickerReason(reason)))];
            return h("li", { role: "option", id: `${uid}-o${index}`, class: `picker-option${allowed ? "" : " is-disabled"}`, "aria-selected": "false", "aria-disabled": allowed ? null : "true", dataset: { id: todo.id },
                title: allowed ? todo.title : `${todo.title} - ${t(pickerReason(reason))}`, onclick: () => choose(index) }, text);
        }));
        hint.hidden = !result.truncated;
        if (active >= entries.length) active = entries.length - 1;
        paintActive();
        if (entries.length === 0) list.append(h("li", { class: "picker-empty", role: "presentation" }, t("pickerNone")));
        return result;
    }

    function paintActive() {
        [...list.querySelectorAll('[role="option"]')].forEach((el, i) => el.setAttribute("aria-selected", String(i === active)));
        if (active >= 0) {
            input.setAttribute("aria-activedescendant", `${uid}-o${active}`);
            list.querySelector(`#${uid}-o${active}`)?.scrollIntoView?.({ block: "nearest" });
        } else input.removeAttribute("aria-activedescendant");
    }

    function openList() {
        if (open) return;
        open = true;
        popup.hidden = false;
        input.setAttribute("aria-expanded", "true");
        const result = refresh();
        announce(announceText(result));
    }

    function close({ clear = false } = {}) {
        if (!open && !clear) return;
        open = false;
        active = -1;
        popup.hidden = true;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
        if (clear) input.value = "";
    }

    const announceText = (result) => (result.total === 0 ? t("findNoResults") : tPlural("findResults", result.total));

    function choose(index) {
        const entry = entries[index];
        if (!entry) return false;
        if (!entry.allowed) { announce(`${entry.todo.title}: ${t(pickerReason(entry.reason))}`); return false; }
        close({ clear: true });
        onPick(entry.todo.id);
        return true;
    }

    function move(step) {
        if (entries.length === 0) return;
        active = active < 0 ? (step > 0 ? 0 : entries.length - 1) : (active + step + entries.length) % entries.length;
        paintActive();
        const entry = entries[active];
        if (!entry.allowed) announce(`${entry.todo.title}: ${t(pickerReason(entry.reason))}`);
    }

    input.addEventListener("input", () => {
        if (!open) { open = true; popup.hidden = false; input.setAttribute("aria-expanded", "true"); }
        active = -1;
        const result = refresh();
        announce(announceText(result));
    });
    input.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown") { event.preventDefault(); if (!open) openList(); else move(1); }
        else if (event.key === "ArrowUp") { event.preventDefault(); if (!open) openList(); else move(-1); }
        else if (event.key === "Home" && open) { event.preventDefault(); active = entries.length ? 0 : -1; paintActive(); }
        else if (event.key === "End" && open) { event.preventDefault(); active = entries.length - 1; paintActive(); }
        else if (event.key === "Enter" && open && active >= 0) { event.preventDefault(); choose(active); }
        else if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(); input.focus(); }
    });
    input.addEventListener("blur", () => close());
    input.addEventListener("click", () => openList());

    return { element, input, list, open: openList, close, refresh, pick: (id) => { refresh(); const i = entries.findIndex((e) => e.todo.id === id); return i >= 0 && choose(i); },
        isOpen: () => open, focus: () => input.focus(), entries: () => entries };
}
