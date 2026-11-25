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
import { TodoManager } from "./managers/todo-manager.js";
import { createTodoTable } from "./components/todo-table.js";
import { createViewToolbar } from "./components/view-toolbar.js";
import { createTodoTiles } from "./components/todo-tiles.js";
import { createWorkspaceViews } from "./components/workspace-views.js";
import { createViewLayout } from "./core/view-layout.js";
import { createEditor } from "./components/todo-editor.js";
import { bindNewTodo } from "./components/new-todo.js";
import { createDeleteFlow } from "./components/delete-flow.js";
import { createDuplicateFlow } from "./components/duplicate-flow.js";
import { RecoveryManager } from "./managers/recovery-manager.js";
import { bindTabTitle } from "./components/tab-title.js";
import { GroupManager } from "./managers/group-manager.js";
import { createActiveView } from "./core/active-view.js";
import { itemsInView } from "./core/views.js";
import { createSidebar } from "./components/sidebar.js";
import { createMoveFlow } from "./components/move-flow.js";
import { openSettingsDialog } from "./components/settings-dialog.js";
import { bindTheme } from "./core/theme-apply.js";
import { ImportExportManager } from "./managers/import-export-manager.js";
import { createExportFlow } from "./components/export-flow.js";
import { createImportFlow } from "./components/import-flow.js";
import { createRestoreFlow, watchRestore } from "./components/restore-flow.js";
import { openImportResultDialog } from "./components/import-result-dialog.js";
import { createExportReminder } from "./components/export-reminder.js";
import { createAboutSections } from "./components/about-section.js";
import { createDataSection } from "./components/data-section.js";
import { mountRecoveryOffers } from "./components/recovery-offers.js";
import { openDeleteParentDialog } from "./components/delete-parent-dialog.js";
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
// The editor owns the indicator while it holds unsaved edits; any other commit means "saved".
let editor = null;
storage.onCommit(() => { if (!editor?.isDirty()) saveStatus.set("saved"); if (notifier.hasBanner("failed-write")) notifier.closeBanner("failed-write"); });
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

const undo = new UndoManager(storage);

function mountItems() {
    const todos = new TodoManager(storage, settings);
    const recovery = new RecoveryManager(storage);
    const workspace = document.getElementById("area-workspace");
    workspace.querySelector(".placeholder")?.remove();
    const groups = new GroupManager(storage);
    const activeView = createActiveView({ storage, settings });
    const viewLayout = createViewLayout({ settings, activeView, events: eventBus });
    const toolbar = createViewToolbar({ host: workspace, viewLayout, events: eventBus, settings, announce: notifier.announce });
    const tableHost = document.createElement("div");
    const tilesHost = document.createElement("div");
    workspace.append(tableHost, tilesHost);
    const source = () => itemsInView(storage.getAllTodos(), activeView.key(), storage.getGroups());
    const table = createTodoTable({ host: tableHost, todos, storage, events: eventBus, viewLayout, nested: true, source, onHeaderMenu: (event, anchor) => toolbar.openColumnsMenu(event.type === "contextmenu" ? { x: event.clientX, y: event.clientY } : anchor, anchor) });
    const tiles = createTodoTiles({ host: tilesHost, todos, storage, events: eventBus, viewLayout, settings, activeView, source });
    const list = createWorkspaceViews({ table, tiles, tableHost, tilesHost, viewLayout, events: eventBus });
    createSidebar({ host: document.getElementById("area-sidebar"), appBody: document.getElementById("app-body"), storage, settings, groups, activeView, events: eventBus, undo, notifier });
    let deleteFlow = null;
    let duplicateFlow = null;
    let tabTitle = null;
    let moveFlow = null;
    editor = createEditor({ host: document.getElementById("area-editor"), appBody: document.getElementById("app-body"), todos, settings, events: eventBus, announce: notifier.announce, saveStatus, notifier, recovery, groups, onMove: (id, groupId) => moveFlow.run(id, groupId), onChange: () => tabTitle?.update(), onDelete: (id, options) => deleteFlow.run(id, options), onDuplicate: (id, options) => duplicateFlow.run(id, options) });
    moveFlow = createMoveFlow({ todos, groups, storage, list, editor, notifier, undo, events: eventBus, activeView });
    duplicateFlow = createDuplicateFlow({ todos, storage, list, editor, notifier, undo, events: eventBus });
    // The "view" in the tab title is the active group or view; it follows renames and view changes.
    tabTitle = bindTabTitle({ editor, todos, viewName: () => activeView.name() });
    for (const name of [EVENTS.VIEW_CHANGED, EVENTS.GROUP_UPDATED, EVENTS.SETTINGS_CHANGED, EVENTS.STORAGE_SYNCED]) eventBus.on(name, () => tabTitle.update());
    deleteFlow = createDeleteFlow({ todos, storage, list, notifier, undo, events: eventBus, chooseChildMode: (todo, counts, options) => openDeleteParentDialog({ todos, todo, counts, ...options }) });
    // The item count follows every change, also from other tabs and from undo.
    for (const name of [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED]) eventBus.on(name, renderStatus);

    bindNewTodo({ button: document.getElementById("new-todo"), todos, list, storage, notifier, activeGroupId: () => activeView.groupId() });
    // Unsaved text that a conflict or a failed save left behind is offered once the list is there (AC-58).
    const gear = document.getElementById("settings");
    gear.disabled = false;
    const importExport = new ImportExportManager(storage);
    const exportFlow = createExportFlow({ manager: importExport, editor, notifier });
    const restoreFlow = createRestoreFlow({ manager: importExport, editor, notifier });
    const importFlow = createImportFlow({ manager: importExport, editor, notifier, events: eventBus, showResult: ({ outcome, opener }) => openImportResultDialog({ outcome, todos, groups, restoreFlow, opener }) });
    watchRestore({ storage, events: eventBus, notifier });
    createExportReminder({ host: document.getElementById("status-export"), manager: importExport, settings, events: eventBus, exportFlow });
    const dataSection = createDataSection({ flows: { exportFlow, importFlow, restoreFlow }, manager: importExport, events: eventBus });
    gear.addEventListener("click", () => openSettingsDialog({ settings, groups, events: eventBus, announce: notifier.announce, opener: gear, extraSections: [dataSection, ...createAboutSections({ storage, errors })] }));
    mountRecoveryOffers({ recovery, todos, notifier, events: eventBus }).catch((error) => console.warn("recovery offers failed", error?.name));
}

function renderReady() {
    bindTheme({ settings, events: eventBus });
    renderStatus();
    mountItems();
    storage.attachPageLifecycle();
    mountHintStrip({ host: document.getElementById("banners"), settings, events: eventBus, announce: notifier.announce });
    bindUndoControls({
        elements: { undoButton: document.getElementById("undo"), historyButton: document.getElementById("undo-history"), menu: document.getElementById("undo-menu") },
        undo, storage, events: eventBus, announce: notifier.announce, beforeUndo: () => editor.flushForOperation()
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
            // The same function as Settings -> Data -> Restore, without keeping the (damaged) current data as a backup.
            restoreBackup: () => new ImportExportManager(storage).restoreBackup({ keepCurrentAsBackup: false, check: false }),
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
