// Focus helpers and the focus rules of plan section 5 ("Screen reader support"):
//  - after a delete, focus moves to the next item, or the previous one, or the list when it is empty
//  - after an undo, focus goes to the restored item
//  - after a dialog or the preview closes, focus returns to the element that opened it (dialog-base.js)
//  - after a search, focus stays in the search box and the number of results is announced
import { tPlural } from "./i18n.js";

export const FOCUSABLE_SELECTOR = [
    "a[href]", "button:not([disabled])", "input:not([disabled]):not([type=hidden])", "select:not([disabled])", "textarea:not([disabled])",
    "summary", "[contenteditable=true]", "[tabindex]:not([tabindex='-1'])"
].join(",");

// Focusable, visible descendants in document order.
export function getFocusable(container) {
    return [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter((el) => !el.hidden && !el.closest("[hidden]") && el.getClientRects().length > 0);
}

// Makes a non-interactive element (a list container, a dialog) able to take focus from code.
export function makeFocusable(element) {
    if (!element.hasAttribute("tabindex")) element.setAttribute("tabindex", "-1");
    return element;
}

// Which of the remaining items gets the focus after the item at `removedIndex` was removed:
// the item that moved into its place (the next one), else the last one (the previous one), else -1 (the list itself).
export function pickIndexAfterRemoval(removedIndex, remainingCount) {
    if (remainingCount <= 0) return -1;
    return Math.min(Math.max(removedIndex, 0), remainingCount - 1);
}

// items: the remaining item elements after the removal, in order; fallback: the list element.
// Returns the element that received the focus.
export function focusAfterRemoval({ items, removedIndex, fallback }) {
    const index = pickIndexAfterRemoval(removedIndex, items.length);
    const target = index === -1 ? makeFocusable(fallback) : items[index];
    target.focus();
    return target;
}

// After an undo the restored item gets the focus.
export function focusRestored(element) {
    element.focus();
    return element;
}

// After a search the focus stays where it is (the search box); the result count is announced politely.
export function announceResultCount(announce, count) {
    announce(tPlural("searchResults", count, [count]));
}
