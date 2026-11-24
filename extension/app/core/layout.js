// Draggable (and keyboard-resizable) separators between the application areas.
// Widths are kept in CSS variables on .app-body; saving them in uiState comes with feature 1.9.

const LIMITS = { sidebar: [140, 480], editor: [260, 900], related: [160, 480] };
const STEP = 16;

export function initLayout(body) {
    const apply = (target, width) => {
        const [min, max] = LIMITS[target];
        const clamped = Math.min(max, Math.max(min, Math.round(width)));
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
            apply(target, widthOf(target) + sign * direction * STEP);
        });
    }
}
