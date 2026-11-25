// Opens the help page (FEAT-0001) from the header button and from the F1 key. The page opens in a new tab of the extension; the
// application tab keeps its state. F1 without a modifier key replaces the browser's own help page.
export const HELP_URL = "help.html";

// button: the header button (or null); open(url): tests replace the real window.open; doc: where the key is listened for.
// Returns a function that removes the listeners.
export function bindHelp({ button = null, open = (url) => window.open(url, "_blank", "noopener,noreferrer"), doc = document } = {}) {
    const onClick = () => open(HELP_URL);
    const onKey = (event) => {
        if (event.key !== "F1" || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.defaultPrevented) return;
        event.preventDefault();
        open(HELP_URL);
    };
    button?.addEventListener("click", onClick);
    doc.addEventListener("keydown", onKey);
    return () => { button?.removeEventListener("click", onClick); doc.removeEventListener("keydown", onKey); };
}
