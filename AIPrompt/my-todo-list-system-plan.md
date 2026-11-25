# System Plan — My TODO List

**Status:** ready for breakdown — 2026-11-23, review cycle 19 (no open Gaps, Questions or Suggestions). Breakdown input: `breakdown-outline.md`.

**Project:** My TODO List  
**Platform:** Microsoft Edge Browser Extension  
**Version:** 1.0 — Initial System Design  
**Architecture:** Local-first, modular, dependency-free  
**Third-party libraries:** Not allowed in the shipped extension (development-only tooling is allowed, see section 16)  
**Technology:** HTML5, CSS3, Vanilla JavaScript, Browser Extension APIs

---

## 1. Project Overview

### 1.1 Purpose

**My TODO List** is a Microsoft Edge browser extension designed to collect, organize, manage, and connect TODO items.

Unlike traditional task managers, the application focuses on:

- Flexible organization using groups.
- Relationships between TODO items.
- Parent-child task structures.
- Bidirectional linking between tasks.
- Fast navigation between related items.
- Customizable visual appearance.
- Efficient drag-and-drop operations.
- Multiple visualization modes.
- Local data storage without external services.

The application should operate entirely within Microsoft Edge without requiring a server, external database, or third-party JavaScript libraries.

### 1.2 Primary Design Principles

| Principle | Description |
|---|---|
| Local-first | All data stored locally in the browser |
| No dependencies | Only native browser technologies |
| Fast interaction | Minimal clicks for common operations |
| Flexible organization | Groups, subitems, and links |
| Visual customization | Colors for items and groups |
| Modular architecture | Independent components |
| Data integrity | Prevent accidental data loss |
| Extensibility | Architecture supports future functionality |
| Responsive interface | Adapts to different window sizes |

---

## 2. Application Architecture

### 2.1 Browser Extension Structure

The application will use **Manifest V3**.

The main TODO interface should open in a dedicated browser tab rather than a small extension popup. This provides sufficient screen space for the sidebar, TODO editor, and related-item panels.

```text
Microsoft Edge
│
└── My TODO List Extension
    ├── Extension Toolbar Button
    │   └── Opens TODO Manager
    ├── Main Application
    │   ├── Sidebar
    │   ├── TODO List / Tile View
    │   ├── TODO Editor
    │   ├── Related Items Panel
    │   └── Context Menu
    ├── Application Managers
    │   ├── TODO Manager
    │   ├── Group Manager
    │   ├── Relationship Manager
    │   ├── Drag & Drop Manager
    │   ├── Search Manager
    │   └── Storage Manager
    └── Browser Storage
        └── chrome.storage.local
```

| Layer | Technology |
|---|---|
| Extension | Manifest V3 |
| UI | HTML5 |
| Styling | CSS3 |
| Application logic | Vanilla JavaScript |
| Data storage | chrome.storage.local |
| Drag and drop | Native HTML Drag and Drop API |
| Context menus | Native DOM events |
| IDs | crypto.randomUUID() |
| Dates | JavaScript Date |
| Inter-component communication | Native ES Modules and events |

No React, Angular, Vue, jQuery, Bootstrap, or other third-party libraries.

### 2.2 Manifest and Platform Specification

Proposed `manifest.json` baseline (resolved from review cycle 1, item 29; minimum version 110 is accepted and is confirmed by the Phase 1 compatibility check):

```json
{
    "manifest_version": 3,
    "name": "My TODO List",
    "version": "1.0.0",
    "description": "Local-first TODO manager with groups, subitems and links.",
    "minimum_chrome_version": "110",
    "default_locale": "en",
    "action": { "default_title": "My TODO List" },
    "background": { "service_worker": "background/service-worker.js", "type": "module" },
    "permissions": ["storage", "unlimitedStorage"],
    "icons": { "16": "assets/icons/icon-16.png", "32": "assets/icons/icon-32.png", "48": "assets/icons/icon-48.png", "128": "assets/icons/icon-128.png" },
    "content_security_policy": { "extension_pages": "script-src 'self'; object-src 'self'" }
}
```

- **Permissions:** only `storage` and `unlimitedStorage`. No `tabs`, `activeTab`, `downloads`, host permissions, or remote code. Export uses a Blob and an `<a download>` link; import uses `<input type="file">`.
- **Service worker:** holds no state. On a toolbar-button click it looks for an existing tab showing the application page (`chrome.runtime.getURL("app/index.html")`). If one exists it focuses that tab and its window. Otherwise it opens a new tab. Whether this lookup works without the `tabs` permission is verified in Phase 1. On `onInstalled` (reason `update`) it does nothing else; it stays stateless.
- **Icons:** 16, 32, 48 and 128 px PNG. Proposed artwork source: a simple checklist glyph drawn as one SVG file (`assets/icons/icon.svg`), plus a small native-canvas HTML page that exports the four PNG sizes. The design is a rounded square with a check mark, readable at 16 px and tested on light and dark toolbars. No design tool or library is needed, and the owner can replace the PNGs at any time without code changes.
- **`tabs` permission:** if the Phase 1 check shows that focusing an existing tab needs it, adding the `tabs` permission is accepted (cycle 2, item 20).
- **Localization:** the native `chrome.i18n` API is used (`_locales/en/messages.json`, `"default_locale": "en"` in the manifest), wrapped by a thin helper (`app/utils/i18n.js`). A translation later is just a new `_locales/<lang>` folder. Every phase adds the messages for its own texts, and the missing-key test runs from Phase 1. Dates use the browser locale. Real translation is not part of 1.0. Details: singular and plural use separate message keys (`itemCountOne`, `itemCountOther`) chosen by a small helper using `Intl.PluralRules`; the manifest `name` and `description` use `__MSG_extName__` and `__MSG_extDescription__`; keys are lowerCamelCase with a feature prefix (`editorSaved`, `groupDeleteConfirm`); dates and numbers use `Intl.DateTimeFormat` / `Intl.NumberFormat` with the browser locale; a test fails when a `getMessage("...")` key used in code is missing from `messages.json`. Names saved as data (generated group names, virtual view names, default title) stay as saved; only reset-to-default uses the current language.
- **CSP:** no inline scripts, no `eval`, no remote origins.

**Compatibility check results (resolved from review cycle 8, item 6):** the six checks of Phase 1 item 2 are recorded in this table before Phase 2 starts, and the plan is changed if one fails.

| Check | Result | Workaround | Date |
|---|---|---|---|
| Minimum Edge version 110 | pass: Manifest V3, `navigator.locks`, `Intl.PluralRules`, `crypto.randomUUID`, `:focus-visible` and `prefers-color-scheme` all work in Edge 158 (`tools/compat-check.mjs`); all of them are documented as available since Chromium 99 or earlier, so 110 is safe. Not run on a real Edge 110 (only Edge 158 is installed on the test machine; the check on Edge 110 stays an open item for the owner). | — | 2026-11-24; re-run 2026-11-25 on Edge 158: same result |
| Tab lookup without the `tabs` permission | pass: `chrome.tabs.query({url})` finds the app tab and returns its `url`, and `tabs.update` plus `windows.update` focus it, with only `storage` and `unlimitedStorage` granted | the `tabs` permission is not needed | 2026-11-24; re-run 2026-11-25 on Edge 158: same result |
| `file:` links from an extension page | blocked by default: a click on `<a href="file:///…" target="_blank">` opens no tab ("Allow access to file URLs" is off) | keep Open with the explanation of "Allow access to file URLs", plus Copy path | 2026-11-24; re-run 2026-11-25 on Edge 158: same result |
| `navigator.locks` in an extension page | pass: present, two requests for one name run one after the other | the `meta.lock` fallback is still built for safety | 2026-11-24; re-run 2026-11-25 on Edge 158: same result |
| Export through an anchor download | pass: Blob + `<a download>` wrote the file without the `downloads` permission | — | 2026-11-24; re-run 2026-11-25 on Edge 158: same result |
| `storage.onChanged` in the writing tab | fires in the writing tab too (area `local`) | revision and writer-id guard (14.4) is required | 2026-11-24; re-run 2026-11-25 on Edge 158: same result |

---

## 3. TODO Item Data Model

Each TODO item is represented by a JavaScript object.

### 3.1 TODO Properties

| Property | Type | Description |
|---|---|---|
| id | UUID | Unique item identifier |
| title | String | TODO title (required, 1–1024 characters) |
| createdAt | ISO Date | Creation timestamp |
| modifiedAt | ISO Date | Last modification timestamp |
| doneAt | ISO Date / null | Set when the state becomes `done`, cleared when it leaves `done` |
| closedByParentId | UUID / null | Set when the item was set to Done by a parent's Done cascade (see 3.2) |
| stateBeforeClose | Enum / null | State the item had before the parent cascade; used to revert |
| comments | String | Detailed notes |
| priority | Enum | Priority level |
| color | String / null | Item background color; `null` = use the theme default |
| urls | Array | Associated URLs |
| linkedItemIds | Array | References to related TODOs |
| parentId | UUID / null | Parent TODO |
| groupId | UUID | Assigned group |
| state | Enum | Current TODO state |
| sortOrder | Number | Gap-based integer position among siblings (see 3.5) |

### 3.2 TODO States

```javascript
const TODO_STATES = {
    NEW: "new",
    OPENED: "opened",
    DONE: "done"
};
```

- **New:** Item created but not yet started.
- **Opened:** Item currently being handled.
- **Done:** Item completed.

State transitions should be flexible. Users can change an item's state in either direction.

**Done cascade (resolved from review cycle 1, item 10):**

- When a parent is set to Done, all of its descendants that are not yet Done are also set to Done. For each of them `closedByParentId` is set to the parent's id and `stateBeforeClose` stores its previous state.
- When that parent leaves Done, every descendant whose `closedByParentId` equals the parent's id is reverted to its `stateBeforeClose`, and both marker fields are cleared.
- Descendants that were already Done before the cascade are left alone and get no marker.
- If the user changes a cascaded item's state by hand, its markers are cleared and it is no longer reverted by the parent.
- `doneAt` is set on every transition into Done, cascaded ones included, and cleared on every transition out of Done.
- A subitem created or attached under a Done parent keeps its own state.
- When a Done parent is set to New or Opened, the cascaded children revert in the same way as for any parent leaving Done.
- A cascaded child cannot be reopened while its parent stays Done; the parent has to be reopened first.
- The cascade and its revert are each a single undo step.
- The "cannot be reopened" rule applies only to children that have `closedByParentId`. The UI disables the Done selector for such a child and shows a tooltip "Closed by its parent — reopen '<parent>' first", with a link that selects the parent.
- If a cascaded child is detached or moved to another parent, its markers are cleared and it keeps the Done state. A duplicate never copies the markers.

### 3.3 Priority Levels

```javascript
const PRIORITIES = {
    NONE: 0,
    LOW: 1,
    NORMAL: 2,
    HIGH: 3,
    CRITICAL: 4
};
```

Priority can be represented visually using colored indicators. Priority and item background color must remain independent properties.

### 3.4 Example TODO Object

```javascript
// All ids are generated with crypto.randomUUID(); shortened here for readability.
const todo = {
    id: "3f1c0a52-8d4e-4b7a-9c61-2e5d7a1b0001",
    title: "Implement TODO editor",
    createdAt: "2026-11-17T10:00:00Z",
    modifiedAt: "2026-11-17T11:30:00Z",
    doneAt: null,
    closedByParentId: null,
    stateBeforeClose: null,
    comments: "Create the editor panel.",
    priority: 3,
    color: "#FFF3CD",
    urls: [
        {
            id: "9b2e6d10-41aa-4c3f-8e07-5a6c1d2f0002",
            label: "Documentation",
            url: "https://example.com"
        }
    ],
    linkedItemIds: ["3f1c0a52-8d4e-4b7a-9c61-2e5d7a1b0002", "3f1c0a52-8d4e-4b7a-9c61-2e5d7a1b0003"],
    parentId: null,
    groupId: "7a0d9e33-5b18-4f2c-a4d6-0c8e3b9f0001",
    state: "opened",
    sortOrder: 1024
};
```

The URL list is extendable without a predefined limit.

### 3.5 Field Rules

Resolved from review cycle 1, items 6, 7, 8, 9 and 30.

| Field | Rule |
|---|---|
| title | Required, 1–1024 characters. A new TODO gets a default title text (for example "New TODO") so the field is never empty. Any generated or repaired title (duplicate, import repair) that would be longer than 1024 characters is cut in its original part and ends with an ellipsis, so the total is exactly 1024 characters; one helper does this and it has a test. |
| comments | No application-level limit; bounded only by storage. Plain text: line breaks are kept; no auto-linking and no Markdown in 1.0. |
| url label | Optional. When empty, the host name is shown (the file name for `file:` links). The same URL may appear twice. Each URL has its own Open and Copy buttons; there is no "open all" action. |
| urls | No limit on the number of URLs or on URL length. `http`, `https` and local-file (`file:`) URLs are accepted; the URL must be well formed, but its target is not checked. Input without a scheme (`example.com`) gets `https://` prepended. Windows paths (`C:\docs\a.txt`) and UNC paths are converted to `file:///` URLs automatically and the converted value is shown. `javascript:`, `data:` and `vbscript:` are refused with the message "This kind of link is not allowed". Links open with `rel="noopener noreferrer"`. A `file:` link has a file icon and two actions: **Open** (if the browser blocks it, a message explains the "Allow access to file URLs" extension setting) and **Copy path**. |
| color | `null` (default: the item follows the active theme's palette) or a value matching `^#[0-9A-Fa-f]{6}$`. Only an explicit user pick is stored as hex. The editor shows a "Default" swatch first and a "Use default color" button that sets `null`. Anything else is rejected on edit and repaired to `null` on import (see 19.2). Colors are applied through validated style values only, never by concatenating raw text into CSS. |
| text contrast | Text on any user-chosen color (items, groups, virtual views) and priority indicators must reach WCAG AA contrast, at least 4.5:1. The text color is chosen automatically (light or dark) from the background, in both themes. Priority and state indicators have their own fixed background with a text or icon label (for example a "High" pill), so their contrast never depends on the item color. A light and a dark theme are provided and follow the system setting (`prefers-color-scheme`); colors are CSS tokens. There are two default palettes (pastels for light, muted darker tones for dark) used for new items, groups and views. A user-picked color is stored as chosen and shown unchanged in both themes with the automatic text color. The color picker shows a live contrast result ("Contrast 7.2:1 ✓") and warns when the color blends into the page background (below 1.5:1). |
| group name | Required, whitespace trimmed and repeated inner spaces collapsed, at most 64 characters, unique ignoring case and accents. A new group gets the generated name "New group 1", "New group 2", … using the lowest unused number. Virtual view names follow the same non-empty and length rules; an empty entry restores the default name. |
| sortOrder | Gap-based integer. New items go to the end of their sibling list at last + 1024. A move between two items takes the midpoint. When no integer gap is left, that sibling list is renumbered with a step of 1024 in one write. |
| ordering scope | Order is kept per group. Subitems have their own order among their siblings (same `parentId`). |
| modifiedAt | Updated on every change to the item, including state changes, group moves, reordering, and link changes (both linked items are updated), and when a link to it is scrubbed because the other item was deleted. A renumbering of a sibling list does not update `modifiedAt` of the items that were only renumbered. An autosave that finds no change writes nothing and does not update `modifiedAt`. |
| doneAt | See 3.2. |

---

## 4. Group Management

Groups provide the primary organizational structure. Each TODO belongs to one group.

### 4.1 Group Properties

| Property | Type | Description |
|---|---|---|
| id | UUID | Unique group identifier |
| name | String | Editable group name |
| color | String / null | Group background color; `null` = theme default |
| createdAt | ISO Date | Creation timestamp |
| modifiedAt | ISO Date | Modification timestamp |
| sortOrder | Number | Sidebar position (gap-based integer, as for TODOs) |

No physical group is protected. `Inbox` is only the initial default group; the current default group is stored in `settings.defaultGroupId`.

### 4.2 Default Groups

1. **All Items** — Virtual group displaying all TODOs.
2. **Opened** — Virtual group displaying TODOs with state `opened`.
3. **New** — Virtual group displaying TODOs with state `new`.
4. **Done** — Virtual group displaying TODOs with state `done`.
5. **Inbox** — Default physical group for new TODOs.

Additional user-defined groups can be created.

System views such as **All Items**, **Opened**, **New** and **Done** are filtered views, not physical storage groups. This prevents an item from needing to belong to multiple physical groups.

The visible name and color of all four virtual views (All Items, Opened, New, Done) can be customized without changing their filtering behavior. The customizations are stored in `settings.virtualViews` (see 14.2), keyed by view (`all`, `opened`, `new`, `done`), each holding `name` and `color`. Each view has a reset-to-default action. A virtual view may have the same name as a physical group. Group and virtual-view colors may be `null` (theme default), like item colors.

### 4.3 Group Operations

Users can create, rename, delete, recolor, and reorder groups; move TODOs between groups; and display the number of TODOs in each group.

**Group deletion (resolved from review cycle 1, item 5):**

- Any group can be deleted as long as more than one physical group exists. The last remaining group cannot be deleted.
- Deletion always requires a confirmation dialog.
- The dialog makes the user pick another group to receive the group's TODOs. Cancelling the dialog cancels the whole deletion.
- If the deleted group was the default group, the first remaining group by `sortOrder` becomes the default.
- **Position of moved items (cycle 11, item 3):** when TODOs are moved to another group (group deletion, "Move to group", drag onto a group), they are appended at the end of the target group in their previous relative order, with `sortOrder` continuing after the last item; a moved subtree keeps its internal order. This does not depend on the sort of the target group. The toast says "Moved 3 items to '<group>' — [Show in group] [Undo]".

---

## 5. Main User Interface

The interface consists of four major areas: left sidebar, main TODO workspace, TODO editor, and related TODO navigation panel.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ MY TODO LIST                                        Search     + New TODO    │
├───────────────┬──────────────────────────┬────────────────────┬──────────────┤
│ ☰ GROUPS      │ TODO WORKSPACE           │ TODO EDITOR        │ GROUP ITEMS  │
│               │                          │                    │              │
│ All Items     │ [List] [Tiles]           │ Title              │ TODO A       │
│ Opened        │                          │ State              │ TODO B       │
│ New           │ ┌──────────────────────┐ │ Priority           │ TODO C       │
│ Done          │ │ TODO A               │ │ Color              │ TODO D       │
│               │ │ Priority: High       │ │ Comments           │              │
│ PROJECTS      │ └──────────────────────┘ │ URLs               │              │
│ Development   │                          │ Linked Items       │              │
│ Personal      │ ┌──────────────────────┐ │ Subitems           │              │
│ Research      │ │ TODO B               │ │                    │              │
│ + Add Group   │ └──────────────────────┘ │ [Save] [Duplicate] │              │
├───────────────┴──────────────────────────┴────────────────────┴──────────────┤
│ Status: 42 items | 12 Opened | 25 New | 5 Done                             │
└──────────────────────────────────────────────────────────────────────────────┘
```

The TODO editor and its right-hand navigation panel appear when an item is selected. When no item is selected, the workspace can use the available width.

**Layout and filter bar (resolved from review cycle 1, items 20 and 24):**

- The layout is responsive: panel sizes are calculated automatically from the window size, and the user can resize panels with the mouse by dragging the separators.
- The filter bar sits at the top of the window, under the header. Search works on the already filtered subset.
- Empty states and minimum size are specified in Phase 4 (cycle 3, item 19). Content: no items → a friendly message with a "+ New TODO" button; no search results → "No results for '<text>'. [Clear search]"; no selection → "Select an item to edit it"; nothing matches the filters → "Nothing matches the filters. [Clear filters]". The minimum width is 900 px; below it the related-items panel collapses first, then the sidebar becomes the narrow strip.
- The header has a gear button that opens the Settings dialog (see 18) and an Undo button (see 14.4).
- **Keyboard navigation (cycle 4, item 6):** one tab stop per area, in this order: header (search, New TODO, Undo, Settings), sidebar, workspace, editor, related-items panel. Inside a list, tree or sidebar there is one roving focus point: Up/Down move, Home/End jump, Right expands and Left collapses a tree node (Left on a collapsed child moves to its parent), Enter opens the editor, Space opens the preview, Shift+F10 or the Menu key opens the action menu, Delete asks to delete, F2 renames a group, Escape closes a dialog or the preview and returns focus to the item that opened it. Tiles use the arrow keys in two dimensions. In the item picker, Down opens the list and Esc closes it and returns focus to the field. A small "Keyboard shortcuts" cheat sheet is available in the Settings dialog.
- **Shortcut rules (cycle 5, item 8):** Ctrl+Z (undo) acts only when focus is outside a text field and no dialog is open. Redo (Ctrl+Y, Ctrl+Shift+Z) is not in 1.0, so undone steps are discarded when a new action is made. Ctrl+S saves the open item, also inside the editor, and prevents the browser's "Save page" dialog. F2 works only on a focused group and Delete only on a focused item, both always with a confirmation. Alt+Left / Alt+Right go Back / Forward through the visited items. F1 opens the Help page in a new tab of the extension (also while typing in a text field); F1 together with Ctrl, Alt or Shift is left to the browser.
- **Browser tab title (cycle 13, item 4):** `document.title` shows "<item title> — My TODO List" while an item is open and "<group> — My TODO List" otherwise, with the prefix "● " while the editor has unsaved changes.
- **ARIA patterns (cycle 10, item 3):** table with tree → `treegrid` (rows with `aria-level` and `aria-expanded`); tiles → `listbox` with `option` items and `aria-activedescendant`; sidebar → `navigation` containing a `tree`; editor → `form` region with a label; preview → non-modal `dialog`; settings, import and confirmation dialogs → modal `dialog` with `aria-modal`; action menu → `menu` with `menuitem`; item picker → `combobox` with a `listbox` popup (`aria-expanded`, `aria-activedescendant`; disabled options have `aria-disabled` and the reason in the option text); toasts and the save indicator → `status`; failed writes and conflicts → `alert`. Each component's test page checks its roles with a small helper.
- **Screen reader support (cycle 5, item 7):** `aria-live="polite"` regions announce the save status, toasts, search-result counts and drag results; `role="alert"` (assertive) announces failed writes and conflicts. After a delete, focus moves to the next item (or the previous one, or the list if it is empty); after an undo, focus goes to the restored item; after a dialog or preview closes, focus returns to the opener; after a search, focus stays in the search box and the result count is announced.
- The status bar shows counts for the active view after filters and search: "42 items", or "Showing 12 of 42 items" when a filter or search is active (subitems are included). The per-state counts use the (renamed) virtual view names, for example "12 Opened | 25 New | 5 Done", and are shown only when the active view is a group or All Items. The right side shows the date of the last export (stored locally, see 19.1). The numbers are announced politely to screen readers when they change after a search. The date turns amber after 30 days or after 50 changes since the last export; clicking it starts the export ("Export now"). The reminder can be switched off in Settings → Data (`settings.exportReminder`).

---

## 6. Left Sidebar

The sidebar contains navigation links to groups and system views.

- **Group navigation:** Clicking a group displays its TODO items.
- **Collapse and expand:** A hamburger button collapses the sidebar into a narrow navigation strip.
- **Group colors:** Each group can have an individually configured background color.
- **Group editing:** Right-clicking a group opens a context menu with Rename Group, Change Color, Add Group, Move Up, Move Down, and Delete Group. A virtual view has only Rename view, Change color and Reset to default (no Delete, Move or Add Group entries). Virtual views are not drop targets. Sidebar counts show the number of items including subitems, the same number the status bar uses, with the tooltip "12 items (3 subitems)".
- **Drag and drop:** Dragging a TODO from the workspace onto a group changes its group assignment.
- **Group order:** Groups can be reordered by dragging within the sidebar.

---

## 7. TODO Visualization

### 7.1 Table View

| Color | Title | Priority | State | Modified | Links |
|---|---|---|---|---|---|
| 🟨 | Implement editor | High | Opened | Nov 17 | 3 |
| 🟦 | Create storage | Normal | New | Nov 16 | 1 |
| 🟩 | Design sidebar | Low | Done | Nov 15 | 2 |

The table supports sorting by title, priority, creation date, modification date, and state; drag-and-drop reordering; resizable columns; left-click editing; and right-click full-content preview.

### 7.2 Tile View

```text
┌──────────────────────────┐
│ Implement TODO editor    │
│                          │
│ Priority: HIGH           │
│ State: OPENED            │
│                          │
│ Create the editor panel  │
│ and support item links.  │
│                          │
│ 🔗 3 links   ▣ 2 subitems│
└──────────────────────────┘
```

Tile view supports adjustable card sizes, responsive layout, TODO background color, priority and state indicators, linked-item and subitem counts, and drag-and-drop reordering.

The selected visualization mode is remembered for each view (see `uiState.views` in 14.2).

### 7.3 Hierarchy and Reordering

Resolved from review cycle 2, items 10, 15 and 16.

- The workspace shows subitems as a nested tree with collapse and expand controls; the user expands the levels. Expand/collapse state is remembered per view in `uiState.views`.
- The Related Items panel (section 10) shows the subitems of the selected item.
- A column sort applies among siblings. If a filter or search matches only a child, it is shown under its parent, with the parent greyed and expanded. A collapsed parent with a matching child shows a "1 match inside" badge and expands automatically while a search is active.
- Status-bar counts include subitems (see section 5). Tile view stays flat with the subitem count on the tile; clicking the count opens the children.
- "Manual order" is the first sort option and the default for each new group. All Items shows groups in sidebar order, then items in manual order; Opened, New and Done use the same order and are read-only for reordering.
- Reordering by drag and drop is allowed only inside a physical group that uses the "manual order" sort. In all other cases (a sort column is active, the virtual views, search or filter results) the drag handle is disabled.
- In the tree, the indented children area of an expanded parent is a drop zone that reorders and reparents at once (a blue insertion line at the chosen position, no menu). A drop on the item itself (its middle) always shows the drop menu of section 12.
- The item context menu has Move Up and Move Down (among siblings only), so reordering does not depend on drag and drop. The sidebar group menu already has them. Where they can never work (virtual views) the entries are hidden; where they could work after a change (a sort column is active, search results) they are shown disabled with a tooltip such as "Switch the sort to Manual order to reorder" that contains a one-click "Use manual order" action. The table sort is remembered per view (`uiState.views`), and a new group starts with manual order.
- **Subitem counts (cycle 13, item 2):** tiles and the preview show the number of direct children ("3 subitems, 1 done"); the status bar counts every item that is a subitem at any level; the "Has subitems" filter means at least one direct child.
- **Virtual view layout (cycle 9, item 2):** in a virtual view the table has a "Group" column (shown by default, can be hidden) and each tile shows a small group label; there are no section headers. Sorting and the nested tree work as in a group: children stay under their parent when both are in the list, and a matching child whose parent does not match is shown under its greyed parent. Clicking a group label or cell switches to that group with the item selected. Virtual views are sorted by modified date, newest first, by default, because manual order does not exist across groups.

---

## 8. TODO Interaction Model

### 8.1 Left Click

Left-clicking a TODO opens it in the editor panel, displaying all properties. The right-hand panel simultaneously displays other TODOs from the same group.

### 8.2 Right Click

Right-clicking a TODO opens a floating content box showing its full content without changing the currently selected item.

```text
┌───────────────────────────────────────┐
│ Implement TODO editor            [X] │
├───────────────────────────────────────┤
│ Created: 2026-11-17                   │
│ Modified: 2026-11-17                  │
│ Priority: HIGH                        │
│ State: OPENED                         │
│                                       │
│ COMMENTS                              │
│ Create the editor panel and support   │
│ linked TODO navigation.               │
│                                       │
│ URLS                                  │
│ Documentation                         │
│                                       │
│ LINKED ITEMS                          │
│ Storage implementation                │
│ Sidebar implementation                │
│                                       │
│ [Edit] [Duplicate] [Close]            │
└───────────────────────────────────────┘
```

The floating box appears near the clicked item, stays inside the viewport, scrolls for long content, supports clickable URLs and related items, and closes using Escape or its close button. A compact context-action menu is also required (Edit, Duplicate, Change State, Move to Group, Move Up, Move Down, Delete), so these actions do not depend on opening the editor. It opens with **Shift + right-click** on an item, with a "⋯" button shown on every row and tile (on hover and on keyboard focus), and with the Menu key or Shift+F10 on a focused item. A hint line at the bottom of the preview says "Shift+right-click or ⋯ for actions". The preview opens with right-click, or with Space on a focused row. Touch screens are not supported in 1.0 (mouse and keyboard only).

The floating box and the editor are dialogs/panels for accessibility purposes: they get ARIA roles and managed focus (see section 23, AC-34).

**Relationship information (resolved from review cycle 12, item 2):** the top of the preview and the editor shows a breadcrumb "Group › Parent › Item" where every part except the item is clickable (the parent opens that item, the group switches the view). Below the title: the group name, the state with its icon, "Done: <date>" for Done items, and the subitems as a list with state icons and a count ("3 subitems, 1 done"). A long comment scrolls inside the box with its first lines visible, and more than 5 URLs show "Show all (12)". The editor shows the same lines so the two views agree. The breadcrumb shows the group, the immediate parent and the item, with "…" for the levels in between (the full path is in the tooltip and opens as a menu when "…" is clicked). Long titles are cut with an ellipsis in lists, tiles and the breadcrumb, with the full title in the tooltip, and wrap in the editor.

---

## 9. TODO Editor

### 9.1 Editable Fields

```text
TITLE
[________________________________]

STATE
[ New | Opened | Done ]

PRIORITY
[ None | Low | Normal | High | Critical ]

COLOR
[ Color Picker ]

COMMENTS
┌────────────────────────────────┐
│                                │
└────────────────────────────────┘

URLS
[ Label ] [ URL ] [Remove]
[ + Add URL ]

LINKED ITEMS
[ Search existing TODO ]
[ + Add Link ]

SUBITEMS
[ + Create Subitem ]
[ + Attach Existing TODO ]

PARENT
[ none / parent title ] [ Detach ]

GROUP
[ Select Group ]

[ Save ] [ Duplicate ] [ Delete ]
```

The editor supports creating, editing, deleting, and duplicating items; changing state, priority, and group; managing comments and URLs; creating and removing links; and adding subitems.

**Item picker (resolved from review cycle 12, item 3):** one `item-picker` component is used by Add Link, Attach Existing TODO, the Parent field and the reparent step of a parent deletion. It opens as a small popover under the field and has a search box (the rules of section 15), a results list with title, group and state, at most 50 results with the hint "Keep typing to narrow the list", and keyboard operation (Up/Down, Enter, Escape). Items that are not allowed (itself, its descendants, another group for parent and subitem, already linked) are shown disabled with the reason as text ("Already linked", "In another group").

**Color picker (resolved from review cycle 12, item 4):** 12 preset swatches (6 pastel, 6 stronger, readable with the automatic text color in both themes), the "Default" swatch first, a hex field that validates `#RRGGBB` as you type, and a "Custom…" button that opens the native color input. Every swatch has a text name for screen readers (for example "Soft yellow"), a check mark shows the chosen one, and the live contrast result and the "blends into the background" warning stay under the picker.

**Autosave (resolved from review cycle 1, items 15, 16 and 17):**

- Changes are saved automatically after a debounce interval. The default is 5 minutes and it is configurable in settings. An explicit Save button is also provided.
- Pending changes are flushed immediately when the user switches to another item, and when the tab becomes hidden or the window loses focus (`visibilitychange`, window `blur`, `pagehide`). Field-level blur does not trigger a save. Ctrl+S saves immediately.
- The editor shows the state of the item, for example "Unsaved changes — saves automatically in 4:32", or "All changes saved". A failed write shows a clearly visible "not saved" state instead. An autosave that finds no change writes nothing.
- **Change in another tab:** if another tab changes the item that is open with unsaved edits, a non-blocking banner appears in the editor: "This item was changed in another tab. [Keep my version] [Load their version] [Compare]". Autosave for that item is paused until the user chooses, and the Save button is replaced by the same three choices. **Compare** opens a side-by-side, field-by-field view (title, state, priority, color, comments, URLs) with the differing fields highlighted and a per-field "Mine / Theirs" choice plus [Apply].
- **Deleted in another tab:** the editor closes and a toast says "This item was deleted in another tab", with a "Restore with my text" action. It creates an item with the same id if the id is free, in its old group at the end of the list, and a toast says its old links could not be restored.
- **Recovery:** a recovery entry (`meta.recovery`, one per item, at most 20) is written when a conflict banner appears and, while it is shown, whenever the user edits (debounced, 1 s), and when the page is hidden with unsaved changes that could not be saved (for example after a failed write); it is removed when the edits are saved or discarded. A closing tab cannot write reliably, so nothing depends on the close event. The entry is offered the next time the application opens: "Recovered unsaved text for '<title>'. [Restore] [Discard]". Entries expire after 30 days (checked at startup). When the cap of 20 drops the oldest entry, the user is told once. If the item was deleted or changed in the meantime, the offer says so and gives "Restore as a new item" or "Copy text", and never overwrites. A Replace import clears all entries; "Reset all settings" does not. Settings → Data has a "Delete recovered texts" button.
- The title is required. A new TODO is created with a default title text, so an empty title cannot occur.
- The Parent field shows the item's own parent and offers a Detach action.
- **+ New TODO** always creates the item in the currently active view. In a physical group the item goes into that group; in a virtual view it goes into the default group (`settings.defaultGroupId`). The new item's state is the setting "State of new items" (default Opened). After creation the item is selected, the editor opens with the title text selected, and a toast says "Created in <group> — [Show in list]". If an active filter or search would hide the item, they are cleared and the toast says so; if the item is in a different group than the active view, [Show in list] switches to that group.
- Dangerous operations (delete TODO, delete descendants, delete group, replacing import) always ask for confirmation. All basic operations except import are undoable (see 14.4).

---

## 10. Related TODO Navigation Panel

A scrollable panel to the right of the TODO editor shows the items related to the open item, in three collapsible sections with headers and counts (resolved from review cycle 15, item 5): **Subitems** (direct children, in manual order), **Linked items** (with their group names), and **Items in <group>** (the open item's group, with the within-group search; the open item is highlighted). The sections follow the same keyboard rules as other lists.

Features include titles, priority and state indicators, highlighting the selected item, independent scrolling, item selection, drag-and-drop linking, and within-group search.

```text
┌─────────────────────────┐
│ ITEMS IN GROUP          │
├─────────────────────────┤
│ Search...               │
├─────────────────────────┤
│ ● TODO A                │
│ ● TODO B                │
│ ● TODO C                │
│ ● TODO D                │
│ ● TODO E                │
└─────────────────────────┘
```

Selecting an item from this panel replaces the editor content without changing the active group.

**Following a link, parent or subitem (resolved from review cycle 12, item 1):** following a link, parent or subitem opens the item in the editor and switches the active view to its group, with the toast "Showing <group>". The editor header has Back and Forward buttons (and Alt+Left / Alt+Right) that walk through the last 50 items visited in this tab. The history is kept in memory only, skips deleted items, and is cleared when the tab closes. A new selection from the list drops the forward entries, like a browser. If the target is hidden by the active filter or search, the filter is cleared with a note, as for a new item.

---

## 11. TODO Relationships

### 11.1 Parent-Child Relationships

A TODO can contain subitems, each of which is a complete TODO with its own properties.

```text
Develop Browser Extension
├── Create Sidebar
├── Implement Storage
│   ├── Save TODO
│   ├── Load TODO
│   └── Delete TODO
└── Implement Drag and Drop
```

Rules:

- A TODO cannot be its own parent.
- Circular parent-child relationships are prohibited.
- Moving a TODO under another TODO updates its parent reference.
- A parent and all of its descendants always belong to the same group. Cross-group hierarchy is not allowed.
- Moving a parent to another group moves its whole subtree with it.
- A subitem cannot be moved alone to another group (editor, context menu or drag onto a sidebar group). The move is rejected with a message asking the user to detach it first. The pickers for parent and subitem are limited to items of the same group.
- The hierarchy depth is limited to 10 levels (a root item is level 1). The check counts the height of the moved subtree too. An import that would create a deeper hierarchy detaches the violating item.
- Deleting a parent must not silently delete its children.
- A TODO can have multiple children but only one direct parent.
- Done state cascades from parent to descendants as described in 3.2.

When deleting a parent, the user chooses whether to detach, reparent, or delete its descendants:

- **Detach:** the children become root items in the same group.
- **Reparent:** the children move under another item of the same group chosen by the user (the grandparent is preselected). The depth limit still applies.
- **Delete descendants:** the whole subtree is deleted, and all links from other items to the deleted items are scrubbed. This operation always requires a confirmation dialog that states how many items will be deleted and that their links will be removed.

### 11.2 Linked TODO Relationships

```text
TODO A  ◄────────►  TODO B
```

- Links are bidirectional.
- An item cannot link to itself.
- Duplicate links are prohibited.
- Removing a link updates both sides.
- Links can connect items in different groups.
- Linked items remain independent.
- Deleting an item removes its references from other items.
- Adding, removing or scrubbing a link updates `modifiedAt` on every item involved.

### 11.3 Relationship Representation

```javascript
{
    id: "<todoId>",
    parentId: "<parentTodoId>",
    linkedItemIds: ["<todoId>", "<todoId>"]
}
```

Relationship modifications should always go through a central relationship manager to ensure consistency. The pure rules live in `core/relationship-rules.js` and are used by the managers, by the transaction validation and by the integrity check (cycle 15, item 2).

---

## 12. Drag-and-Drop System

| Source | Destination | Action |
|---|---|---|
| TODO | Group | Move to group |
| TODO | TODO (middle of the item) | Menu at the drop point: Make subitem / Link item / Cancel |
| TODO | TODO (top or bottom edge) | Reorder (manual order in a physical group only; otherwise the edge acts as the middle) |
| TODO | Children area of an expanded parent | Reorder and reparent at once (blue insertion line, no menu) |
| TODO | Editor "Subitems" or "Linked items" zone | Make subitem / create bidirectional link immediately |
| TODO | Virtual view or collapsed sidebar strip | Refused: prohibited cursor and tooltip "Drop on a group to move the item" |
| Group | Sidebar position | Reorder group |
| TODO | Row in the right navigation panel | Same drop menu as the middle of an item |

### 12.1 Drop-Zone Behavior

Specific drop zones avoid ambiguity:

```text
┌─────────────────────────────────┐
│ TODO B                          │
│  ┌─────────────────────────┐    │
│  │ Make subitem            │    │
│  │ Link item               │    │
│  │ Cancel                  │    │
│  └─────────────────────────┘    │
└─────────────────────────────────┘
```

Dragging TODO A onto TODO B allows the user to select the intended operation; dropping onto an explicit relationship zone performs it immediately. Invalid targets (cycle, depth, other group) show the prohibited cursor and a short reason in the tooltip, for example "Cannot make a subitem: it is in another group".

### 12.2 Visual Feedback

The dragged item becomes semi-transparent; valid targets are highlighted; invalid targets show a prohibited indicator; the intended operation is displayed; and the target group or TODO is highlighted.

### 12.3 Validation

Before completing a drag operation, validate source and destination, existing relationships, hierarchy cycles, the 10-level depth limit, that parent and child stay in the same group, target permissions, and whether an existing relationship would change. All data modifications must pass through application managers rather than direct UI manipulation.

Drag and drop is mouse-only. No keyboard alternative is provided (review cycle 1, item 21).

---

## 13. TODO Duplication

Duplicating an item creates a new TODO with a new unique ID, a title built from the `duplicateTitle` message ("Copy of $1" in English), comments, priority, color, URLs, and group, a state reset to New by default, and new timestamps.

By default, existing links and subitems are not copied.

The copy is placed directly after the original among its siblings and stays under the same parent (the depth limit applies; if it would be exceeded, the copy goes to the root of the group and a note says so). The title comes from the `duplicateTitle` message ("Copy of $1" in English) and is cut with the title rule in 3.5. The copy is selected, the editor opens with the title selected, and the toast says "Duplicated as New — [Undo]". A recursive duplicate of more than 200 items shows a progress indicator.

**Duplicate and Duplicate… (resolved from review cycle 15, item 4):** the Duplicate button and the action-menu entry "Duplicate" make an instant copy of the item alone (no links, no subitems). "Duplicate…" in the action menu and in the editor's button menu opens the dialog below, which is part of 1.0 (Phase 2). With "Copy properties" unticked the copy gets only the title and default values.

The dialog offers:

```text
Duplicate TODO

☑ Copy properties
☑ Copy URLs
☐ Copy linked-item relationships
☐ Duplicate subitems recursively

[ Cancel ] [ Duplicate ]
```

Recursive duplication must generate new IDs for every copied descendant. The copy also gets `doneAt = null` and no Done-cascade markers.

When "Copy linked-item relationships" and recursive duplication are both selected, links between two items that are both inside the copied subtree point to the new copies. Links from a copied item to an item outside the subtree keep pointing to the original item, and that item receives the matching back-link. The depth limit applies to the copy.

---

## 14. Data Storage Architecture

### 14.1 Storage Technology

Use `chrome.storage.local`, a native browser extension API. No external database is required. Request only the permissions needed.

### 14.2 Storage Structure

```javascript
// <todoId> and <groupId> are UUIDs from crypto.randomUUID()
{
    schemaVersion: 1,
    todos: {                       // ONE key holding all TODOs, keyed by id
        "<todoId>": {},
        "<todoId>": {}
    },
    groups: {                      // one key holding all groups
        "<groupId>": {}
    },
    settings: {
        defaultView: "list",
        defaultGroupId: "<groupId>",
        autosaveDebounceMs: 300000,
        undoLevels: 50,
        hintsDismissed: false,
        exportReminder: true,
        defaultColor: null,
        newTodoState: "opened",
        virtualViews: {
            all:    { name: "All Items", color: null },   // null = theme default
            opened: { name: "Opened",    color: null },
            new:    { name: "New",       color: null },
            done:   { name: "Done",      color: null }
        }
    },
    uiState: {                     // layout state, see 14.4: debounced, not synced live, no undo, not exported
        sidebarCollapsed: false,
        panelWidths: { editor: null, navigation: null },
        tileSize: "medium",
        last: { view: null, itemId: null },   // last active view and item, restored at start (14.4)
        views: {                   // per-view layout, key "group:<groupId>" or "view:all|opened|new|done"
            "group:<groupId>": {
                mode: "list",      // "list" or "tiles"
                sort: "manual",    // "manual" or { column: "modified", direction: "desc" }
                expanded: [],      // item ids whose children are expanded
                columns: {}        // { column: { width, visible } }
            }
        }
    },
    meta: { lastExportedAt: null, recovery: [], revision: 0, writerId: null, checkedRevision: 0 },
    backup: null,                  // pre-import backup (one slot), see 19.2
    undoHistory: []                // inverse patches, at most settings.undoLevels entries, see 14.4
}
```

Top-level keys are `schemaVersion`, `todos`, `groups`, `settings`, `uiState`, `meta`, `backup` and `undoHistory`. All TODOs live in the single `todos` key (review cycle 1, item 1), so any change to TODOs, including a relationship change that touches two records, is one `chrome.storage.local.set` call and is therefore atomic. `unlimitedStorage` is requested, so the storage quota is not a design constraint.

### 14.3 Storage Manager

```javascript
class StorageManager {
    constructor(adapter) {}   // real chrome.storage.local adapter in the app, in-memory adapter in tests

    // The one way to change data. Takes the cross-tab lock, re-reads the current state,
    // runs mutatorFn on a copy, validates it with the integrity rules, then writes data,
    // undoHistory and meta.revision in ONE chrome.storage.local.set call. The in-memory cache
    // is updated only after the write succeeds. Returns the result or a typed error:
    // LOCK_TIMEOUT, VALIDATION, WRITE_FAILED (the UI turns these into the failed-write banner).
    async transaction(mutatorFn, { label }) {}

    // Read helpers (served from the in-memory cache)
    getTodo(id) {}
    getAllTodos() {}
    getGroups() {}
    getSettings() {}
    getUiState() {}

    // Layout state only: debounced (1 s and when the tab is hidden), no lock, no undo, no revision.
    setUiState(patch) {}
}
```

Managers never call `chrome.storage` directly; every user action is one `transaction`. Settings changes use `transaction` too, without an undo entry.

**The `tx` object (resolved from review cycle 8, item 1):** the mutator receives a transaction object with `getTodo(id)`, `putTodo(todo)`, `deleteTodo(id)`, `getGroup(id)`, `putGroup(group)`, `deleteGroup(id)` and `setSetting(key, value)`. Reads come from the cache. Every `put` or `delete` stores the before-state of that record the first time it is touched. From this record the transaction builds the undo patch, sets `modifiedAt` on touched items, validates the touched records plus their neighbours (parents, children, linked items), and writes. Only touched records are cloned, so the cost grows with the size of the action, not with the size of the data. Managers never change data outside `tx`; a test searches the managers for direct writes.

### 14.4 Data Integrity

- Serialize conflicting modifications.
- Validate data before saving.
- Prevent dangling references.
- Maintain relationship consistency.
- Handle storage errors.
- Support schema migration. Every `schemaVersion` increase ships a migration function with a test that loads an old-version fixture and checks the result.
- Avoid lost updates from multiple open application tabs.

**Consistency and recovery (resolved from review cycle 1, items 2 and 3):**

- Every user operation is written with one batched `chrome.storage.local.set` call, so it is applied completely or not at all.
- At startup (and after an import or a restore) an integrity check repairs one-sided links, dangling `parentId`s and `linkedItemIds`, parent/child pairs in different groups, hierarchy cycles, depth violations and stale Done-cascade markers. Repairs are reported to the user. The full check runs at startup only when `meta.revision` differs from `meta.checkedRevision` (the revision of the last clean check), and always after an import, a restore or a migration. If the first full check takes more than 300 ms it runs after the first render, so the list appears at once; nothing is shown unless the check repaired something.
- Several application tabs may be open. Changes are synchronised live through `chrome.storage.onChanged`: when `todos`, `groups` or `settings` change in storage, every other tab reloads its in-memory state and re-renders.
- **Undo:** all basic operations are undoable, except import. The number of undo levels is configurable (`settings.undoLevels`, default 50). One undo step is one user action (an editor session ends when the editor saves; a drag, move, delete or cascade is one step). The history is kept in storage (`undoHistory`) as inverse patches (the before-state of the changed records only) and is shared by all open tabs, so undo always follows the real order of changes. It is cleared after an import or a restore, and the import report says so. An undo restores the previous state in one batched write, including links that were scrubbed by a deletion; undoing a group deletion moves its TODOs back and restores the group.
- **Undo controls:** an Undo button in the header (tooltip names the action, for example "Undo: delete 'Write report'") gives access to older steps; Ctrl+Z works only when focus is outside a text field and no dialog is open (redo is a future extension). After an action, a toast with an Undo button stays for 8 seconds in the tab where the action happened.
- **Failed writes:** the screen is updated only after the write succeeds. On failure a persistent banner appears: "Could not save — your change was not applied. [Retry] [Dismiss]", and any dragged or edited element is visually rolled back. If the lock is not obtained within 5 seconds, it is treated as a failure. The status bar shows "All changes saved" or "Not saved".
- **Undo details:** (a) The header history lists steps newest first; choosing step N undoes all newer steps first, never a middle step, and says how many steps it will undo. (b) Lowering `undoLevels` below the current history length truncates the oldest entries after a confirmation ("Delete 20 older undo steps?"). (c) A patch has no size limit because storage is unlimited; a large patch (duplicated subtree, deleting a group with many items) is measured on the fixture and, if it misses the 200 ms target, the action shows a progress indicator. (d) `undoHistory` is its own key, written in the same batch as the data. (e) Settings changes are not undoable (they have Reset buttons); item, group, link and hierarchy operations are.
- **Cross-tab writes:** every write re-reads the current data, applies the change and writes it inside a cross-tab lock (`navigator.locks`), so two tabs cannot overwrite each other's changes. If `navigator.locks` is not available in an extension page, a lock stored under `meta.lock` with an expiry time is used instead.
- **Performance of the single key:** `StorageManager` keeps an in-memory cache and coalesces writes. The cost of writing the whole `todos` key is measured on the 1,000-item fixture early in Phase 1.
- **Own-write guard (cycle 6, item 1):** every write increases `meta.revision` by one and sets `meta.writerId` to a random id created when the tab starts. A tab ignores a `storage.onChanged` event whose `writerId` is its own and reloads only when the revision is newer than the one it holds.
- **Startup and migration (cycle 6, item 2):** migration runs in the application page under the cross-tab lock, before the UI renders (not in the service worker), with an "Updating your data…" screen if it takes more than half a second. A repair by the integrity check shows a quiet banner "3 problems were repaired. [Details] [Dismiss]". If the data cannot be read or validated, a safe-mode screen explains what happened in plain words and offers "Restore from the last backup", "Export the raw data" and "Start with empty data (keeps a copy)". Nothing is deleted without a confirmation.
- **First start (cycle 6, item 3):** the application creates the default group (named from `messages.json`, "Inbox"), the settings defaults and `schemaVersion`, and shows the empty state plus a one-time hint strip: "Create your first TODO. Right-click an item to preview it; Shift+right-click or ⋯ for actions. [Got it]". After "Got it" the strip does not return (`settings.hintsDismissed`). No sample data is created.
- **UI state (cycle 10, item 1):** layout state (`uiState`: expanded items, column widths and visibility, sort and mode per view, panel widths, tile size, sidebar state) is separate from `settings`. It is loaded at start and written with a 1-second debounce and when the tab is hidden. It is not synced live (each tab keeps its own while open; the last writer wins when the next tab starts), is not part of undo, export or the revision guard, and temporary auto-expansion during a search is never saved. Write semantics: `setUiState(patch)` reads the stored `uiState`, merges the patch by view key (`views["group:<id>"]` is replaced as a whole, other views stay) and writes, so two tabs editing different views never overwrite each other; tabs ignore `storage.onChanged` events for the `uiState` key; a failed `uiState` write is silent (logged for the developer, retried with the next change); with no stored `uiState` the defaults apply (list mode, manual order, all columns visible, nothing expanded). A test loads a `uiState` with unknown group and item ids and checks that they are dropped.
- **Open and reload (cycle 13, item 1):** the last active view and item are saved in `uiState.last` (`{ view, itemId }`) and restored at start; a view or item that no longer exists falls back to the default group and no selection. The address carries the same state as a hash (`#view=group:<id>&item=<id>`), so a reload and a bookmark return to the same place. The hash is updated without adding history entries, except when following a link, so the browser Back button also works for links. The hash is untrusted input: ids are checked against the existing data, and anything unknown or malformed is ignored.
- **View revalidation (cycle 10, item 2):** after every live-sync reload the active view is revalidated. A deleted active group switches to the default group with the toast "'<group>' was deleted in another tab"; a deleted selected item clears the selection and the editor shows "Select an item to edit it"; a deleted group in a filter is removed from the filter and the filter bar shows a short note; an item moved to another group by another tab stays selected and the panel switches to its new group; the related-items panel drops rows of deleted items; an Undo button in a toast checks that its step is still the newest step in the history, otherwise the toast closes. The change is announced politely ("Updated in another tab").
- **Extension update or reload (cycle 14, item 1):** when Edge updates or reloads the extension, application tabs that are already open lose their connection (`chrome.runtime` and `chrome.storage` calls fail with "Extension context invalidated"). The application checks `chrome.runtime.id` after a failed call and on `visibilitychange`. When the context is invalid it shows a persistent banner "My TODO List was updated. [Reload this tab]", disables editing, and keeps any unsaved text in a recovery copy in `sessionStorage`, which is offered after the reload.
- **Unexpected errors (cycle 14, item 2):** one global handler (`error` and `unhandledrejection`) logs to the console with a short context and no user data, shows a non-blocking banner "Something went wrong. Your data is safe. [Reload] [Copy details]", never writes data from the failed code path, and keeps an in-memory list of the last 20 errors for the diagnostics in section 18. No error is sent anywhere.
- **Flush before operations (cycle 6, item 6):** export, import, restore, delete group, duplicate and undo first flush the open editor (saving valid edits; if the title is invalid the user is asked to fix it or discard). After import, restore and replace the editor is closed and the list reloads.

---

## 15. Search and Filtering

Global search should cover TODO title, comments, URL labels, URL addresses, and group names.

**Search semantics (resolved from review cycle 1, item 24):**

- Matching is accent-insensitive (and case-insensitive), using a normalised form of both the query and the text. The normalised form comes from one helper, `normalizeText(s)` in `utils/text-utils.js` (Unicode NFD, remove combining marks, `toLocaleLowerCase()`, trim, collapse repeated whitespace). The group-name uniqueness check and the import group matching use the same helper, and nothing else implements the rule. Its test uses accented, mixed-case and Hungarian examples (á, é, í, ó, ö, ő, ú, ü, ű) and checks that "Árvíztűrő" and "arvizturo" match as a prefix.
- All find controls behave the same way. The find control at the top of the application is the global search. The find controls inside a panel search only the objects of that panel.
- Matching is by prefix. A checkbox on the find control selects whether the prefix is the start of the whole field or the start of any word in it.
- The top find control has a scope selector with two values: "Active view" (default) and "All groups". Filters always apply first and search runs on the filtered result. Panel find controls have no selector.
- Searching with scope "All groups" while a physical group is selected shows the results in the workspace with a banner "Showing results from all groups for '<text>' [Back to <group>]". It does not change the selected group, and clearing the search returns to the group's list.
- The state of the prefix checkbox is remembered; its default is "start of word".
- The filter bar is at the top of the window. If filters are active, search works only on the filtered subset.

| Filter | Values |
|---|---|
| State | New, Opened, Done |
| Priority | None, Low, Normal, High, Critical |
| Group | Any group |
| Color | Default (no color) and selected colors |
| Has links | Yes / No |
| Has subitems | Yes / No |

Search and filtering should work in both table and tile views.

---

## 16. Application Module Structure

```text
extension/
├── manifest.json
├── background/
│   └── service-worker.js
├── app/
│   ├── index.html
│   ├── privacy.html
│   ├── help.html          (generated from docs/USERGUIDE.md by tools/build-docs.mjs)
│   ├── help.js
│   ├── main.js
│   ├── core/
│   │   ├── app-controller.js
│   │   ├── event-bus.js
│   │   ├── constants.js
│   │   ├── relationship-rules.js
│   │   ├── integrity-check.js
│   │   ├── migration.js
│   │   ├── lock.js
│   │   ├── error-handler.js
│   │   └── theme.js
│   ├── models/
│   │   ├── todo-model.js
│   │   └── group-model.js
│   ├── managers/
│   │   ├── todo-manager.js
│   │   ├── group-manager.js
│   │   ├── relationship-manager.js
│   │   ├── storage-manager.js
│   │   ├── search-manager.js
│   │   ├── settings-manager.js
│   │   ├── import-export-manager.js
│   │   ├── undo-manager.js
│   │   ├── recovery-manager.js
│   │   └── example-manager.js
│   ├── components/
│   │   ├── sidebar.js
│   │   ├── todo-list.js
│   │   ├── todo-table.js
│   │   ├── todo-tiles.js
│   │   ├── todo-editor.js
│   │   ├── todo-preview.js
│   │   ├── related-items.js
│   │   ├── context-menu.js
│   │   ├── item-picker.js
│   │   ├── color-picker.js
│   │   ├── drag-drop.js
│   │   ├── settings-dialog.js
│   │   ├── toast.js
│   │   ├── conflict-view.js
│   │   ├── import-dialog.js
│   │   ├── safe-mode.js
│   │   └── hint-strip.js
│   ├── styles/
│   │   ├── main.css
│   │   ├── theme.css
│   │   ├── layout.css
│   │   ├── sidebar.css
│   │   ├── todo-list.css
│   │   ├── todo-editor.css
│   │   └── dialogs.css
│   └── utils/
│       ├── date-utils.js
│       ├── i18n.js
│       ├── id-utils.js
│       ├── text-utils.js
│       ├── validation.js
│       └── dom-utils.js
├── _locales/
│   └── en/
│       └── messages.json
├── assets/
│   └── icons/
└── tests/            (excluded from the packaged zip)
    ├── test-runner.html
    ├── todo-tests.html
    ├── relationship-tests.html
    ├── storage-tests.html
    ├── manual-checklist.md
    └── fixtures/
        └── generate-fixture.js
```

All application modules use native JavaScript ES Modules.

**Terminology (resolved from review cycle 1, item 33):** the term **Manager** is used throughout (`TodoManager`, `GroupManager`, `RelationshipManager`, `StorageManager`, `SearchManager`, `SettingsManager`). The modules are in `app/managers/`. 

**Repository layout and tooling (resolved from review cycle 5, item 6):** the extension lives in `extension/` (the tree above is its content), the planning documents stay in `AIPrompt/`, and development tools live in `tools/`. Development-only tooling that is not shipped is allowed (a packaging script, running the test pages headless in Edge, Node for the fixture generator and packaging); a PowerShell packaging script is an alternative if the owner prefers no Node. The shipped extension contains no third-party code. Each tool command is documented in a short README section.

---

## 17. Application Event System

Components should communicate through an internal event system rather than directly manipulating each other's state.

```javascript
const EVENTS = {
    TODO_CREATED: "todo:created",
    TODO_UPDATED: "todo:updated",
    TODO_DELETED: "todo:deleted",
    TODO_SELECTED: "todo:selected",
    TODO_MOVED: "todo:moved",
    TODO_LINKED: "todo:linked",
    TODO_UNLINKED: "todo:unlinked",
    GROUP_CREATED: "group:created",
    GROUP_UPDATED: "group:updated",
    GROUP_SELECTED: "group:selected",
    GROUP_DELETED: "group:deleted",
    VIEW_CHANGED: "view:changed",
    STORAGE_SYNCED: "storage:synced",
    SETTINGS_CHANGED: "settings:changed",   // added in feature 1.9: settings changed here or in another tab
    UNDO_PERFORMED: "undo:performed",
    IMPORT_COMPLETED: "import:completed"
};
```

Native `EventTarget` and `CustomEvent` can implement the event system:

```javascript
const eventBus = new EventTarget();

eventBus.dispatchEvent(
    new CustomEvent("todo:selected", {
        detail: { todoId: "todo-001" }
    })
);
```

This keeps UI components loosely coupled.

---

## 18. User Settings

| Setting | Description |
|---|---|
| Sidebar collapsed | Remembers sidebar state (`uiState`) |
| Default visualization | List or tiles |
| View layout | Per group and per virtual view (`uiState.views`): mode (list or tiles), sort, expanded items, column widths and visibility. A missing entry means the defaults (the default visualization `settings.defaultView`, list unless changed; manual order for groups, modified date newest first for virtual views; all columns visible). |
| Reset view layout | Action in the table header menu that restores the defaults of one view |
| Tile size | Controls card dimensions (`uiState`) |
| Editor width | Remembers editor panel width (`uiState`) |
| Navigation width | Remembers right panel width (`uiState`) |
| Default priority | Priority for new items |
| State of new items | New or Opened (default Opened) |
| Default TODO color | Initial item background color (`null` = theme default) |
| Default group | Group that receives new TODOs when no physical group is active |
| Autosave debounce | Debounce interval of the editor (default 5 minutes) |
| Virtual view names and colors | Name and color of All Items, Opened, New and Done |
| Undo levels | Number of undo steps kept (default 50) |
| Theme | System, Light or Dark (default System) |
| Export reminder | Switches the amber "last exported" reminder on or off |
| Hints dismissed | Remembers that the first-start hint strip was closed |

Panel widths can be adjusted by dragging separators.

**Settings dialog (resolved from review cycle 3, item 14):** a gear button in the header opens a Settings dialog with the sections General (default group, default priority and color, state of new items), Editor (autosave interval), Undo (levels), Views (virtual view names and colors, each with Reset), Appearance (tile size, theme: System / Light / Dark, default System), Data (export, import, last export date, the export reminder switch, restore data from before the last import, delete recovered texts), and About (cycle 14, item 3: the version, a link to the privacy statement page inside the extension, the number of TODOs and groups, the approximate size of the stored data, and a "Copy diagnostics" button that copies the version, the Edge version, the counts, the compatibility results from 2.2 and the last errors as plain text without titles, comments or URLs). The Data section states clearly that removing the extension deletes the data, with the Export button next to that sentence. The same section lists what the extension does with the data: no host permissions, no remote code, no data collection. Valid ranges: autosave interval 5 s – 60 min, undo levels 1 – 200. Invalid input is refused inline with a message and a Reset-to-default link. Changes apply immediately, and Escape closes the dialog. Settings changes apply live in every open tab (layout state in `uiState` does not, see 14.4); an open Settings dialog updates its fields without disturbing the field being typed in. A "Reset all settings" button (with confirmation) does not touch data. Settings are not undoable. Tile size is also available as a slider shown only in tile view. Layout entries of deleted groups and items are not removed in the deletion itself: `uiState` is pruned when it is loaded and after every live-sync reload (entries for groups and item ids that no longer exist are dropped in memory and saved with the next debounced write).

**Help and user guide (FEAT-0001):** `docs/USERGUIDE.md` is the user guide; `tools/build-docs.mjs` (no third-party code) turns it into `docs/USERGUIDE.html` (one self-contained page) and into the help page `app/help.html` of the extension, which share one content block so they cannot drift apart (`node tools/build-docs.mjs --check` and the Help suite verify it). The help page is opened in a new tab of the extension from a Help button (?) in the header, from F1 and from a link in Settings → About; it follows the theme of the application and has a table of contents. It contains example TODO lists (`core/help-examples.js`: Getting started, Website project, Weekly plan, Reading and shopping lists, Release checklist). Each example adds its own groups, named "Example – …", with new ids next to the user data through `ExampleManager`: one transaction, one undo step, nothing existing is changed, a taken group name gets " (2)". The examples must pass the import check without repairs and the integrity check. The help page is part of the release package; the Markdown and the standalone HTML stay outside `extension/`. Acceptance criteria: AC-95 to AC-98.

---

## 19. Import and Export

### 19.1 Export

Export all application data to a JSON file such as `my-todo-backup-2026-11-17.json`.

The file contains `schemaVersion`, `appVersion`, `exportedAt` (informational), `todos`, `groups` and `settings`. `backup`, `undoHistory`, `meta.recovery` and `meta.lastExportedAt` are never exported. The file name is `my-todo-backup-YYYY-MM-DD-HHmm.json`, and a toast after export says "Backup saved: <file name>". After a successful export, the date is saved in `meta.lastExportedAt` and shown in the status bar (review cycle 1, item 27).

### 19.2 Import

1. Validate the JSON structure.
2. Check the schema version.
3. Validate item references, `color` values (`null` or hex pattern) and URLs.
4. Detect ID conflicts.
5. Offer replacement or merging, and show a preview before applying, for example "12 new, 5 overwritten, 0 removed" with [Import] [Cancel].
6. Create a backup of the existing data in `chrome.storage.local` (key `backup`, one slot) before changing anything.
7. Apply the import. There is no maximum file size.
8. After a successful import the backup is kept until the next import (the owner may delete it). Settings → Data shows "Data before the last import (date, time) — [Restore] [Delete]", and the import report has the same [Restore] button. Restoring is atomic, asks for confirmation, and keeps the current data as the new backup, so a restore can be reversed once. The confirmation reads "Restore the data from before the import on <date, time>? This replaces N items changed since then and cannot be undone, but your current data is kept as a new backup so you can reverse it once." with the counts of items added, changed and deleted since the import. The undo history is cleared, and other open tabs reload through live sync and show the toast "Data was restored in another tab".
9. If the import fails after the backup was made, the application restores the backed-up data in one atomic write and tells the user in a dialog.

**Merge rules (resolved from review cycles 1 and 2):**

- Same item ID: the imported data overwrites the existing item (cycle 2, item 17; this replaces the earlier "newer wins" rule).
- Group-name collision (compared ignoring case): the imported items are added to the existing group with that name.
- A link to an item that is missing from the file is dropped. The import report lists every dropped link.
- Attributes of collided items are updated from the imported data.
- **Merge mode** keeps local items that are not in the file and brings back items that were deleted locally. **Replace mode** removes local items that are not in the file, after a confirmation that shows the counts.
- After the merge the integrity check runs and detaches imported items whose `groupId` or `parentId` breaks the same-group, depth or cycle rules. On a `sortOrder` clash the imported items are appended after the local ones and the list is renumbered.
- Settings (including virtual view names and colors) are overwritten only if the user ticks "Import settings" (default off).
- A file with a newer `schemaVersion` is rejected, and the message says which application version is needed.
- The undo history is cleared after the import.
- Imported values that are invalid are repaired, not rejected: a bad `color` becomes `null` (the theme default), a title longer than 1024 characters is cut to 1024 with the title rule in 3.5, a badly formed URL is fixed where possible (add `https://`, trim spaces) and otherwise the entry is removed. The user is notified of every repair in the import report, which shows the original text so nothing is lost silently.
- **Import report:** one dialog with collapsible sections (Added, Overwritten, Repaired, Links dropped, Items detached, Groups merged), each listing item titles, with Copy and Save-as-text-file buttons.
- **Group matching:** group names are compared with the same normalisation as the uniqueness rule (trim, ignore case and accents). Two imported groups that reduce to one name are merged. A matching name with a different id: the imported items go into the local group, the imported id is mapped to the local id for imported settings that refer to groups (such as `defaultGroupId`), and no group is created. `uiState` is not imported. After a replace import `defaultGroupId` comes from the file if that group exists; otherwise the first group by `sortOrder` becomes the default. The report lists every group merge. URLs may point to local files (`file:`), but they must be well formed; the target is not checked.

Import and export can use native browser APIs; no third-party libraries are necessary.

---

## 20. Security Requirements

- **HTML injection prevention:** Render user-generated titles, comments, and URL labels as text rather than unsafe HTML.
- **URL validation:** Accept only explicitly permitted protocols: HTTP, HTTPS and local `file:` URLs. The URL must be well formed; its target is not checked. Other schemes (`javascript:`, `data:` and so on) are refused. Scheme-less input gets `https://`. Links open with `rel="noopener noreferrer"`.
- **CSS injection prevention:** Every `color` value (items, groups, virtual views) must be `null` or match `^#[0-9A-Fa-f]{6}$`, on edit and on import.
- **Extension permissions:** Request minimum required browser permissions.
- **No remote scripts:** Package all JavaScript with the extension.
- **Local data:** Do not transmit user data to external servers.
- **Import validation:** Treat imported JSON as untrusted input.
- **Content Security Policy:** Use Manifest V3-compatible restrictions.

---

## 21. Performance Requirements

| Operation | Target |
|---|---|
| Open application | Under 1 second for typical datasets |
| Select TODO | Under 100 ms |
| Change group | Under 200 ms |
| Search | Under 200 ms for 1,000 items |
| Save item | Non-blocking UI |
| Drag and drop | Smooth visual feedback |
| Render 1,000 items | Avoid unnecessary full DOM rendering |

For large lists, a native JavaScript virtualized list can be implemented. Search indexes can be maintained in memory. Only changed UI components should be re-rendered.

These are engineering targets to verify through testing, not guaranteed browser performance.

### 21.1 Testing Approach

Resolved from review cycle 1, item 31.

- `tests/test-runner.html` loads the test modules and reports pass/fail with plain assertions (no test library).
- Relationship invariants (no self-links, no duplicate links, links symmetric, no cycles, parent and child in the same group, depth at most 10) are checked by the same integrity routine the application runs at startup. Tests run it after sequences of random operations.
- `tests/fixtures/generate-fixture.js` creates a fixture of about 1,000 items with groups, hierarchy and links. It is used to check the section 21 targets.
- **Tests never touch real data:** `StorageManager` receives a storage adapter. The application passes the real `chrome.storage.local` adapter; tests pass an in-memory adapter. A test page refuses to run with the real adapter and shows the banner "Test page is not allowed to use real data". Test pages also show a "TEST MODE" label.
- **Manual checklist (cycle 8, item 4):** `extension/tests/manual-checklist.md` has one numbered section per `[manual]` acceptance criterion with steps (under two minutes each), the expected result, and columns "last run", "result" and "tester". It is run before each release and after each phase for the criteria that phase delivers.
- **Simulating two tabs (cycle 10, item 4):** the in-memory adapter includes a lock with a timeout and an event emitter that behaves like `chrome.storage.onChanged` (it fires for every writer, including the one that wrote). Tests may create two `StorageManager` instances on the same adapter to simulate two tabs, and a `simulateDelay()` helper makes lock timeouts and write failures testable. The tests for AC-38, AC-48, AC-49 and AC-67 use this setup.
- **Measured early on the fixture (Phase 1, feature 1.15, `node tools/measure-fixture.mjs`; Edge 158, real `chrome.storage.local`, throw-away profile, 1,000 items, 2.1 MB, median of 7 runs):** load of everything 50–115 ms; one `StorageManager` edit (lock, validation, undo entry, ONE write of the whole `todos` key) about 400 ms, of which about 400 ms is the storage write itself (a bare `set` of a changed 2.1 MB value takes about 200 ms; a write of an unchanged value is skipped by the browser and takes about 90 ms); undo of one step about 400 ms; deleting about 200 items with their subtrees and undoing it about 1 s; integrity check 30 ms (`findProblems` 4 ms); cloning all TODOs for the relationship rules 14 ms; a prefix search over title, comments and URLs of all items 75–90 ms (normalising all text once costs about 70 ms, so the search index of Phase 4 should keep the normalised text). The UI thread stays free (a frame after the work takes 1–2 ms). **Finding for AC-41:** the single-key design makes every save cost about 0.4 s at this size, above the 200 ms "change group" target; this is acceptable for the non-blocking "Save item" target but must be re-measured in Phase 7. If it stays above target, the options are, in order: a smaller realistic data set check (the fixture has comments up to 20,000 characters), writing the `todos` key less often (coalescing), and, as a last resort, splitting `todos` into a few chunk keys inside the same `set` call (still atomic).

---

## 22. Development Phases

Resolved from review cycle 7, item 1. **Rule:** an operation is finished only when it is undoable, announced to screen readers, and has an acceptance criterion.

**Breakdown (resolved from review cycle 9, item 5):** when a review cycle finds no new Gaps, the plan gets the status line "Status: ready for breakdown — date, cycle number" at the top, and `AIPrompt/breakdown-outline.md` is created with one epic per phase. Each task has a short title, what it delivers, the acceptance criteria it satisfies, its test page or "manual", and the tasks it depends on, and is small enough for one working session. The outline is the single input for the FeatureRequest breakdown in IssueDeck.

### Phase 1 — Extension Foundation

**Goal:** Create the basic application infrastructure and the safety mechanisms every later feature uses.

1. Create the Manifest V3 configuration and the toolbar button / service worker (focus existing tab).
2. Compatibility check (spike): minimum Edge version 110, tab lookup without the `tabs` permission, behavior of `file:` links, `navigator.locks` in an extension page, export through an anchor download, `storage.onChanged` behavior in the writing tab.
3. Create the main application layout shell, theme tokens (light and dark) and the contrast helper.
4. Implement `StorageManager` (`transaction`, lock, revision guard, in-memory test adapter, unlimited storage) and the in-memory cache, and the `SettingsManager` (stored `settings` and `uiState`, defaults, range validation, live sync, `tx.setSetting`).
5. Create the TODO and group data models and validation, and the pure relationship rules (`core/relationship-rules.js`: parent, cycle, same-group and depth validation, subtree walk, link add/remove/scrub, Done cascade and revert) with their tests in `relationship-tests.html`.
6. Implement application initialization, first start (default group, defaults, hint strip and a minimal empty message), migration, safe mode and the startup integrity check. The safe-mode screen has its own raw export (a plain download of all stored keys, without validation, using the anchor-download mechanism) and offers "Restore from the last backup" only when a backup exists; Phase 3 connects that button to the real restore function.
7. Implement the undo engine, the toast/banner component, the failed-write banner and the `chrome.i18n` helper. Every phase adds the messages for its own texts to `messages.json`, and the missing-key test runs from Phase 1.
8. Set up the accessibility baseline (ARIA roles, live regions, focus management).
9. Create the test runner and the 1,000-item fixture generator.
10. The global error handler (`core/error-handler.js`) and the extension-update banner (14.4).

**Deliverable:** Working Edge extension shell with safe storage.

### Phase 2 — Core TODO Management

**Goal:** Implement basic TODO functionality.

1. A minimal flat list of all items in the workspace (title, state and priority; a click opens the editor; "+ New TODO" works). Phase 4 replaces it with the table and tile views.
2. Create, edit, delete and duplicate TODO (instant copy and the Duplicate… dialog; confirmation dialogs).
3. Delete of an item that has children: the delete-parent dialog (detach / reparent / delete descendants, using the rules from Phase 1) and the scrubbing of links.
4. Change state (including the Done cascade and its revert), priority and color (including `null` default); manage comments and URLs (including `file:` URL handling).
5. Editor with autosave, saved/unsaved indicator, flush rules and Ctrl+S.
6. Conflict banner and compare view, recovery entries.
7. The color picker (12 swatches, hex field, Custom…) and the browser tab title.
8. Undo for every operation above.

**Deliverable:** Functional TODO editor with a minimal item list.

### Phase 3 — Groups and Data Safety

**Goal:** Implement organization and protect the data early.

1. Create, rename, delete, recolor and reorder groups; group-name rules.
2. Sidebar, collapse and expand, virtual views (rename, recolor, reset), item counts.
3. Move TODOs between groups (the Group field of the editor; the drag version is Phase 6).
4. Settings dialog (all sections), the theme override (System / Light / Dark) and the virtual-view customisation screens (the `SettingsManager` itself is built in Phase 1). The About section with "Copy diagnostics", the keyboard shortcuts cheat sheet and the privacy statement page `app/privacy.html`.
5. Basic export and import: file validation, merge or replace, preview, pre-import backup, automatic restore on failure, restore-before-import, repair of invalid values. After an import a plain result dialog shows the counts (added, overwritten, removed) and a text list of repaired values, dropped links and detached items, with a Close button; the data for this list is produced here as a list of report entries. Phase 3 checks AC-27, AC-28, AC-35, AC-36, AC-37 and AC-57. The safe-mode restore button from Phase 1 is connected to the real restore function.
6. Export reminder in the status bar.

**Deliverable:** Fully functional group navigation with working backups.

### Phase 4 — Visualization

**Goal:** Implement both display modes and the interaction model.

1. Table view and tile view, nested tree with expand/collapse.
2. Sorting (including manual order), filtering, search with its scope and prefix options.
3. Left-click editor, right-click preview, action menu ("⋯", Shift+right-click, Menu key).
4. Persist view preferences.
5. Empty states and minimum-size layout (the full empty states; Phase 1 only has the first-start message).
6. Keyboard navigation model.
7. Breadcrumb and relationship information in the preview and editor, restoring the last view and the address hash (`uiState.last`), and Back/Forward for visited items.

**Deliverable:** Complete TODO workspace.

### Phase 5 — Relationships

**Goal:** Connect TODO items.

1. User-facing parent-child operations (the Subitems and Parent sections of the editor, subitem creation, detach/reparent dialogs) on top of the rules from Phase 1.
2. Bidirectional links (the Linked items section of the editor).
3. Relationship validation messages and error texts for every refused operation.
4. Display linked items and subitems; navigate between related TODOs.
5. Link removal and detaching from the editor and from the related-items panel (the delete-parent dialog and the Done cascade are delivered in Phase 2).
6. Right-hand navigation panel with its three sections.
7. The item picker (links, subitems, parent, reparent) and link following across groups.

**Deliverable:** Relationship-aware TODO manager.

### Phase 6 — Drag and Drop

**Goal:** Implement advanced interactions.

1. Move TODOs between groups.
2. Reorder TODOs and groups.
3. Drop menu: make subitem or link item.
4. Drop zones in the editor and the related-items panel.
5. Visual drop indicators and invalid-drop prevention with reasons.

**Deliverable:** Complete drag-and-drop functionality.

### Phase 7 — Reliability and Release

**Goal:** Prepare the extension for daily use.

1. Import report dialog: the collapsible report (Added, Overwritten, Repaired, Links dropped, Items detached, Groups merged) with Copy and Save, built on the report entries from Phase 3; it checks AC-51 and re-runs the Phase 3 import criteria.
2. Performance optimization against the section 21 targets.
3. Final accessibility verification (keyboard, screen reader, contrast).
4. Functional testing against all acceptance criteria.
5. Edge compatibility testing.
6. Release packaging for the Microsoft Edge Add-ons store (a manual "load unpacked" route stays for development and testing). Checklist: privacy statement ("No data leaves your device; nothing is collected; unsaved text is kept locally for up to 30 days for recovery"), short description, permission justification text (`tools/store-listing.md`: single purpose "Manage TODO items locally in a browser tab"; `storage` "Saves your TODOs in the browser"; `unlimitedStorage` "Lets large TODO collections and backups be stored without a size limit"; no host permissions, no remote code, no data collection), 3–5 screenshots, icons, semantic version number, and a packaged zip made from the `extension/` folder without its `tests/` folder (planning documents and `tools/` are outside `extension/`).

**Deliverable:** Version 1.0 release candidate.

---

## 23. Acceptance Criteria

Each criterion ends with the test that checks it: `[todo-tests]`, `[relationship-tests]` or `[storage-tests]` (test pages in `extension/tests/`), or `[manual]` (a section of `manual-checklist.md`). `[manual, fixture]` means a manual measurement on the 1,000-item fixture.

| ID | Requirement | Expected result |
|---|---|---|
| AC-01 | Create TODO | A new item appears in the active group (the default group in the virtual views) with state Opened, default title, `createdAt` equal to `modifiedAt`, `color = null`, and survives a reload. [todo-tests] |
| AC-02 | Edit TODO | Changing title, comments, priority, color, state or URLs and saving updates `modifiedAt`; the values are the same after a reload. [todo-tests] |
| AC-03 | Delete TODO | A confirmation dialog appears. After confirming, the item is removed and its id is scrubbed from every other item's `linkedItemIds`. Undo restores the item and those links. [todo-tests, relationship-tests] |
| AC-04 | Duplicate TODO | The copy has a new id, state New, no links or subitems unless chosen, the same group, and sits directly after the original. [todo-tests] |
| AC-05 | Change state | State can be changed between New, Opened and Done in any direction; `doneAt` is set on entering Done and cleared on leaving. [todo-tests] |
| AC-06 | Change priority | Priority 0–4 can be set; the indicator shows the matching label; the value survives a reload. [todo-tests] |
| AC-07 | Change color | A picked color is stored as hex and shown with readable text; "Use default color" sets `null`. [todo-tests] |
| AC-08 | Add URL | Any number of URLs can be added, edited and removed; refused schemes show the message. [todo-tests] |
| AC-09 | Link TODOs | Linking A to B adds each id to the other's `linkedItemIds`, updates both `modifiedAt`, and both editors show the link. [relationship-tests] |
| AC-10 | Unlink TODOs | Removing the link removes both ids and updates both `modifiedAt`. [relationship-tests] |
| AC-11 | Create subitem | Creating or attaching a subitem sets `parentId`, keeps the group, and shows the child in the tree and in the related-items panel. [relationship-tests] |
| AC-12 | Prevent cycles | Setting an item as its own parent, or under any of its descendants, is rejected with a message, from the editor and from drag and drop. No data changes. [relationship-tests, manual] |
| AC-13 | Create group | A new group appears in the sidebar with a unique name and can be selected. [todo-tests, manual] |
| AC-14 | Rename group | A renamed group shows the new name everywhere; a duplicate name is refused. [manual] |
| AC-15 | Change group color | The group color persists after a reload and its text reaches 4.5:1. [manual] |
| AC-16 | Collapse sidebar | The hamburger collapses the sidebar to a narrow strip and reopens it; the state survives a reload. [manual] |
| AC-17 | Move between groups | Changing the group moves the item and its subtree to the target group, at the end of its list, and updates `modifiedAt`. [todo-tests] |
| AC-18 | Table view | The table shows color, title, priority, state, modified and links, and sorts by each sortable column. [manual] |
| AC-19 | Tile view | Tiles show title, priority, state, a comment excerpt and the link and subitem counts, in the item color. [manual] |
| AC-20 | Left click | Left-clicking an item opens it in the editor and shows the other items of its group in the panel. [manual] |
| AC-21 | Right click | Right-clicking opens the preview near the item, keeps the selection, and closes with Escape or [X]. [manual] |
| AC-22 | Related-items panel | The panel behaves as described in section 10 and AC-94, and selecting an item replaces the editor content without changing the active group. [manual] |
| AC-23 | Drag to group | Dragging an item onto a sidebar group moves it with its subtree; a subitem alone is refused with a message. [manual] |
| AC-24 | Drag to TODO link zone | Dropping on the middle of an item and choosing Link item creates the link on both sides. [manual, relationship-tests] |
| AC-25 | Drag to subitem zone | Dropping on the middle and choosing Make subitem (or on the Subitems zone) sets the parent; cycles, other groups and depth above 10 are refused with the reason. [manual, relationship-tests] |
| AC-26 | Restart browser | After closing and reopening Edge, items, groups and settings are unchanged. [manual, storage-tests] |
| AC-27 | Export | Export downloads a file named with date and time that contains exactly the keys listed in 19.1 and imports into an empty store without repairs. [storage-tests] |
| AC-28 | Import | An exported file imported into an empty store gives identical TODOs, groups and settings (compared field by field). [storage-tests] |
| AC-29 | No external dependencies | A scan of `extension/` finds only files written for this project, and `manifest.json` lists no remote origins. [manual] |
| AC-30 | Offline operation | With the network disabled, the whole manual checklist passes. [manual] |
| AC-31 | Delete parent | The user must choose detach, reparent or delete descendants. Delete descendants shows a confirmation with the item count and scrubs external links. [relationship-tests, manual] |
| AC-32 | Delete group | Allowed only while more than one group exists. Requires confirmation and a target group. Cancel changes nothing. [todo-tests, manual] |
| AC-33 | Autosave | Edits are saved after the debounce interval, on switching items, and on Save. A failed write shows a "not saved" indicator. [todo-tests] |
| AC-34 | Accessibility baseline | Dialogs and the preview have ARIA roles and managed focus. Text on any user-chosen color, group color, virtual-view color and priority indicator reaches a contrast of at least 4.5:1. Status messages are announced to screen readers and focus moves as described in section 5. [manual] |
| AC-35 | Import validation | A file with invalid structure is rejected and existing data is unchanged. A bad `color`, an over-long title or a badly formed URL is repaired, and the user is notified of each repair. [storage-tests] |
| AC-36 | Import failure after backup | If applying the import fails, the pre-import backup is restored in one write and a dialog informs the user. After a successful import the backup is kept and can be restored from Settings → Data. [storage-tests] |
| AC-37 | Import merge | The rules in 19.2 are followed: imported data overwrites items with the same ID, same-name groups (ignoring case) merge, missing link targets are dropped and listed in the report. [storage-tests] |
| AC-38 | Multi-tab sync | A change made in one open tab appears in another open tab without reload. [storage-tests] |
| AC-39 | Done cascade | Marking a parent Done marks its descendants Done. Reopening the parent restores the cascaded descendants' earlier states. A cascaded child cannot be reopened while the parent is Done. A subitem added under a Done parent keeps its own state. Each cascade is one undo step. [relationship-tests] |
| AC-40 | Depth limit | A hierarchy deeper than 10 levels is rejected from the editor, drag and drop, duplication and import. [relationship-tests] |
| AC-41 | Performance | The section 21 targets are met on the 1,000-item fixture. [manual, fixture] |
| AC-42 | Undo | Every basic operation except import can be undone. The history holds up to `undoLevels` entries (default 50), is kept in storage, and a toast informs the user. [todo-tests] |
| AC-43 | Virtual views | All four virtual views can be renamed and recolored, and each can be reset to its default. [manual] |
| AC-44 | Group names | An empty, over-long (64) or duplicate (ignoring case and accents) group name is refused. A new group gets a unique generated name "New group n". [todo-tests] |
| AC-45 | Action menu | Shift + right-click on an item opens the action menu, including Move Up and Move Down. [manual] |
| AC-46 | Search | Search is accent-insensitive; the prefix checkbox switches between start of field and start of word; panel find controls search only their panel. [todo-tests] |
| AC-47 | Subitem group move | Moving a subitem alone to another group is rejected; moving its parent moves the whole subtree. [relationship-tests] |
| AC-48 | Conflict in another tab | A change or deletion of the open item in another tab shows the banner or toast described in 9.1, and no edit is lost silently. [storage-tests] |
| AC-49 | Failed write | A failed write shows the "Could not save" banner, leaves the data unchanged, and the dragged or edited element returns to its old place. [storage-tests] |
| AC-50 | File URLs | `file:` links show Open and Copy path; Windows paths are converted; `javascript:` and `data:` are refused. [todo-tests, manual] |
| AC-51 | Import preview and report | The preview shows the counts before applying; the report lists repairs, dropped links, detached items and merged groups, and can be copied or saved. [manual] |
| AC-52 | Settings dialog | All settings in section 18 can be changed and reset; out-of-range values are refused inline. [manual] |
| AC-53 | Themes | Light and dark themes follow the system setting and every text/background pair reaches 4.5:1. [manual] |
| AC-54 | Empty states | Each empty state in section 5 shows its message and action; below 900 px the panels collapse as described. [manual] |
| AC-55 | Action menu access | The action menu opens with Shift+right-click, the "⋯" button and the Menu key / Shift+F10. [manual] |
| AC-56 | Keyboard navigation | Every list, tree, tile grid and the sidebar can be operated with the keys in section 5, and focus returns to the opening item after a dialog or preview closes. [manual] |
| AC-57 | Restore before import | After an import, "Restore" in Settings → Data returns the data to its state before the import in one atomic write. [storage-tests] |
| AC-58 | Recovery | Unsaved text kept in a recovery entry (9.1) is offered for restore at the next start; see AC-90 for when entries are written. [todo-tests] |
| AC-59 | Release | The packaged zip contains only the `extension/` content without `tests/`, and the privacy statement is present. [manual] |
| AC-60 | Default color | A new item has `color = null` and follows the theme palette in light and dark; picking a color stores hex; "Use default color" restores `null`. [todo-tests] |
| AC-61 | Test safety | A test page cannot run against the real storage adapter and shows the TEST MODE label. [storage-tests] |
| AC-62 | Screen reader | Save status, toasts, search counts and errors are announced, and focus moves as described in section 5. [manual] |
| AC-63 | Export file | The export contains exactly the keys listed in 19.1 and the file name has date and time. [storage-tests] |
| AC-64 | Safe mode | Unreadable or invalid data opens the safe-mode screen with the three choices; nothing is deleted without confirmation. Migration runs before the UI renders. [storage-tests, manual] |
| AC-65 | First start | The first start creates the default group and settings, shows the empty state and the one-time hint strip, and creates no sample data. [todo-tests] |
| AC-66 | New item visible | After "+ New TODO" the item is selected, its title is selected in the editor, and the toast offers [Show in list]; a filter that would hide it is cleared. [manual] |
| AC-67 | Own-write guard | A tab does not reload its own writes; another tab updates within one second. [storage-tests] |
| AC-68 | Backup reminder | The last-exported date turns amber after 30 days or 50 changes; clicking it exports; the reminder can be switched off. [manual] |
| AC-69 | Flush before operations | Export, import, restore, delete group, duplicate and undo save the open editor first. [todo-tests] |
| AC-70 | Phase rule | Every operation in Phases 2–6 is undoable, announced to screen readers, and covered by an acceptance criterion. [manual] |
| AC-71 | Compatibility table | The table in 2.2 has a result for each check before Phase 2 starts. [manual] |
| AC-72 | Writes only through `tx` | A test finds no direct data writes in `managers/` outside `tx`. [todo-tests] |
| AC-73 | Manual checklist | `manual-checklist.md` has a section for every `[manual]` criterion. [manual] |
| AC-74 | Title length | A 1,024-character title stays 1,024 characters after duplicate and import repair. [todo-tests] |
| AC-75 | Store text | `tools/store-listing.md` exists and matches the manifest permissions. [manual] |
| AC-76 | Text normalisation | `normalizeText` gives the same result for "Árvíztűrő" and "arvizturo"; search, group-name uniqueness and import matching use it. [todo-tests] |
| AC-77 | Moved items | Moved items are appended at the end of the target group in their previous order; the toast offers [Show in group] and [Undo]. [todo-tests] |
| AC-78 | UI state | Expanding a node or resizing a column in one tab does not change another open tab; `uiState` entries of deleted groups and items are dropped on load. [storage-tests] |
| AC-79 | Following links | Following a link, parent or subitem opens the item and its group; Back, Forward and Alt+Left / Alt+Right walk the visited items; deleted items are skipped. [manual] |
| AC-80 | Relationship information | Preview and editor show the breadcrumb, group, state, Done date and the subitem list with counts. [manual] |
| AC-81 | Item picker | The picker lists at most 50 results, shows disallowed items disabled with a reason, and works with the keyboard only. [manual] |
| AC-82 | Color picker | The picker offers the 12 swatches, the Default swatch, a validated hex field and Custom; every swatch has a text name. [manual] |
| AC-83 | Open and reload | After a reload or a bookmark the last view and item are shown; unknown ids in the address are ignored; the browser Back button works for followed links. [manual] |
| AC-84 | Subitem counts | Tiles, preview, status bar and the "Has subitems" filter use the counting rules in 7.3. [todo-tests] |
| AC-85 | Long titles and paths | A 10-level path and a 1,024-character title are shown cut with an ellipsis and a full tooltip, without breaking the layout. [manual] |
| AC-86 | Tab title | The tab title shows the open item or group and the "● " prefix while there are unsaved changes. [manual] |
| AC-87 | Extension update | After the extension is updated or reloaded, an open tab shows the "updated" banner, editing is disabled, unsaved text is offered after the reload. [manual] |
| AC-88 | Unexpected error | An uncaught error shows the "Something went wrong" banner, writes no data, sends nothing, and appears in the diagnostics list. [todo-tests, manual] |
| AC-89 | About and diagnostics | Settings → About shows the version, counts and size; "Copy diagnostics" copies text that contains no titles, comments or URLs. [manual] |
| AC-90 | Recovery timing | A recovery entry exists while a conflict banner is shown with edits, is removed when the edits are saved or discarded, and is offered at the next start otherwise. [storage-tests] |
| AC-91 | Relationship rules | `relationship-rules.js` rejects cycles, other-group parents and depth above 10 in unit tests from Phase 1, and the integrity check uses the same functions. [relationship-tests] |
| AC-92 | Tree drop | Dropping in the children area of an expanded parent reorders and reparents at once; dropping on an item shows the menu. [manual] |
| AC-93 | Duplicate dialog | Duplicate copies the item alone; "Duplicate…" offers the options and honors each of them. [todo-tests] |
| AC-94 | Related-items panel | The panel shows the Subitems, Linked items and Items-in-group sections with counts; each can be collapsed. [manual] |
| AC-95 | User guide | `docs/USERGUIDE.md`, `docs/USERGUIDE.html` and the help page `app/help.html` have the same headings and content (the two HTML files are generated from the Markdown by `tools/build-docs.mjs`); the HTML files load nothing from the internet and contain no inline script. [todo-tests] |
| AC-96 | Help page | The help page opens in a new tab of the extension from the Help button in the header, from F1 and from Settings → About; F1 is in the shortcuts cheat sheet. [todo-tests, manual] |
| AC-97 | Example lists | Every example list is valid data (the import check finds nothing to repair, the integrity check finds no problem), its groups are named "Example – …", and adding it only adds new groups and items (nothing existing is changed), as one undo step that takes everything back; the preview shows the numbers. [todo-tests] |
| AC-98 | Guide is true | Every statement of the guide is true for the shipped version: someone follows the guide once, step by step, and each step works as written. [manual] |

---

## 24. Future Extensions

The architecture should allow additional functionality without a major redesign:

- Due dates and reminders.
- Further keyboard shortcuts (the navigation keys in section 5 are part of 1.0).
- Touch screen support.
- Tags.
- Advanced filters.
- TODO history.
- Redo (undo of dangerous operations is part of version 1.0).
- Multiple selection and bulk operations.
- Graph visualization of linked TODOs.
- Markdown comments.
- Auto-linking of URLs inside comments.
- Browser context menu integration for creating TODOs from URLs.
- Optional browser synchronization.
- Optional IndexedDB storage for very large datasets.

These features are outside the initial version 1.0 scope.

---

## 25. Important Architectural Decisions

| Decision | Recommendation | Reason |
|---|---|---|
| Browser platform | Microsoft Edge Extension | Target platform |
| Extension standard | Manifest V3 | Current extension architecture |
| Application interface | Dedicated browser tab | Supports complex layouts |
| Framework | Vanilla JavaScript | No third-party dependencies |
| Module system | Native ES Modules | Maintainable architecture |
| Storage | chrome.storage.local | Native and offline |
| TODO identifiers | UUID | Stable references |
| Group membership | One physical group per TODO | Simple organization |
| System groups | Virtual filtered views | Avoid duplicated items |
| Parent relationships | Single parent | Predictable hierarchy |
| Linked relationships | Bidirectional | Navigation from either item |
| Drag and drop | Native HTML API | No external dependency |
| UI updates | Event-driven | Loose coupling |
| Data backup | JSON | Portable and readable |
| Editing | Autosave with explicit save option | Convenient and reliable |
| Storage layout | One `todos` key, one `groups` key, batched writes | Atomic relationship changes |
| Multiple tabs | Allowed, live sync via `storage.onChanged` | No single-tab restriction |
| Quota | `unlimitedStorage` permission | No quota concern |
| Hierarchy | Same group only, depth limit 10 | Predictable moves and display |
| Naming | "Manager" (e.g. `StorageManager`) | One consistent term |
| Scope of 1.0 | All phases, including drag and drop | Owner decision |
| Undo | All basic operations except import, history in storage, 50 levels by default | Safe daily use |
| Cross-tab writes | Read-modify-write inside `navigator.locks` | No lost updates |
| Localization | Native `chrome.i18n`, English only in 1.0 | Standard, dependency-free, translation later |
| Themes | Light and dark, following the system | Comfortable use |
| Writes | UI updates after a successful write | Data and display stay consistent |
| Release | Edge Add-ons store, "load unpacked" for development | Normal distribution |
| Touch | Not supported in 1.0 | Mouse and keyboard only |
| Item color | `null` = theme default, hex only when picked | Works in both themes |
| Development tooling | Allowed if not shipped; extension in `extension/`, tools in `tools/` | Packaging and tests without runtime dependencies |
| Redo | Not in 1.0 | Keeps the undo history simple |
| Data changes | One `StorageManager.transaction` per user action | Lock, validation, undo and revision in one write |
| Phase order | Safety (storage, undo, backups) before features | Data is protected from the start |

---

## 26. Recommended Implementation Order

The most important architectural dependency is the **TODO relationship system**, and the second is the **safe write path** (`StorageManager.transaction`, undo, integrity check). Although the user interface is central to the application, the data model must support linking and hierarchy correctly from the beginning, and every operation must use the safe write path.

```text
1. Extension Foundation (manifest, service worker, shell, compatibility check)
          │
          ▼
2. Data Models, relationship rules, StorageManager and SettingsManager (transaction, lock, revision, test adapter, integrity check)
          │
          ▼
3. Undo engine, toast/banner, i18n helper, theme tokens
          │
          ▼
4. TODO Manager, minimal item list and Editor (autosave, conflict, recovery, delete-parent dialog, Done cascade)
          │
          ▼
5. Group Manager, Sidebar, virtual views
          │
          ▼
6. Settings dialog, basic Export / Import with backup and restore
          │
          ▼
7. Table / Tile views, search, filter, preview, action menu, keyboard navigation
          │
          ▼
8. Relationship Manager and Related Items Panel
          │
          ▼
9. Drag and Drop
          │
          ▼
10. Import report, performance, accessibility verification, testing, release
```

---

## Final System Summary

**My TODO List** will be a fully offline-capable Microsoft Edge extension with a modular, dependency-free architecture.

Its core differentiating features will be:

- **Flexible TODO relationships:** Both parent-child hierarchies and bidirectional links.
- **Advanced organization:** Customizable groups with a collapsible sidebar.
- **Multiple views:** Table and tile visualization.
- **Efficient navigation:** Left-click editing, right-click floating previews, and a dedicated adjacent TODO navigation panel.
- **Drag-and-drop management:** Move, reorder, link, and organize items visually.
- **Local data ownership:** Browser storage with JSON backup and restore.

The system is designed to remain simple enough to maintain using native JavaScript while providing a foundation for more advanced TODO management functionality in future versions.

**Recommended next step:** When a review cycle finds no new Gaps, create `AIPrompt/breakdown-outline.md` (see section 22) and break the work down into tasks, starting with the Phase 1 compatibility check.

---

## Questions and Suggestions

Legend: **Gap** = missing or contradictory requirement, **Question** = needs an owner decision, **Suggestion** = optional improvement. Answer inline under each item (`A:`); answered items get folded into the plan body and marked **Resolved**.

### Review cycle 1 — 2026-11-18 (all 34 items answered and resolved on 2026-11-23)

| # | Type | Topic | Owner answer (short) | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Storage key layout | One `todos` key | 14.2 |
| 2 | Gap | Recovery of half-finished relationship writes | Batched write + startup integrity check | 14.4 |
| 3 | Question | Multi-tab handling | Live sync via `storage.onChanged` | 14.4 |
| 4 | Gap | Quota | Use `unlimitedStorage` | 2.2, 14.2 |
| 5 | Gap | Group deletion and Inbox | Any group deletable while more than one exists; always confirm | 4.3 |
| 6 | Question | Field limits | Title max 1024, no other limits | 3.5 |
| 7 | Gap | `sortOrder` strategy | Gap-based integer, per group, subitems ordered too | 3.5 |
| 8 | Gap | What counts as a modification | All changes | 3.5 |
| 9 | Suggestion | `doneAt` timestamp | Accepted | 3.1, 3.2 |
| 10 | Gap | Cascading state and group | Parent Done cascades with revert; no cross-group hierarchy | 3.2, 11.1 |
| 11 | Gap | Parent delete | Delete descendants scrubs links, confirm with message | 11.1 |
| 12 | Gap | Recursive duplication links | Internal links point to the copies | 13 |
| 13 | Question | Depth limit | 10 | 11.1 |
| 14 | Suggestion | Parent field in editor | Accepted | 9.1 |
| 15 | Gap | Delete confirmation and undo | Always confirm, undo in 1.0 | 9.1, 14.4 |
| 16 | Gap | Autosave details | 5 min, configurable; flush on switch; failure indicator | 9.1 |
| 17 | Gap | New TODO flow | Always add to current view; title required with default | 9.1 |
| 18 | Question | Virtual view customisation | All four, name and color, stored in `settings.virtualViews` | 4.2, 14.2 |
| 19 | Gap | Item actions menu | Wanted | 8.2 |
| 20 | Gap | Empty states, narrow windows | Responsive, auto-sized, user-resizable | 5 |
| 21 | Gap | Drag-and-drop ambiguity | No keyboard alternative | 12.3 |
| 22 | Gap | Reordering in sorted/virtual views | Reordering = dragging to another position | see cycle 2, item 15 |
| 23 | Suggestion | Accessibility baseline | Accepted | 22, AC-34 |
| 24 | Question | Search semantics | Accent-insensitive, prefix, scope selectable, filter bar on top | 5, 15 |
| 25 | Gap | Import merge rules | Newer wins, same-name groups merge, missing links dropped | 19.2 |
| 26 | Gap | Import limits and backup | No size limit, backup in storage, auto restore | 19.2 |
| 27 | Suggestion | Last-exported date | Accepted | 5, 19.1 |
| 28 | Gap | Service worker role | Stateless, focuses existing tab | 2.2 |
| 29 | Gap | Manifest specifics | "Make it cleaner" | 2.2 |
| 30 | Gap | URL and color handling | No CSS injection | 3.5, 20 |
| 31 | Gap | Testing approach | Accepted | 21.1 |
| 32 | Gap | Acceptance criteria coverage | "Make it cleaner" | 23 (AC-03, 12, 28, 31–42) |
| 33 | Gap | Terminology | `StorageManager`, "Manager" everywhere | 16 |
| 34 | Suggestion | Scope of first release | Implement everything in 1.0 | 25 |

Items 22, 29 and 32 were only partly specified by the answers. Cycle 2 asks the remaining questions.

---

### Review cycle 2 — 2026-11-23 (all 24 items answered; 23 resolved, 1 deferred)

| # | Type | Topic | Owner answer (short) | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Multi-tab write lost updates | Approved: read-modify-write in `navigator.locks` | 14.4 |
| 2 | Gap | Live sync vs unsaved edits | A deletion in one tab deletes everywhere | 9.1 (changed-item case: cycle 3, item 1) |
| 3 | Question | 5-minute autosave | Keep 5 min, also flush on blur and `visibilitychange` | 9.1 (meaning of "blur": cycle 3, item 2) |
| 4 | Suggestion | Cost of one big key | Approved | 14.4 |
| 5 | Gap | Default group, group names | Default group, state Opened, unique non-empty names, generated `TODO-n` | 3.5, 9.1 |
| 6 | Gap | Undo scope | All basic operations except import, 50 levels, in storage, toast | 14.2, 14.4 |
| 7 | Gap | Move of a single child | Rejected | 11.1 |
| 8 | Gap | Done cascade edge cases | Own state; revert; no reopen while parent Done; one undo step | 3.2 |
| 9 | Gap | Depth enforcement | Import detaches violating item | 11.1 |
| 10 | Gap | Hierarchy display | Nested tree, Related Items shows subitems | 7.3 |
| 11 | Gap | Action menu trigger | Shift+right-click | 8.2 |
| 12 | Gap | Search UI | Same control everywhere; top one is global; start-of-field/word checkbox | 15 |
| 13 | Gap | Virtual view customisation | Reset required; same name as group allowed | 4.2 |
| 14 | Gap | Empty states, minimum size | Postponed | 5 (deferred, see cycle 3, item 19) |
| 15 | Gap | Reordering semantics | Only in a physical group with manual order | 7.3 |
| 16 | Question | Mouse-only operations | Move Up / Move Down in the item context menu | 7.3, 8.2 |
| 17 | Gap | Import merge contradiction | Imported data overwrites | 19.2 (remaining holes: cycle 3, item 8) |
| 18 | Gap | Backup lifetime | One slot, deleted after success, dialog on restore, atomic | 19.2 |
| 19 | Gap | Import sanitising | Repair and notify; `file:` URLs allowed | 3.5, 19.2, 20 |
| 20 | Question | Manifest values | `tabs` permission accepted if needed; artwork proposal requested | 2.2 (artwork: cycle 3, item 18) |
| 21 | Gap | Colors and readability | WCAG AA 4.5:1 for all colors | 3.5, AC-34 |
| 22 | Gap | `modifiedAt` bumps | As suggested | 3.5 (confirmation: cycle 3, item 20) |
| 23 | Suggestion | UI language | Localization-ready | 2.2, 16 |
| 24 | Suggestion | Update `CLAUDE.md` | Accepted; `CLAUDE.md` updated | `CLAUDE.md` |

---

### Review cycle 3 — 2026-11-23 (all 20 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Remote change vs unsaved edit | Banner: keep mine / load theirs / compare; restore after remote delete | 9.1 |
| 2 | Question | Meaning of "flush on blur" | Tab hidden / window blur only; countdown shown; Ctrl+S | 9.1 |
| 3 | Gap | `file:` URLs | Open + Copy path; Windows paths converted; script schemes refused | 3.5, 20 |
| 4 | Gap | Undo granularity | One step per user action; header button; Ctrl+Z outside text fields; 8 s toast | 14.4 |
| 5 | Gap | Undo history storage | Inverse patches, shared by tabs, cleared after import | 14.2, 14.4 |
| 6 | Gap | Done-cascade invariants | Rule only for marked children; tooltip; markers cleared on detach | 3.2 |
| 7 | Gap | Group name rules | 64 chars, trimmed, unique ignoring case and accents, "New group n" | 3.5 |
| 8 | Gap | Import merge cases | Merge vs replace, integrity check, settings opt-in, reject newer schema | 19.2 |
| 9 | Gap | Import report | One collapsible report, copy/save, repair rules | 19.2 |
| 10 | Gap | Tree with sort, filter, search | Siblings sort, greyed parent, badge, counts, flat tiles | 7.3 |
| 11 | Gap | Reordering details | Manual order default; virtual views read-only; blue line vs box | 7.3 |
| 12 | Gap | Action menu access | "⋯" button, Menu key, Shift+F10, hint, long press | 8.2 |
| 13 | Gap | Search scope | Three-value scope selector; checkbox remembered, default word start | 15 |
| 14 | Gap | Settings screen | Gear button, Settings dialog, ranges | 18 |
| 15 | Gap | Failed writes | UI updates after successful write; banner; 5 s lock timeout | 14.4 |
| 16 | Gap | Indicator contrast, theme | Labelled indicators; light and dark theme | 3.5 |
| 17 | Question | Localization | `chrome.i18n` | 2.2, 16 |
| 18 | Question | Icon artwork | Accepted | 2.2 |
| 19 | Question | Empty states | Specified in Phase 4 | 5, 22 |
| 20 | Question | Renumbering and `modifiedAt` | Confirmed | 3.5 |

---

### Review cycle 4 — 2026-11-23 (all 12 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Conflict banner details | Compare view, restore with same id, recovery entries | 9.1, 14.2 |
| 2 | Gap | Undo mechanics | Undo-to-step N, truncation prompt, own key, settings not undoable | 14.4 |
| 3 | Gap | Replace import recovery | Backup kept until next import, Restore button | 19.2 |
| 4 | Gap | Group matching on import | Same normalisation, id mapping, default group rule | 19.2 |
| 5 | Gap | Reordering controls when read-only | Hidden or disabled with tooltip; sort per group | 7.3, 18 |
| 6 | Gap | Keyboard navigation model | Roving focus, defined keys, cheat sheet | 5 |
| 7 | Question | Touch support | Not in 1.0 | 8.2, 24 |
| 8 | Gap | Search scope vs filters | "Active view" / "All groups", banner | 15 |
| 9 | Gap | Themes and user colors | Two default palettes, theme override, contrast display | 3.5, 18 |
| 10 | Gap | Settings dialog behaviour | Live apply, reset all, cleanup on group delete | 18 |
| 11 | Question | Distribution and release | Edge Add-ons store, migration tests | 14.4, 22 |
| 12 | Gap | Localization details | Plural keys, `Intl`, missing-key test | 2.2 |

---

### Review cycle 5 — 2026-11-23 (all 8 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Default color in two themes | `color = null` means theme default | 3.1, 3.5, 19.2, 20 |
| 2 | Gap | Export file contents | Fixed key list, name with date and time, toast | 19.1 |
| 3 | Gap | Restore-before-import | Confirmation with counts, history cleared, other tabs notified | 19.2 |
| 4 | Gap | Recovery entries lifecycle | 30 days, cap 20, never overwrite, delete button | 9.1 |
| 5 | Gap | Tests touching real data | Storage adapter, in-memory in tests, banner | 14.3, 21.1 |
| 6 | Question | Development tooling, repo layout | Tooling allowed if not shipped; `extension/`, `tools/` | 1, 16 |
| 7 | Gap | Screen reader announcements | `aria-live`, focus rules | 5, AC-34 |
| 8 | Gap | Redo and shortcut conflicts | Redo removed from 1.0; shortcut rules | 5, 14.4 |

---

### Review cycle 6 — 2026-11-23 (all 8 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Own writes echo through `onChanged` | `meta.revision` and `meta.writerId` | 14.2, 14.4 |
| 2 | Gap | Startup failure, migration | Migration before UI; safe-mode screen | 14.4 |
| 3 | Gap | First start | Default group, hint strip, no sample data | 14.4 |
| 4 | Gap | Drag and drop vs hierarchy rules | Middle of item → menu; edges → reorder | 12 (leftover rows: cycle 7, item 5) |
| 5 | Gap | New item may be invisible | Select, open editor, toast with [Show in list] | 9.1 |
| 6 | Gap | Flush before other operations | Export, import, restore, delete group, duplicate, undo | 14.4 |
| 7 | Question | Comments and URL entries | Plain text; label optional; no "open all" | 3.5, 24 |
| 8 | Suggestion | Backup reminder | Amber date, "Export now", switch in Settings | 5, 18 |

Small editorial fixes made while folding these in: "application services" became "application managers" (12.3, 2.1), a duplicated saved/unsaved bullet in 9.1 was merged, the settings table in section 18 got the new settings, and the import step 3 now allows `null` colors.

---

### Review cycle 7 — 2026-11-23 (all 11 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Phases and build order | Safety before features; seven re-planned phases; phase rule | 22, 26, AC-70 |
| 2 | Gap | `StorageManager` interface | `transaction(mutatorFn)`, typed errors, read helpers | 14.3 |
| 3 | Gap | Module tree | New components, managers and core modules; `extension/` root | 16 |
| 4 | Gap | Nullable colors | Groups and virtual views `null`; `defaultColor`; color filter | 4.1, 4.2, 14.2, 15, 18 |
| 5 | Gap | Section 12 leftovers | One clear table, drop menu diagram, refused drops | 12 |
| 6 | Gap | Sidebar menu for virtual views | Rename, color, reset only; counts include subitems | 6 |
| 7 | Question | Default state of new items | Setting "State of new items", default Opened | 9.1, 18 |
| 8 | Question | Minimum Edge version | 110, confirmed by Phase 1 check | 2.2, 22 |
| 9 | Gap | Duplicate details | After the original, same parent, `duplicateTitle`, toast | 13 |
| 10 | Gap | Coarse acceptance criteria | Rewritten as observable results with test page tags | 23 |
| 11 | Suggestion | Integrity check cost | Run only when the revision changed | 14.2, 14.4 |

---

### Review cycle 8 — 2026-11-23 (all 6 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | What the `transaction` mutator may do | `tx` object records before-states; only touched records cloned | 14.3 |
| 2 | Gap | Title length after adding text | One cut rule with ellipsis, one helper, one test | 3.5, 13, 19.2 |
| 3 | Gap | Basic import/export in Phase 3 | Plain result dialog in Phase 3, collapsible report in Phase 7 | 22 |
| 4 | Suggestion | Manual test checklist | `manual-checklist.md` | 16, 21.1 |
| 5 | Suggestion | Store listing text | `tools/store-listing.md`, wording also in Settings → Data | 18, 22 |
| 6 | Suggestion | Compatibility check results | Table in 2.2, lock fallback `meta.lock` | 2.2, 14.4 |

---

### Review cycle 9 — 2026-11-23 (all 5 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Per-view settings for virtual views | `uiState.views` keyed by `group:<id>` / `view:<name>`; reset action | 14.2, 18 |
| 2 | Gap | Virtual view layout | Group column, group label on tiles, no headers, modified date default | 7.3 |
| 3 | Gap | Status bar counts | Active view after filters; "Showing 12 of 42"; renamed labels | 5 |
| 4 | Suggestion | Criteria for process decisions | AC-71 to AC-75 | 23 |
| 5 | Suggestion | Breakdown outline | Status line and `breakdown-outline.md` when a cycle finds no Gaps | 22 |

`CLAUDE.md` was updated to mention `StorageManager.transaction` and the `tx` object.

---

### Review cycle 10 — 2026-11-23 (all 4 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | UI state synced live | Separate `uiState`, debounced, not synced, no undo, not exported | 14.2, 14.3, 14.4, 18 |
| 2 | Gap | Screen after changes in another tab | View revalidation rules | 14.4 |
| 3 | Suggestion | ARIA patterns | Pattern table per component | 5 |
| 4 | Suggestion | Test adapter with lock and `onChanged` | Two managers on one adapter, `simulateDelay()` | 21.1 |

Small editorial fix while folding these in: the import rule for group matching no longer mentions view layout, because `uiState` is not imported.

---

### Review cycle 11 — 2026-11-23 (all 4 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Clean-up of `uiState` | Lazy pruning on load and after sync | 14.4, 18 |
| 2 | Gap | Write semantics of `uiState` | Merge by view key, ignore `onChanged`, silent failure, defaults | 14.4 |
| 3 | Gap | Position of moved items | Appended at the end, previous order, toast with [Show in group] | 4.3 |
| 4 | Suggestion | One normalisation function | `normalizeText` in `utils/text-utils.js` | 15, 16, AC-76 |

Acceptance criteria AC-76 to AC-78 were added for the three decisions.

---

### Review cycle 12 — 2026-11-23 (all 4 items resolved by accepting the suggested answers, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Following links into another group | Switch to the group; Back/Forward, Alt+Left/Right, 50 entries | 10, 5 |
| 2 | Gap | Relationship information in preview and editor | Breadcrumb, group, state, Done date, subitem list | 8.2 |
| 3 | Suggestion | One item picker | `item-picker` popover with disabled reasons | 9.1, 16 |
| 4 | Suggestion | Color picker | 12 named swatches, Default, hex field, Custom | 9.1 |

Acceptance criteria AC-79 to AC-82 were added for the four decisions.

---

### Review cycle 13 — 2026-11-23 (all 5 items answered with suggested answers and accepted, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | View shown on open and reload | `uiState.last` and a validated address hash; Back button works for followed links | 14.2, 14.4 |
| 2 | Gap | Meaning of subitem counts | Direct children in tiles, preview and filter; all levels in the status bar | 7.3 |
| 3 | Gap | Long breadcrumb and titles | Group › parent › item with "…"; ellipsis and tooltip | 8.2 |
| 4 | Suggestion | Browser tab title | "<item> — My TODO List", "● " prefix for unsaved changes | 5 |
| 5 | Suggestion | Picker in ARIA and keyboard model | `combobox` + `listbox`; Down opens, Esc closes | 5 |

Acceptance criteria AC-83 to AC-86 were added for the four user-visible decisions.

---

### Review cycle 14 — 2026-11-23 (all 3 items resolved by accepting the proposals in the findings, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Extension update leaves open tabs dead | Detect invalid context, banner "[Reload this tab]", unsaved text kept in `sessionStorage` | 14.4, 2.2 |
| 2 | Gap | Unexpected errors | Global handler, banner, no data written, last 20 errors kept in memory | 14.4 |
| 3 | Suggestion | About and diagnostics | Settings → About with version, counts, size, "Copy diagnostics" | 18 |

Acceptance criteria AC-87 to AC-89 were added, and `privacy.html` and `core/error-handler.js` were added to the module tree.

---

### Review cycle 15 — 2026-11-23 (all 5 items resolved by accepting the proposals, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | When recovery entries are written | On conflict, while editing under a conflict banner, and after a failed save; never on close | 9.1 |
| 2 | Gap | Relationship rules needed before Phase 5 | `core/relationship-rules.js` in Phase 1 with tests; Phase 5 adds the user-facing parts | 11.3, 16, 22, 26 |
| 3 | Gap | Tree drop vs drop menu | Children area reorders and reparents at once; the item itself shows the menu | 7.3, 12 |
| 4 | Gap | Advanced duplicate dialog | Duplicate = instant copy; "Duplicate…" opens the dialog; in 1.0 | 13, 22 |
| 5 | Gap | Content of the right-hand panel | Three collapsible sections: Subitems, Linked items, Items in group | 10 |

Acceptance criteria AC-90 to AC-94 were added. AC-22 and AC-58 were rewritten to agree with these decisions.

---

### Review cycle 16 — 2026-11-23 (all 3 items resolved by accepting the proposals, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Phase 2 has no list | Minimal flat item list in Phase 2, replaced in Phase 4 | 22 |
| 2 | Gap | Delete-parent dialog and Done cascade placement | Both in Phase 2; Phase 5 keeps creation and navigation of relationships | 22, 26 |
| 3 | Gap | Acceptance criteria without tests | Every criterion (AC-01 to AC-94) has a test tag; AC-29 and AC-30 are measurable | 23 |

---

### Review cycle 17 — 2026-11-23 (the 1 item resolved by accepting the proposal, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Settings and message catalogue needed before Phase 3 | `SettingsManager` in Phase 1; Phase 3 adds only the dialog and theme override; each phase adds its own messages | 2.2, 22, 26 |

---

### Review cycle 18 — 2026-11-23 (both items resolved by accepting the proposals, 2026-11-23)

| # | Type | Topic | Decision | Resolved in |
|---|---|---|---|---|
| 1 | Gap | Features not assigned to a phase | Error handler and update banner in Phase 1; color picker and tab title in Phase 2; About, shortcuts cheat sheet and privacy page in Phase 3; breadcrumb, last view and Back/Forward in Phase 4; item picker and link following in Phase 5 | 22 |
| 2 | Gap | Safe mode needs Phase 3 pieces | Own raw export in Phase 1; restore button shown only when a backup exists and wired in Phase 3 | 22 |

---

### Review cycle 19 — 2026-11-23

Cycle 19 checked the phases after the cycle 18 changes: every feature of sections 5–19 against the phase lists, every phase against the things it needs from earlier phases, and every acceptance criterion (AC-01 to AC-94) against a task. Two small wording fixes were made directly (the hint strip is part of Phase 1, and Phase 5 now lists the editor sections it adds).

**Result: no new Gaps, no open Questions, no open Suggestions.**

- Compatibility check results (2.2) are still "open". They are answered by implementation task 1.2, not by more review.
- Items that depend on the owner and are not Gaps: the artwork (a replaceable SVG is proposed), and the wording of the privacy statement.

**Status: ready for breakdown.** The breakdown outline is `AIPrompt/breakdown-outline.md` (7 epics, 74 tasks).
