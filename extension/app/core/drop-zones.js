// The zones of an item that is a drop target (features 6.3 and 6.5): the outer quarters are the top and bottom edge (they reorder), the
// middle half is the item itself (it opens the menu). Pure, so it can be tested without a DOM.
export const EDGE_FRACTION = 0.25;

// y: the pointer's distance from the top of the element; height: the element's height.
export function zoneOfPosition(y, height) {
    if (!(height > 0)) return "middle";
    const ratio = y / height;
    if (ratio < EDGE_FRACTION) return "top";
    if (ratio > 1 - EDGE_FRACTION) return "bottom";
    return "middle";
}
