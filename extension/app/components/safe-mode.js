// The safe-mode screen (plan 14.4): shown when the stored data cannot be read, is not valid, comes from a newer
// version or could not be migrated. It explains in plain words what happened and offers three ways forward.
// Nothing is changed or deleted until the user confirms. All text comes from messages.json and is set as text.
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

const REASON_KEYS = { unreadable: "safeModeReasonUnreadable", invalid: "safeModeReasonInvalid", newer: "safeModeReasonNewer", migration: "safeModeReasonMigration" };

const pad = (n) => String(n).padStart(2, "0");

// my-todo-raw-data-YYYY-MM-DD-HHmm.json (local time)
export function rawExportFileName(date) {
    return `my-todo-raw-data-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`;
}

// container: the element whose content is replaced.
// options.result: what AppController.startup returned ({ mode: "safe", reason, problems?, total? }).
// options.hasBackup: a backup copy exists; options.actions:
//   { exportRaw(): Promise<string>, download(fileName, text), startEmpty(): Promise, restoreBackup?(): Promise<{ok}>, reload() }
// "Restore from the last backup" appears only when a backup exists and restoreBackup is provided.
export function renderSafeMode(container, { result, hasBackup, actions, now = () => new Date() }) {
    const reason = REASON_KEYS[result.reason] ? result.reason : "invalid";
    const canRestore = Boolean(hasBackup && actions.restoreBackup);

    const status = h("p", { id: "safe-status", role: "status", class: "safe-mode-status" });
    const error = h("p", { id: "safe-error", role: "alert", class: "safe-mode-error" });
    const confirmBox = h("div", { class: "safe-mode-confirm", role: "group", "aria-labelledby": "safe-confirm-text", hidden: true });
    const buttons = [];
    let opener = null;

    const setBusy = (busy) => {
        section.setAttribute("aria-busy", String(busy));
        for (const b of [...buttons, ...confirmBox.querySelectorAll("button")]) b.disabled = busy;
    };
    const showError = (key) => { status.textContent = ""; error.textContent = t(key); };
    const showStatus = (text) => { error.textContent = ""; status.textContent = text; };

    const closeConfirm = () => {
        confirmBox.hidden = true;
        confirmBox.replaceChildren();
        opener?.focus();
        opener = null;
    };

    // Asks before anything is replaced. Cancel has the focus: the safe default.
    const askToConfirm = (openerButton, messageKey, extraKey, run) => {
        opener = openerButton;
        status.textContent = "";
        error.textContent = "";
        const cancel = h("button", { type: "button", onclick: closeConfirm }, t("safeModeCancel"));
        const confirm = h("button", { type: "button", class: "primary", onclick: async () => {
            setBusy(true);
            try { await run(); } catch { showError("safeModeActionFailed"); closeConfirm(); } finally { setBusy(false); }
        } }, t("safeModeConfirm"));
        confirmBox.replaceChildren(
            h("p", { id: "safe-confirm-text" }, t(messageKey), extraKey ? ` ${t(extraKey)}` : ""),
            h("div", { class: "dialog-actions" }, cancel, confirm)
        );
        confirmBox.hidden = false;
        cancel.focus();
    };
    confirmBox.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.stopPropagation(); closeConfirm(); } });

    const exportButton = h("button", { type: "button", onclick: async () => {
        setBusy(true);
        try {
            const text = await actions.exportRaw();
            const name = rawExportFileName(now());
            actions.download(name, text);
            showStatus(t("safeModeExported", [name]));
        } catch {
            showError("safeModeExportFailed");
        } finally { setBusy(false); }
    } }, t("safeModeExport"));

    const emptyButton = h("button", { type: "button", onclick: () => askToConfirm(emptyButton, "safeModeConfirmEmpty", hasBackup ? "safeModeConfirmEmptyReplacesBackup" : null, async () => {
        await actions.startEmpty();
        actions.reload();
    }) }, t("safeModeStartEmpty"));

    const restoreButton = canRestore ? h("button", { type: "button", onclick: () => askToConfirm(restoreButton, "safeModeConfirmRestore", null, async () => {
        const outcome = await actions.restoreBackup();
        if (outcome?.ok) actions.reload();
        else { showError("safeModeRestoreFailed"); closeConfirm(); }
    }) }, t("safeModeRestore")) : null;

    buttons.push(...[restoreButton, exportButton, emptyButton].filter(Boolean));

    const problems = result.problems ?? [];
    const details = problems.length > 0 || result.error
        ? h("details", { class: "safe-mode-details" },
            h("summary", {}, t("safeModeDetails")),
            result.total ? h("p", {}, t("safeModeProblemCount", [String(result.total)])) : null,
            h("ul", {}, problems.map((p) => h("li", {}, [p.where, p.id, p.field, p.code].filter(Boolean).join(" · ")))),
            result.error ? h("p", {}, `${result.error.name ?? "Error"}${result.error.code ? ` (${result.error.code})` : ""}`) : null)
        : null;

    const section = h("section", { class: "safe-mode", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "safe-title", "aria-describedby": "safe-desc", tabindex: "-1" },
        h("h1", { id: "safe-title" }, t("safeModeTitle")),
        h("p", { id: "safe-desc" }, t(REASON_KEYS[reason]), " ", t("safeModeNothingChanged")),
        details,
        h("div", { class: "safe-mode-actions" }, buttons),
        confirmBox, status, error);

    container.replaceChildren(section);
    section.focus();
    return { element: section };
}
