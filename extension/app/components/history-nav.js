// Back and Forward through the visited items (feature 4.10): two buttons in the editor header and Alt+Left / Alt+Right.
// The history itself lives in core/visit-history (through location-sync); this only shows it and acts.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

const REFRESH = [EVENTS.TODO_SELECTED, EVENTS.TODO_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED];

// host: the editor area (the buttons go below its heading); sync: components/location-sync; announce(text).
export function createHistoryNav({ host, sync, events, announce, doc = document }) {
    const back = h("button", { type: "button", class: "history-back", "aria-label": t("historyBack"), title: `${t("historyBack")} (Alt+←)`, onclick: () => go(-1) }, "‹");
    const forward = h("button", { type: "button", class: "history-forward", "aria-label": t("historyForward"), title: `${t("historyForward")} (Alt+→)`, onclick: () => go(1) }, "›");
    const bar = h("div", { class: "editor-nav", role: "group", "aria-label": t("historyLabel") }, back, forward);
    const heading = host.querySelector("h2");
    if (heading) heading.after(bar); else host.prepend(bar);

    function paint() {
        back.disabled = !sync.history.canBack();
        forward.disabled = !sync.history.canForward();
    }

    function go(direction) {
        if (!sync.walk(direction)) return false;
        announce(t(direction < 0 ? "historyWentBack" : "historyWentForward"));
        paint();
        return true;
    }

    // Alt+Left / Alt+Right; only when there is somewhere to go (otherwise the browser keeps its own meaning of the keys).
    const onKey = (event) => {
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        if (direction < 0 ? !sync.history.canBack() : !sync.history.canForward()) return;
        event.preventDefault();
        go(direction);
    };
    doc.addEventListener("keydown", onKey);
    for (const name of REFRESH) events.on(name, paint);
    paint();
    return { paint, go, element: bar, destroy: () => doc.removeEventListener("keydown", onKey) };
}
