// A small context menu (role="menu"): opened at a point or below an element, closed by Escape, Tab, a click outside or a choice,
// with the focus returned to the element that opened it. Arrow keys, Home and End move through the entries.
// Used by the sidebar (feature 3.2) and by the action menu of Phase 4. Labels are set as text.
import { h } from "../utils/dom-utils.js";

let open = null;                                   // only one menu at a time

export function closeContextMenu() { open?.close(); }

// items: [{ label, onSelect, disabled, separator, checked, title }]; checked (true/false) makes the entry a checkbox item; at: { x, y } or an element to place the menu below;
// opener: the element that gets the focus back; label: the accessible name of the menu.
// Returns { element, close }.
export function openContextMenu({ items, at, opener = document.activeElement, label, doc = document }) {
    closeContextMenu();
    const menu = h("div", { class: "context-menu", role: "menu", "aria-label": label });
    const buttons = [];
    for (const item of items) {
        if (item.separator) { menu.append(h("hr", { role: "separator" })); continue; }
        const checkable = typeof item.checked === "boolean";
        const button = h("button", { type: "button", role: checkable ? "menuitemcheckbox" : "menuitem", "aria-checked": checkable ? String(item.checked) : null, title: item.title ?? null, tabindex: "-1", "aria-disabled": item.disabled === true ? "true" : null, disabled: item.disabled === true && !item.title, onclick: () => { if (item.disabled) return; close({ focus: false }); item.onSelect?.(); } }, checkable ? `${item.checked ? "✓ " : " "}${item.label}` : item.label);
        buttons.push(button);
        menu.append(button);
    }
    doc.body.append(menu);

    // Placement: at a point, or under an element; kept inside the window.
    const rect = at instanceof Element ? at.getBoundingClientRect() : null;
    const x = rect ? rect.left : at.x;
    const y = rect ? rect.bottom : at.y;
    menu.style.left = `${Math.max(0, Math.min(x, doc.documentElement.clientWidth - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, doc.documentElement.clientHeight - menu.offsetHeight - 4))}px`;

    const enabled = () => buttons.filter((b) => !b.disabled && b.getAttribute("aria-disabled") !== "true");
    const go = (i) => { const list = enabled(); list[(i + list.length) % list.length]?.focus(); };
    const onKey = (event) => {
        const list = enabled();
        const at = list.indexOf(doc.activeElement);
        if (event.key === "ArrowDown") { event.preventDefault(); go(at + 1); }
        else if (event.key === "ArrowUp") { event.preventDefault(); go(at < 0 ? -1 : at - 1); }
        else if (event.key === "Home") { event.preventDefault(); go(0); }
        else if (event.key === "End") { event.preventDefault(); go(list.length - 1); }
        else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
        else if (event.key === "Tab") close();
    };
    const onOutside = (event) => { if (!menu.contains(event.target)) close({ focus: false }); };
    menu.addEventListener("keydown", onKey);
    // Listen after this click has finished, so the click that opened the menu does not close it at once.
    const timer = setTimeout(() => doc.addEventListener("pointerdown", onOutside, true), 0);

    let closed = false;
    function close({ focus = true } = {}) {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        doc.removeEventListener("pointerdown", onOutside, true);
        menu.remove();
        if (open === handle) open = null;
        if (focus && opener?.isConnected) opener.focus();
    }
    const handle = { element: menu, close };
    open = handle;
    enabled()[0]?.focus();
    return handle;
}
