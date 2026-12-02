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
import { createFindBar } from "./components/find-bar.js";
import { createPreview } from "./components/todo-preview.js";
import { createItemMenu } from "./components/item-menu.js";
import { createBreadcrumb } from "./components/breadcrumb.js";
import { createLocationSync } from "./components/location-sync.js";
import { createHistoryNav } from "./components/history-nav.js";
import { groupViewKey } from "./core/views.js";
import { createOverviewView } from "./components/overview-view.js";
import { createStatusCounts } from "./components/status-counts.js";
import { createItemPicker } from "./components/item-picker.js";
import { createEditorRelations } from "./components/editor-relations.js";
import { createRelatedItems } from "./components/related-items.js";
import { createRevalidation } from "./components/revalidation.js";
import { createDragDrop } from "./components/drag-drop.js";
import { createDropActions } from "./components/drop-actions.js";
import { RelationshipManager } from "./managers/relationship-manager.js";
import { createEmptyState } from "./components/empty-state.js";
import { SearchManager } from "./managers/search-manager.js";
import { createFindPipeline, createFindState } from "./core/find-state.js";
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
import { bindHelp } from "./components/help-launcher.js";
import { newId } from "./utils/id-utils.js";
import { t, tPlural, translateDocument } from "./utils/i18n.js";

translateDocument();
bindHelp({ button: document.getElementById("help") });          // the Help button and F1 work at any time, also before the data is ready
const panels = initLayout(document.getElementById("app-body"), { onResize: (key, width) => settings.setUiState({ panelWidths: { ...settings.getUiState().panelWidths, [key]: width } }) });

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

let statusView = null;
function renderStatus() {
    if (statusView) { statusView.render(); return; }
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
    const find = createFindState({ settings, events: eventBus });          // before the drop actions below, which read it
    // Drag and drop (Epic 6): the base, and the actions that connect it to the rules and the managers.
    const rel = new RelationshipManager(storage, todos);
    const dnd = createDragDrop({ announce: notifier.announce });
    const drops = createDropActions({ dnd, storage, viewLayout, find, flows: { get move() { return moveFlow; } }, groups, rel, notifier, undo, events: eventBus, announce: notifier.announce });
    drops.stripTarget(document.getElementById("area-sidebar"), () => document.getElementById("app-body").dataset.sidebar === "collapsed");
    const tableHost = document.createElement("div");
    const tilesHost = document.createElement("div");
    tableHost.className = tilesHost.className = "view-host";
    workspace.append(tableHost, tilesHost);
    let list = null;
    let duplicateFlow = null;
    let sync = null;
    const breadcrumb = createBreadcrumb({ storage, onGroup: (id) => activeView.set(groupViewKey(id)), onItem: (id) => sync.follow(id) });
    const preview = createPreview({ storage, breadcrumb, onEdit: (id) => list.select(id, { focusTitle: true }), onDuplicate: (id, opener) => duplicateFlow.run(id, { opener }), onOpenItem: (id) => sync.follow(id) });
    const onPreview = (id, at, opener) => preview.open(id, { at, opener });
    let deleteFlow = null;
    const onDelete = (id, opener) => deleteFlow.run(id, { opener });
    let itemMenu = null;
    const onActionMenu = (id, at, opener) => itemMenu.open(id, at, opener);
    const searchManager = new SearchManager(storage, { events: eventBus });
    const pipeline = createFindPipeline({ storage, search: searchManager, find, activeView });
    // The item picker for the editor sections and the delete-parent dialog (it uses the same search as the find bar).
    const makePicker = (options) => createItemPicker({ storage, search: searchManager, rel, announce: notifier.announce, wordStart: () => find.get().wordStart, ...options });
    const source = pipeline.source;
    const table = createTodoTable({ host: tableHost, todos, storage, events: eventBus, viewLayout, nested: true, emptyKey: null, onPreview, onActionMenu, onDelete, dragSource: (el, id) => drops.source(el, id), dropTarget: (el, id) => drops.itemTarget(el, id), source, rowsFor: (items, layout) => pipeline.rowsFor(items, layout, { nested: true }), onHeaderMenu: (event, anchor) => toolbar.openColumnsMenu(event.type === "contextmenu" ? { x: event.clientX, y: event.clientY } : anchor, anchor) });
    const tiles = createTodoTiles({ host: tilesHost, todos, storage, events: eventBus, viewLayout, settings, activeView, emptyKey: null, onPreview, onActionMenu, onDelete, dragSource: (el, id) => drops.source(el, id), dropTarget: (el, id) => drops.itemTarget(el, id), source, rowsFor: (items, layout) => pipeline.rowsFor(items, layout, { nested: false }) });
    createFindBar({ input: document.getElementById("search"), filterHost: workspace, find, pipeline, storage, activeView, notifier, events: eventBus });
    createEmptyState({ host: workspace, find, pipeline, events: eventBus, onNew: () => document.getElementById("new-todo").click(), focusSearch: () => document.getElementById("search").focus() });
    statusView = createStatusCounts({ element: document.getElementById("status-counts"), pipeline, settings, activeView, events: eventBus });
    list = createWorkspaceViews({ table, tiles, tableHost, tilesHost, viewLayout, events: eventBus });
    // An overview group shows the KEY blocks instead of the table or tiles; a header jumps to the item in its own group.
    const openFromOverview = (id) => {
        const todo = storage.getTodo(id);
        if (!todo) return;
        activeView.set(groupViewKey(todo.groupId));
        const expanded = new Set(viewLayout.get().expanded);                       // a subitem must be visible in the tree
        const all = storage.getAllTodos();
        for (let parent = all[todo.parentId], seen = new Set(); parent && !seen.has(parent.id); parent = all[parent.parentId]) { seen.add(parent.id); expanded.add(parent.id); }
        viewLayout.patch({ expanded });
        sync.follow(id);
        list.focusItem(id);
    };
    createOverviewView({ host: workspace, storage, activeView, find, pipeline, events: eventBus, onOpen: openFromOverview, newButton: document.getElementById("new-todo") });
    createSidebar({ dropHooks: { entry: (item, key) => { drops.sidebarTarget(item, key); drops.groupSource(item, key); } }, host: document.getElementById("area-sidebar"), appBody: document.getElementById("app-body"), storage, settings, groups, activeView, events: eventBus, undo, notifier });
    let tabTitle = null;
    let moveFlow = null;
    sync = createLocationSync({ activeView, settings, storage, list, events: eventBus, notifier,
        isHidden: (id) => { const visible = pipeline.visible(pipeline.source()); return visible !== null && !visible.has(id); }, clearFind: () => find.clearAll() });
    createRevalidation({ activeView, storage, find, events: eventBus, notifier });
    // The panel on the right: subitems, linked items and the items of the open item's group; choosing one does not change the active group.
    createRelatedItems({ host: document.getElementById("area-related"), storage, search: searchManager, events: eventBus, settings, onSelect: (id) => eventBus.emit(EVENTS.TODO_SELECTED, { id }), onPreview, onActionMenu, dragSource: (el, id) => drops.source(el, id), dropTarget: (el, id) => drops.itemTarget(el, id, { panel: true }), announce: notifier.announce, wordStart: () => find.get().wordStart });
    createHistoryNav({ host: document.getElementById("area-editor"), sync, events: eventBus, announce: notifier.announce });
    const relations = (todo) => createEditorRelations({ todo, storage, rel, makePicker, events: eventBus, announce: notifier.announce, onOpen: (id) => sync.follow(id), notifier, undo, dropZone: (el, itemId, kind) => drops.editorZone(el, itemId, kind) });
    editor = createEditor({ breadcrumb, relations, host: document.getElementById("area-editor"), appBody: document.getElementById("app-body"), todos, settings, events: eventBus, announce: notifier.announce, saveStatus, notifier, recovery, groups, onMove: (id, groupId) => moveFlow.run(id, groupId), onChange: () => tabTitle?.update(), onDelete: (id, options) => deleteFlow.run(id, options), onDuplicate: (id, options) => duplicateFlow.run(id, options) });
    moveFlow = createMoveFlow({ todos, groups, storage, list, editor, notifier, undo, events: eventBus, activeView });
    duplicateFlow = createDuplicateFlow({ todos, storage, list, editor, notifier, undo, events: eventBus });
    // The "view" in the tab title is the active group or view; it follows renames and view changes.
    tabTitle = bindTabTitle({ editor, todos, viewName: () => activeView.name() });
    for (const name of [EVENTS.VIEW_CHANGED, EVENTS.GROUP_UPDATED, EVENTS.SETTINGS_CHANGED, EVENTS.STORAGE_SYNCED]) eventBus.on(name, () => tabTitle.update());
    deleteFlow = createDeleteFlow({ todos, storage, list, notifier, undo, events: eventBus, chooseChildMode: (todo, counts, options) => openDeleteParentDialog({ todos, todo, counts, makePicker: (picker) => makePicker({ mode: "custom", ...picker }), ...options }) });
    itemMenu = createItemMenu({ todos, storage, list, viewLayout, find, flows: { duplicate: duplicateFlow, move: moveFlow, remove: deleteFlow }, announce: notifier.announce });
    // The item count follows every change, also from other tabs and from undo.
    for (const name of [EVENTS.TODO_CREATED, EVENTS.TODO_UPDATED, EVENTS.TODO_DELETED, EVENTS.STORAGE_SYNCED, EVENTS.UNDO_PERFORMED]) eventBus.on(name, renderStatus);

    bindNewTodo({ button: document.getElementById("new-todo"), todos, list, storage, notifier, activeGroupId: () => activeView.groupId() });
    // bindNewTodo enables the button; in an overview it stays off.
    if (workspace.dataset.overview === "true") document.getElementById("new-todo").disabled = true;
    // Unsaved text that a conflict or a failed save left behind is offered once the list is there (AC-58).
    const gear = document.getElementById("settings");
    gear.disabled = false;
    const importExport = new ImportExportManager(storage);
    const exportFlow = createExportFlow({ manager: importExport, editor, notifier });
    const restoreFlow = createRestoreFlow({ manager: importExport, editor, notifier });
    const importFlow = createImportFlow({ manager: importExport, editor, notifier, events: eventBus, showResult: ({ outcome, opener }) => openImportResultDialog({ outcome, todos, groups, restoreFlow, notifier, opener }) });
    watchRestore({ storage, events: eventBus, notifier });
    createExportReminder({ host: document.getElementById("status-export"), manager: importExport, settings, events: eventBus, exportFlow });
    const dataSection = createDataSection({ flows: { exportFlow, importFlow, restoreFlow }, manager: importExport, events: eventBus });
    gear.addEventListener("click", () => openSettingsDialog({ settings, groups, events: eventBus, announce: notifier.announce, opener: gear, extraSections: [dataSection, ...createAboutSections({ storage, errors })] }));
    mountRecoveryOffers({ recovery, todos, notifier, events: eventBus }).catch((error) => console.warn("recovery offers failed", error?.name));
    sync.restore();                                       // back to the view and item of the address or of the last visit (feature 4.10)
}

function renderReady() {
    panels.restore(settings.getUiState().panelWidths);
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
