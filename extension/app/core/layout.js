// Draggable (and keyboard-resizable) separators between the application areas.
// Widths are kept in CSS variables on .app-body and reported to onResize when a change ends (the caller saves them in uiState,
// feature 4.7); restore() applies saved widths. The sidebar is called "navigation" in uiState.

const LIMITS = { sidebar: [140, 480], editor: [260, 900], related: [160, 480] };
const STEP = 16;

// The names of the areas in uiState.panelWidths.
export const PANEL_KEYS = Object.freeze({ sidebar: "navigation", editor: "editor", related: "related" });

export const clampWidth = (target, width) => Math.min(LIMITS[target][1], Math.max(LIMITS[target][0], Math.round(width)));

// onResize(panelKey, width): called when a drag ends and after each key step.
export function initLayout(body, { onResize = () => {} } = {}) {
    const apply = (target, width) => {
        const clamped = clampWidth(target, width);
        body.style.setProperty(`--w-${target}`, `${clamped}px`);
        return clamped;
    };
    const widthOf = (target) => document.getElementById(`area-${target}`).getBoundingClientRect().width;

    for (const separator of body.querySelectorAll(".separator")) {
        const target = separator.dataset.target;
        // The sidebar grows to the right; the editor and related panel grow to the left.
        const direction = target === "sidebar" ? 1 : -1;

        separator.addEventListener("pointerdown", (event) => {
            const startX = event.clientX;
            const startWidth = widthOf(target);
            separator.setPointerCapture(event.pointerId);
            const move = (e) => apply(target, startWidth + direction * (e.clientX - startX));
            const stop = () => {
                onResize(PANEL_KEYS[target], Math.round(widthOf(target)));
                separator.removeEventListener("pointermove", move);
                separator.removeEventListener("pointerup", stop);
                separator.removeEventListener("pointercancel", stop);
            };
            separator.addEventListener("pointermove", move);
            separator.addEventListener("pointerup", stop);
            separator.addEventListener("pointercancel", stop);
        });

        separator.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const sign = event.key === "ArrowRight" ? 1 : -1;
            onResize(PANEL_KEYS[target], apply(target, widthOf(target) + sign * direction * STEP));
        });
    }

    // Saved widths (missing, null or invalid values are ignored).
    return {
        restore(widths = {}) {
            for (const [target, key] of Object.entries(PANEL_KEYS)) { const width = widths?.[key]; if (Number.isFinite(width)) apply(target, width); }
        }
    };
}
