// The one-time hint strip of the first start (plan 14.4 "First start"):
//   "Create your first TODO. Right-click an item to preview it; Shift+right-click or ... for actions. [Got it]"
// It is shown while settings.hintsDismissed is false, is a status region with one keyboard-operable button, and after
// "Got it" it never returns: the choice is saved through the SettingsManager (a transaction, not undoable). When
// another tab dismisses it, it disappears here too. Text comes from messages.json and is set as text.
import { EVENTS } from "../core/constants.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

// host: the element the strip goes into (the banner area). settings: SettingsManager. events: the event bus.
// Returns { element | null, destroy(), isShown() }.
export function mountHintStrip({ host, settings, events, announce = () => {}, onDismissed = null }) {
    let element = null;
    let busy = false;

    const remove = () => { element?.remove(); element = null; };

    function show() {
        if (element) return;
        const button = h("button", { type: "button", class: "primary", onclick: dismiss }, t("hintGotIt"));
        element = h("div", { class: "banner banner-status hint-strip", role: "status", id: "hint-strip" },
            h("span", { class: "banner-text" }, t("hintStripText")),
            h("span", { class: "banner-actions" }, button));
        host.append(element);
    }

    async function dismiss() {
        if (busy || !element) return;
        busy = true;
        const button = element.querySelector("button");
        button.disabled = true;
        try {
            const result = await settings.set("hintsDismissed", true);
            if (result.ok) {
                remove();
                announce(t("hintDismissed"));
                onDismissed?.();
            } else {
                button.disabled = false;
            }
        } catch {
            // A failed write shows the "Could not save" banner (StorageManager.onWriteFailed); the strip stays and can be tried again.
            if (element) element.querySelector("button").disabled = false;
        } finally {
            busy = false;
        }
    }

    // Settings changed here or in another tab.
    const refresh = () => {
        if (settings.get("hintsDismissed") === true) remove();
        else show();
    };
    const off = events.on(EVENTS.SETTINGS_CHANGED, refresh);
    refresh();

    return {
        get element() { return element; },
        isShown: () => element !== null,
        destroy() { off(); remove(); }
    };
}
