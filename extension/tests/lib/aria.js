// ARIA role test helper (plan 5 "ARIA patterns"). Every component's test page calls checkAria(pattern, element)
// and asserts that the list of problems is empty:
//   assert.deepEqual(checkAria("modal-dialog", dialogElement), []);
//
// Patterns of the plan's table:
//   treegrid      table with tree        role=treegrid, rows with aria-level, expandable rows with aria-expanded
//   listbox       tiles                  role=listbox, option children, aria-activedescendant -> an option
//   sidebar       navigation with tree   <nav>/role=navigation, named, containing role=tree with treeitems
//   form          editor                 <form>/role=form with a name
//   preview       non-modal dialog       role=dialog, aria-modal not "true", named
//   modal-dialog  settings, import, confirm   role=dialog or alertdialog, aria-modal="true", named
//   menu          action menu            role=menu with menuitems, named
//   combobox      item picker            role=combobox input + listbox popup, aria-expanded, aria-activedescendant, aria-disabled options
//   status        toasts, save indicator role=status
//   alert         failed writes, conflicts role=alert

const roleOf = (el) => el.getAttribute("role") ?? ({ NAV: "navigation", FORM: "form", DIALOG: "dialog", BUTTON: "button", UL: "list", LI: "listitem", MAIN: "main", ASIDE: "complementary", HEADER: "banner", FOOTER: "contentinfo" })[el.tagName] ?? null;

export function accessibleName(el) {
    const label = el.getAttribute("aria-label");
    if (label && label.trim()) return label.trim();
    const by = el.getAttribute("aria-labelledby");
    if (by) {
        const text = by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent?.trim() ?? "").filter(Boolean).join(" ");
        if (text) return text;
    }
    return "";
}

const ids = (value) => (value ?? "").split(/\s+/).filter(Boolean);

function needName(el, what, problems) {
    if (!accessibleName(el)) problems.push(`${what} has no accessible name (aria-label or aria-labelledby)`);
}

function checkTreeItems(root, itemRole, problems, what) {
    for (const item of root.querySelectorAll(`[role=${itemRole}]`)) {
        if (item.querySelector("[role=columnheader]") && !item.querySelector("[role=gridcell]")) continue;     // the header row of a grid
        const level = item.getAttribute("aria-level");
        if (!/^[1-9]\d*$/.test(level ?? "")) problems.push(`${what} item "${item.textContent.trim().slice(0, 20)}" needs aria-level (1, 2, ...)`);
        const expanded = item.getAttribute("aria-expanded");
        if (expanded !== null && expanded !== "true" && expanded !== "false") problems.push(`${what} item has aria-expanded="${expanded}" (must be true or false)`);
    }
}

const CHECKS = {
    treegrid(el, problems) {
        if (roleOf(el) !== "treegrid") problems.push(`expected role=treegrid, found ${roleOf(el)}`);
        needName(el, "the treegrid", problems);
        const rows = el.querySelectorAll("[role=row]");
        if (rows.length === 0) problems.push("a treegrid needs rows (role=row)");
        checkTreeItems(el, "row", problems, "treegrid");
        for (const row of el.querySelectorAll("[role=row]")) {
            if (row.querySelector(":scope > [role=gridcell], :scope > [role=columnheader], :scope > [role=rowheader]") === null) problems.push("a row has no gridcell, columnheader or rowheader");
        }
    },
    listbox(el, problems) {
        if (roleOf(el) !== "listbox") problems.push(`expected role=listbox, found ${roleOf(el)}`);
        needName(el, "the listbox", problems);
        const options = [...el.querySelectorAll("[role=option]")];
        for (const option of options) if (!option.id) problems.push("an option has no id (needed for aria-activedescendant)");
        const active = el.getAttribute("aria-activedescendant");
        if (active && !options.some((o) => o.id === active)) problems.push(`aria-activedescendant="${active}" is not an option of the listbox`);
        for (const child of el.children) if (roleOf(child) !== "option" && roleOf(child) !== "group") problems.push(`a listbox child has role ${roleOf(child)}; options only`);
    },
    sidebar(el, problems) {
        if (roleOf(el) !== "navigation") problems.push(`expected a navigation landmark, found ${roleOf(el)}`);
        needName(el, "the navigation", problems);
        const tree = el.querySelector("[role=tree]");
        if (!tree) { problems.push("the navigation must contain role=tree"); return; }
        if (!tree.querySelector("[role=treeitem]")) problems.push("the tree has no treeitem");
        checkTreeItems(tree, "treeitem", problems, "tree");
    },
    form(el, problems) {
        if (roleOf(el) !== "form") problems.push(`expected a form, found ${roleOf(el)}`);
        needName(el, "the form region", problems);
    },
    preview(el, problems) {
        if (roleOf(el) !== "dialog") problems.push(`expected role=dialog, found ${roleOf(el)}`);
        if (el.getAttribute("aria-modal") === "true") problems.push("the preview is non-modal: aria-modal must not be true");
        needName(el, "the preview", problems);
    },
    "modal-dialog"(el, problems) {
        const role = roleOf(el);
        if (role !== "dialog" && role !== "alertdialog") problems.push(`expected role=dialog or alertdialog, found ${role}`);
        if (el.getAttribute("aria-modal") !== "true") problems.push('a modal dialog needs aria-modal="true"');
        needName(el, "the dialog", problems);
        const described = el.getAttribute("aria-describedby");
        if (described && ids(described).some((id) => !el.ownerDocument.getElementById(id))) problems.push("aria-describedby points to a missing element");
    },
    menu(el, problems) {
        if (roleOf(el) !== "menu") problems.push(`expected role=menu, found ${roleOf(el)}`);
        needName(el, "the menu", problems);
        const items = el.querySelectorAll("[role=menuitem], [role=menuitemcheckbox], [role=menuitemradio]");
        if (items.length === 0) problems.push("a menu needs menuitems");
        for (const child of el.children) {
            const role = roleOf(child);
            if (!["menuitem", "menuitemcheckbox", "menuitemradio", "separator", "group"].includes(role)) problems.push(`a menu child has role ${role}; menuitems only`);
        }
    },
    combobox(el, problems) {
        if (roleOf(el) !== "combobox") problems.push(`expected role=combobox, found ${roleOf(el)}`);
        needName(el, "the combobox", problems);
        const expanded = el.getAttribute("aria-expanded");
        if (expanded !== "true" && expanded !== "false") problems.push("a combobox needs aria-expanded true or false");
        const popupId = el.getAttribute("aria-controls");
        const popup = popupId ? el.ownerDocument.getElementById(popupId) : null;
        if (expanded === "true") {
            if (!popup) { problems.push("an expanded combobox needs aria-controls pointing to its listbox"); return; }
            if (roleOf(popup) !== "listbox") problems.push(`the popup has role ${roleOf(popup)}; expected listbox`);
            const options = [...popup.querySelectorAll("[role=option]")];
            const active = el.getAttribute("aria-activedescendant");
            if (active && !options.some((o) => o.id === active)) problems.push(`aria-activedescendant="${active}" is not an option of the popup`);
            for (const option of options) {
                if (option.hasAttribute("disabled")) problems.push("a disabled option must use aria-disabled=\"true\" (and say why in its text)");
                if (option.getAttribute("aria-disabled") === "true" && !option.textContent.trim()) problems.push("a disabled option needs its reason in the option text");
            }
        }
    },
    status(el, problems) { if (roleOf(el) !== "status") problems.push(`expected role=status, found ${roleOf(el)}`); },
    alert(el, problems) { if (roleOf(el) !== "alert") problems.push(`expected role=alert, found ${roleOf(el)}`); }
};

export const ARIA_PATTERNS = Object.freeze(Object.keys(CHECKS));

// Returns a list of problems (strings); an empty list means the element follows the pattern.
export function checkAria(pattern, element) {
    if (!CHECKS[pattern]) throw new TypeError(`Unknown ARIA pattern: ${pattern}`);
    if (!element) return [`no element for pattern ${pattern}`];
    const problems = [];
    CHECKS[pattern](element, problems);
    return problems;
}
