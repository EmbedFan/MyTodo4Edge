// Offers recovered unsaved text at the start (feature 2.11, AC-58): one banner per recovery entry.
//   item still there and unchanged   "Recovered unsaved text for “…”. [Restore] [Discard]"
//   item deleted or changed since    says so and offers [Restore as a new item] [Copy text] [Discard]; it never overwrites
// Restore applies the text to the item; every button that ends the offer also removes the entry.
import { EVENTS } from "../core/constants.js";
import { t } from "../utils/i18n.js";

const textOf = (entry) => (entry.fields.comments === "" ? entry.fields.title : `${entry.fields.title}\n\n${entry.fields.comments}`);

// recovery: RecoveryManager; todos: TodoManager; notifier: { banner, toast, announce }; events: the event bus.
// Resolves to the entries that were offered. clipboard: tests replace navigator.clipboard.
export async function mountRecoveryOffers({ recovery, todos, notifier, events, clipboard = globalThis.navigator?.clipboard }) {
    await recovery.expire();
    const entries = recovery.list();

    for (const entry of entries) {
        const item = todos.get(entry.itemId);
        const unchanged = item !== null && item.modifiedAt === entry.baseModifiedAt;
        const title = entry.title || entry.fields.title;
        const id = `recovery-${entry.itemId}`;

        const discard = { label: t("recoveryDiscard"), onClick: async () => { await recovery.remove(entry.itemId); } };
        const restoreAsNew = {
            label: t("recoveryRestoreNew"), primary: true,
            onClick: async () => {
                const outcome = await todos.create({ groupId: entry.groupId, ...entry.fields });
                if (!outcome.ok) { notifier.announce(t("restoreFailed"), { assertive: true }); return false; }
                await recovery.remove(entry.itemId);
                events.emit(EVENTS.TODO_SELECTED, { id: outcome.todo.id, focusTitle: false });
                notifier.toast({ key: "recovered", message: t("recoveredAsNew", [outcome.todo.title]) });
            }
        };
        const copyText = {
            label: t("recoveryCopyText"),
            onClick: async () => {
                try { await clipboard.writeText(textOf(entry)); notifier.announce(t("urlCopied")); } catch { notifier.announce(t("urlCopyFailed"), { assertive: true }); }
                return false;                                   // the offer stays until the user decides
            }
        };

        if (unchanged) {
            notifier.banner({
                id, message: t("recoveryOffer", [title]), dismissible: false,
                actions: [{
                    label: t("recoveryRestore"), primary: true,
                    onClick: async () => {
                        const outcome = await todos.update(entry.itemId, entry.fields);
                        if (!outcome.ok) { notifier.announce(t("restoreFailed"), { assertive: true }); return false; }
                        await recovery.remove(entry.itemId);
                        events.emit(EVENTS.TODO_SELECTED, { id: entry.itemId, focusTitle: false });
                        notifier.toast({ key: "recovered", message: t("recoveredToast", [title]) });
                    }
                }, discard]
            });
        } else {
            notifier.banner({
                id, role: "status", dismissible: false,
                message: t(item === null ? "recoveryOfferDeleted" : "recoveryOfferChanged", [title]),
                actions: [restoreAsNew, copyText, discard]
            });
        }
    }
    return entries;
}
