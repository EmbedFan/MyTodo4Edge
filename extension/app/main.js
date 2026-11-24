import { AppController } from "./core/app-controller.js";
import { createChromeAdapter } from "./core/chrome-adapter.js";
import { initLayout } from "./core/layout.js";
import { StorageManager } from "./managers/storage-manager.js";
import { SettingsManager } from "./managers/settings-manager.js";
import { createNotifier, createSaveStatus } from "./components/toast.js";
import { createErrorHandler } from "./core/error-handler.js";
import { mountHintStrip } from "./components/hint-strip.js";
import { bindUndoControls } from "./components/undo-controls.js";
import { renderSafeMode as renderSafeModeScreen } from "./components/safe-mode.js";
import { UndoManager } from "./managers/undo-manager.js";
import { eventBus } from "./core/event-bus.js";
import { EVENTS } from "./core/constants.js";
import { downloadTextFile } from "./utils/dom-utils.js";
import { newId } from "./utils/id-utils.js";
import { t, tPlural, translateDocument } from "./utils/i18n.js";

translateDocument();
initLayout(document.getElementById("app-body"));

const writerId = newId();
const storage = new StorageManager(createChromeAdapter(writerId), { writerId });
const settings = new SettingsManager(storage);
const controller = new AppController({ storage, settings });

// Messages for the user: toasts, banners, screen-reader announcements and the save status.
const notifier = createNotifier();
const saveStatus = createSaveStatus(document.getElementById("save-status"));
storage.onCommit(() => { saveStatus.set("saved"); if (notifier.hasBanner("failed-write")) notifier.closeBanner("failed-write"); });
const errors = createErrorHandler({ notifier });
errors.install();
storage.onWriteFailed(({ retry }) => {
    // A write that failed because the extension was updated is not a "could not save" case: show the update banner instead.
    if (!errors.checkContext()) return;
    saveStatus.set("failed");
    notifier.failedWrite({ retry });
});
eventBus.on(EVENTS.STORAGE_SYNCED, () => notifier.announce(t("announceUpdatedElsewhere")));

function renderStatus() {
    document.getElementById("status-counts").textContent = tPlural("itemCount", Object.keys(storage.getAllTodos()).length);
}

function renderReady() {
    renderStatus();
    if (Object.keys(storage.getAllTodos()).length === 0) {
        document.querySelector("#area-workspace .placeholder").textContent = t("workspaceEmpty");
    }
    storage.attachPageLifecycle();
    mountHintStrip({ host: document.getElementById("banners"), settings, events: eventBus, announce: notifier.announce });
    bindUndoControls({
        elements: { undoButton: document.getElementById("undo"), historyButton: document.getElementById("undo-history"), menu: document.getElementById("undo-menu") },
        undo: new UndoManager(storage), storage, events: eventBus, announce: notifier.announce
    });
}

function renderSafeMode(result) {
    renderSafeModeScreen(document.getElementById("app"), {
        result,
        hasBackup: storage.getBackup() !== null,
        actions: {
            exportRaw: async () => JSON.stringify(await controller.readRaw(), null, 2),
            download: downloadTextFile,
            startEmpty: () => controller.startEmpty(),
            restoreBackup: () => controller.restoreBackup(),
            reload: () => location.reload()
        }
    });
}

const result = await controller.startup();
if (result.mode === "ready") {
    renderReady();
    // A check that was slow last time runs after the first render.
    if (result.deferredCheck) setTimeout(() => result.deferredCheck().then(renderStatus), 0);
} else {
    renderSafeMode(result);
}
