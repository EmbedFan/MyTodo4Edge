# System Plan — My TODO List

**Project:** My TODO List  
**Platform:** Microsoft Edge Browser Extension  
**Version:** 1.0 — Initial System Design  
**Architecture:** Local-first, modular, dependency-free  
**Third-party libraries:** Not allowed  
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
    ├── Application Services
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

---

## 3. TODO Item Data Model

Each TODO item is represented by a JavaScript object.

### 3.1 TODO Properties

| Property | Type | Description |
|---|---|---|
| id | UUID | Unique item identifier |
| title | String | TODO title |
| createdAt | ISO Date | Creation timestamp |
| modifiedAt | ISO Date | Last modification timestamp |
| comments | String | Detailed notes |
| priority | Enum | Priority level |
| color | String | Item background color |
| urls | Array | Associated URLs |
| linkedItemIds | Array | References to related TODOs |
| parentId | UUID / null | Parent TODO |
| groupId | UUID | Assigned group |
| state | Enum | Current TODO state |
| sortOrder | Number | Position within group |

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
const todo = {
    id: "todo-001",
    title: "Implement TODO editor",
    createdAt: "2026-11-17T10:00:00Z",
    modifiedAt: "2026-11-17T11:30:00Z",
    comments: "Create the editor panel.",
    priority: 3,
    color: "#FFF3CD",
    urls: [
        {
            id: "url-001",
            label: "Documentation",
            url: "https://example.com"
        }
    ],
    linkedItemIds: ["todo-002", "todo-003"],
    parentId: null,
    groupId: "group-001",
    state: "opened",
    sortOrder: 100
};
```

The URL list is extendable without a predefined limit.

---

## 4. Group Management

Groups provide the primary organizational structure. Each TODO belongs to one group.

### 4.1 Group Properties

| Property | Type | Description |
|---|---|---|
| id | UUID | Unique group identifier |
| name | String | Editable group name |
| color | String | Group background color |
| createdAt | ISO Date | Creation timestamp |
| modifiedAt | ISO Date | Modification timestamp |
| sortOrder | Number | Sidebar position |
| isSystem | Boolean | Identifies protected groups |

### 4.2 Default Groups

1. **All Items** — Virtual group displaying all TODOs.
2. **Opened** — Virtual group displaying TODOs with state `opened`.
3. **New** — Virtual group displaying TODOs with state `new`.
4. **Done** — Virtual group displaying TODOs with state `done`.
5. **Inbox** — Default physical group for new TODOs.

Additional user-defined groups can be created.

System views such as **All Items**, **Opened**, and **Done** are filtered views, not physical storage groups. This prevents an item from needing to belong to multiple physical groups.

The visible name and color of the Opened view can be customized without changing its filtering behavior.

### 4.3 Group Operations

Users can create, rename, delete, recolor, and reorder groups; move TODOs between groups; and display the number of TODOs in each group. When deleting a group, the application should offer to move its TODOs to another group.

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

---

## 6. Left Sidebar

The sidebar contains navigation links to groups and system views.

- **Group navigation:** Clicking a group displays its TODO items.
- **Collapse and expand:** A hamburger button collapses the sidebar into a narrow navigation strip.
- **Group colors:** Each group can have an individually configured background color.
- **Group editing:** Right-clicking a group opens a context menu with Rename Group, Change Color, Add Group, Move Up, Move Down, and Delete Group. System views expose only applicable actions.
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

The selected visualization mode should be remembered for each group.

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

The floating box appears near the clicked item, stays inside the viewport, scrolls for long content, supports clickable URLs and related items, and closes using Escape or its close button. A compact context-action menu can also be included.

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

GROUP
[ Select Group ]

[ Save ] [ Duplicate ] [ Delete ]
```

The editor supports creating, editing, deleting, and duplicating items; changing state, priority, and group; managing comments and URLs; creating and removing links; and adding subitems.

Changes should be saved automatically after a short debounce interval. An explicit Save button can also be provided. The editor should indicate whether changes are saved.

---

## 10. Related TODO Navigation Panel

A scrollable panel to the right of the TODO editor displays other TODOs belonging to the same group.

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
- Parent-child relationships remain valid across groups.
- Deleting a parent must not silently delete its children.
- A TODO can have multiple children but only one direct parent.

When deleting a parent, the user should choose whether to detach, reparent, or delete its descendants.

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

### 11.3 Relationship Representation

```javascript
{
    id: "todo-001",
    parentId: "todo-010",
    linkedItemIds: ["todo-002", "todo-003"]
}
```

Relationship modifications should always go through a central relationship manager to ensure consistency.

---

## 12. Drag-and-Drop System

| Source | Destination | Action |
|---|---|---|
| TODO | Group | Move to group |
| TODO | TODO | Create relationship |
| TODO | TODO subitem area | Make child |
| TODO | Linked-items area | Create bidirectional link |
| TODO | List position | Reorder |
| Group | Sidebar position | Reorder group |
| TODO | Right navigation panel | Link or reorder, depending on drop zone |

### 12.1 Drop-Zone Behavior

Specific drop zones avoid ambiguity:

```text
┌─────────────────────────────────┐
│ TODO B                          │
│                                 │
│ [ Make Subitem ] [ Link Item ]  │
└─────────────────────────────────┘
```

Dragging TODO A onto TODO B allows the user to select the intended operation; dropping onto an explicit relationship zone performs it immediately.

### 12.2 Visual Feedback

The dragged item becomes semi-transparent; valid targets are highlighted; invalid targets show a prohibited indicator; the intended operation is displayed; and the target group or TODO is highlighted.

### 12.3 Validation

Before completing a drag operation, validate source and destination, existing relationships, hierarchy cycles, target permissions, and whether an existing relationship would change. All data modifications must pass through application services rather than direct UI manipulation.

---

## 13. TODO Duplication

Duplicating an item creates a new TODO with a new unique ID, the same title (optionally prefixed with "Copy of"), comments, priority, color, URLs, and group, a state reset to New by default, and new timestamps.

By default, existing links and subitems are not copied.

An advanced duplication dialog may offer:

```text
Duplicate TODO

☑ Copy properties
☑ Copy URLs
☐ Copy linked-item relationships
☐ Duplicate subitems recursively

[ Cancel ] [ Duplicate ]
```

Recursive duplication must generate new IDs for every copied descendant.

---

## 14. Data Storage Architecture

### 14.1 Storage Technology

Use `chrome.storage.local`, a native browser extension API. No external database is required. Request only the permissions needed.

### 14.2 Storage Structure

```javascript
{
    schemaVersion: 1,
    todos: {
        "todo-001": {},
        "todo-002": {},
        "todo-003": {}
    },
    groups: {
        "group-001": {},
        "group-002": {}
    },
    settings: {
        sidebarCollapsed: false,
        defaultView: "list",
        groupViews: {
            "group-001": "tiles",
            "group-002": "list"
        }
    }
}
```

In actual browser storage, collections should use separate keys to avoid rewriting the entire application state for every modification. For larger datasets, individual TODO records or partitioned storage keys can reduce unnecessary writes.

### 14.3 Storage Manager

```javascript
class StorageManager {
    async getTodo(id) {}
    async saveTodo(todo) {}
    async deleteTodo(id) {}
    async getAllTodos() {}
    async getGroups() {}
    async saveGroup(group) {}
    async saveSettings(settings) {}
}
```

### 14.4 Data Integrity

- Serialize conflicting modifications.
- Validate data before saving.
- Prevent dangling references.
- Maintain relationship consistency.
- Handle storage errors.
- Support schema migration.
- Avoid lost updates from multiple open application tabs.

Because `chrome.storage.local` does not provide multi-record database transactions, relationship operations need carefully designed consistency and recovery handling. A single application tab can serve as the initial supported editing environment. Multi-tab editing requires additional coordination.

---

## 15. Search and Filtering

Global search should cover TODO title, comments, URL labels, URL addresses, and group names.

| Filter | Values |
|---|---|
| State | New, Opened, Done |
| Priority | None, Low, Normal, High, Critical |
| Group | Any group |
| Color | Selected colors |
| Has links | Yes / No |
| Has subitems | Yes / No |

Search and filtering should work in both table and tile views.

---

## 16. Application Module Structure

```text
my-todo-list/
├── manifest.json
├── background/
│   └── service-worker.js
├── app/
│   ├── index.html
│   ├── main.js
│   ├── core/
│   │   ├── app-controller.js
│   │   ├── event-bus.js
│   │   └── constants.js
│   ├── models/
│   │   ├── todo-model.js
│   │   └── group-model.js
│   ├── services/
│   │   ├── todo-service.js
│   │   ├── group-service.js
│   │   ├── relationship-service.js
│   │   ├── storage-service.js
│   │   ├── search-service.js
│   │   └── settings-service.js
│   ├── components/
│   │   ├── sidebar.js
│   │   ├── todo-list.js
│   │   ├── todo-table.js
│   │   ├── todo-tiles.js
│   │   ├── todo-editor.js
│   │   ├── todo-preview.js
│   │   ├── related-items.js
│   │   ├── context-menu.js
│   │   ├── color-picker.js
│   │   └── drag-drop.js
│   ├── styles/
│   │   ├── main.css
│   │   ├── layout.css
│   │   ├── sidebar.css
│   │   ├── todo-list.css
│   │   ├── todo-editor.css
│   │   └── dialogs.css
│   └── utils/
│       ├── date-utils.js
│       ├── id-utils.js
│       ├── validation.js
│       └── dom-utils.js
├── assets/
│   └── icons/
└── tests/
    ├── todo-tests.html
    ├── relationship-tests.html
    └── storage-tests.html
```

All application modules use native JavaScript ES Modules.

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
    VIEW_CHANGED: "view:changed"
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
| Sidebar collapsed | Remembers sidebar state |
| Default visualization | List or tiles |
| Group visualization | Individual view mode per group |
| Table sorting | Remembers sorting configuration |
| Tile size | Controls card dimensions |
| Editor width | Remembers editor panel width |
| Navigation width | Remembers right panel width |
| Default priority | Priority for new items |
| Default TODO color | Initial item background color |

Panel widths can be adjusted by dragging separators.

---

## 19. Import and Export

### 19.1 Export

Export all application data to a JSON file such as `my-todo-backup-2026-11-17.json`.

The backup includes TODO items, groups, relationships, settings, and schema version.

### 19.2 Import

1. Validate the JSON structure.
2. Check the schema version.
3. Validate item references.
4. Detect ID conflicts.
5. Offer replacement or merging.
6. Create a backup before replacing existing data.

Import and export can use native browser APIs; no third-party libraries are necessary.

---

## 20. Security Requirements

- **HTML injection prevention:** Render user-generated titles, comments, and URL labels as text rather than unsafe HTML.
- **URL validation:** Accept only explicitly permitted protocols such as HTTP and HTTPS.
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

---

## 22. Development Phases

### Phase 1 — Extension Foundation

**Goal:** Create the basic application infrastructure.

1. Create Manifest V3 configuration.
2. Implement extension toolbar button.
3. Open the application in a browser tab.
4. Create main application layout.
5. Implement local storage.
6. Create TODO and group data models.
7. Implement application initialization.

**Deliverable:** Working Edge extension shell.

### Phase 2 — Core TODO Management

**Goal:** Implement basic TODO functionality.

1. Create TODO.
2. Edit TODO.
3. Delete TODO.
4. Change state.
5. Change priority.
6. Change background color.
7. Manage comments.
8. Manage URLs.
9. Duplicate TODO.
10. Save and load TODOs.

**Deliverable:** Functional TODO editor.

### Phase 3 — Groups and Navigation

**Goal:** Implement organization.

1. Create groups.
2. Rename groups.
3. Delete groups.
4. Configure group colors.
5. Implement sidebar.
6. Collapse and expand sidebar.
7. Move TODOs between groups.
8. Implement system views.
9. Display item counts.

**Deliverable:** Fully functional group navigation.

### Phase 4 — Visualization

**Goal:** Implement both display modes.

1. Table view.
2. Tile view.
3. Sorting.
4. Filtering.
5. Search.
6. Left-click editor opening.
7. Right-click floating preview.
8. Persist view preferences.

**Deliverable:** Complete TODO workspace.

### Phase 5 — Relationships

**Goal:** Connect TODO items.

1. Implement parent-child relationships.
2. Implement bidirectional links.
3. Add relationship validation.
4. Display linked items.
5. Display subitems.
6. Navigate between related TODOs.
7. Handle relationship deletion.
8. Implement right-hand TODO navigation panel.

**Deliverable:** Relationship-aware TODO manager.

### Phase 6 — Drag and Drop

**Goal:** Implement advanced interactions.

1. Move TODOs between groups.
2. Reorder TODOs.
3. Create links through drag and drop.
4. Create subitems through drag and drop.
5. Reorder groups.
6. Add visual drop indicators.
7. Implement invalid-drop prevention.

**Deliverable:** Complete drag-and-drop functionality.

### Phase 7 — Reliability and Release

**Goal:** Prepare the extension for daily use.

1. JSON export.
2. JSON import.
3. Data validation.
4. Storage recovery.
5. Schema migration.
6. Performance optimization.
7. Keyboard accessibility.
8. Functional testing.
9. Edge compatibility testing.
10. Release packaging.

**Deliverable:** Version 1.0 release candidate.

---

## 23. Acceptance Criteria

| ID | Requirement | Expected result |
|---|---|---|
| AC-01 | Create TODO | New TODO is saved |
| AC-02 | Edit TODO | Changes persist |
| AC-03 | Delete TODO | Item is removed safely |
| AC-04 | Duplicate TODO | Independent copy is created |
| AC-05 | Change state | New, Opened, Done supported |
| AC-06 | Change priority | Priority updates correctly |
| AC-07 | Change color | Item color persists |
| AC-08 | Add URL | Multiple URLs supported |
| AC-09 | Link TODOs | Both items show relationship |
| AC-10 | Unlink TODOs | Both references removed |
| AC-11 | Create subitem | Parent-child relationship created |
| AC-12 | Prevent cycles | Invalid hierarchy rejected |
| AC-13 | Create group | Group appears in sidebar |
| AC-14 | Rename group | Name updates |
| AC-15 | Change group color | Color persists |
| AC-16 | Collapse sidebar | Sidebar collapses and reopens |
| AC-17 | Move between groups | Group assignment changes |
| AC-18 | Table view | TODOs displayed in rows |
| AC-19 | Tile view | TODOs displayed as cards |
| AC-20 | Left click | Editor opens |
| AC-21 | Right click | Floating full-content preview opens |
| AC-22 | Related-items panel | Other group items are scrollable |
| AC-23 | Drag to group | TODO moves to target group |
| AC-24 | Drag to TODO link zone | Bidirectional link created |
| AC-25 | Drag to subitem zone | Parent-child relationship created |
| AC-26 | Restart browser | Data remains available |
| AC-27 | Export | Valid backup generated |
| AC-28 | Import | Backup restored correctly |
| AC-29 | No external dependencies | No third-party runtime libraries |
| AC-30 | Offline operation | All core features work offline |

---

## 24. Future Extensions

The architecture should allow additional functionality without a major redesign:

- Due dates and reminders.
- Keyboard shortcuts.
- Tags.
- Advanced filters.
- TODO history.
- Undo and redo.
- Multiple selection and bulk operations.
- Graph visualization of linked TODOs.
- Markdown comments.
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

---

## 26. Recommended Implementation Order

The most important architectural dependency is the **TODO relationship system**. Although the user interface is central to the application, the data model must support linking and hierarchy correctly from the beginning.

```text
1. Extension Foundation
          │
          ▼
2. Data Models
          │
          ▼
3. Storage Manager
          │
          ▼
4. TODO Manager
          │
          ▼
5. Group Manager
          │
          ▼
6. Relationship Manager
          │
          ▼
7. Main UI Layout
          │
          ▼
8. Sidebar
          │
          ▼
9. Table / Tile Views
          │
          ▼
10. TODO Editor
          │
          ▼
11. Related Items Panel
          │
          ▼
12. Drag and Drop
          │
          ▼
13. Search and Filtering
          │
          ▼
14. Import / Export
          │
          ▼
15. Testing and Release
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

**Recommended next step:** Produce the detailed technical specification for the data model, storage operations, relationship validation, and UI component interfaces before starting implementation.

---

## Questions and Suggestions

### Review cycle 1 — 2026-11-18

Legend: **Gap** = missing or contradictory requirement, **Question** = needs an owner decision, **Suggestion** = optional improvement. Answer inline under each item; resolved items get folded into the plan body.

**Data model and storage**

1. **Gap — Storage key layout is undefined.** §14.2 shows one object, but its text says to use separate keys. Is it `todos:<id>` per record, one `todos` key, or partitioned keys? This decides write cost, how atomic relationship updates are (a link touches 2 records), and how import/export and migration work.
A: one `todos` key, fix this GAP

2. **Gap — No recovery design for half-finished relationship writes.** §14.4 asks for "carefully designed consistency and recovery" but gives none. Suggest one batched `chrome.storage.local.set` call per relationship change (atomic for the keys it contains) plus a startup integrity check that repairs one-sided links, dangling `parentId`s and cycles.
A: Fix this GAP

3. **Question — Is single-tab enforcement required?** Nothing stops two manager tabs, which risks lost updates. Options: focus the existing tab, live sync through `storage.onChanged`, or a lock. Which one?
A: live sync through `storage.onChanged`

4. **Gap — `unlimitedStorage` and quota.** `chrome.storage.local` has a quota unless `unlimitedStorage` is requested. Decide the expected data size and whether to request it or warn near the quota.
A:  use unlimitedStorage

5. **Gap — Group deletion and Inbox.** Is `Inbox` protected (`isSystem`)? Can it be renamed or recoloured? What if the last user group is deleted, or the user cancels the move-to-group prompt? 
A: We enable the deletion any group as far as more than one group exist. The deletion command always shall requires confirmation.

6. **Question — Field limits.** Maximum title length, comment length, URL count and URL length? Needed for validation, import checks and layout.
A: Max title length: 1024, content is limitted by database limit, no limits for URL number and length.

7. **Gap — `sortOrder` strategy.** Gap-based integer, fractional index, or renumbering? Is order per group, and what about the order of sub-items under a parent?
A: Gap-based integer, order per group, order the subitems also.

8. **Gap — What counts as a modification.** Does a link change update `modifiedAt` on both items? Does a state change? The table sorts on it.
A: All of them.

9. **Suggestion — Add a `doneAt` timestamp** now. It is cheap to add and awkward to backfill.
A: As suggested.

**Relationships**

10. **Gap — Cascading state and group.** , what happens to open children? If a parent moves group, do children follow? The plan allows cross-group hierarchy but never says whether moves cascade.
A: If a parent is marked Done, set all children also done, but remenber that it was closed by parent, and it whould be able to revert!
The cross-group hierarchy nos is disabled.

11. **Gap — Reparent target on parent delete.** Automatically the grandparent, or a user-chosen item? State explicitly that "delete descendants" also scrubs external links to them.
A: State explicitly that "delete descendants" also scrubs external links to them. For this operation confirmation shall be required with message.

12. **Gap — Recu1rsive duplication and links.** With "copy links" ticked, do links between nodes inside the copied subtree point to the new copies or the originals?
A: do links between nodes inside the copied subtree point to the new copies

13. **Question — Depth limit and tree display.** Is there a hierarchy depth limit? Is the tree shown only in the editor, or as an expandable tree in the workspace?
A: Depth limit is 10

14. **Suggestion — Show a "Parent" field in the editor** (§9.1 lists Subitems but not the item's own parent), with a way to detach it.
A: Accepted the suggestion,

**UI and interaction**

15. **Gap — Delete confirmation and undo.** AC-03 says "removed safely" without defining it. Confirmation dialog, trash, or undo toast? Accidental deletion is the main data-loss risk behind the "Data integrity" principle in §1.2, yet undo is only a future extension.
A: Alwas ask for confirmation when dangerous operation is called. Provide undo now.

16. **Gap — Autosave details.** Debounce interval, validation failures during autosave (e.g. empty title), flushing when the user switches item mid-debounce, and what the indicator shows on a failed write.
A: Debounce interval: 5 minutes, configurab le. The flushing when the user switches item mid-debounce: ok. When failed write the indicator sign the unsuccessfull saving.

17. **Gap — New TODO flow.** Where does "+ New TODO" create the item while a virtual view (All Items, Opened, Done) is active? Presumably Inbox, but the item may then not appear in the current view. Is the title required?
A: Always add new TODO to the current view. The title required, but provided a default text.

18. **Question — Renaming virtual views.** §4.2 allows customising Opened's name and colour. Can New, Done and All Items be customised too? Where are these settings stored (§14.2 has no field)?
A: Yes allow to be customized: Name and clours. Can New, Done and All Items be customised too: yes. Suggest the best place to store. (in the Virtual View - by project object the best place)

19. **Gap — Item actions menu.** Right-click opens the preview (§8.2) and §8.2 only says a context-action menu "can" exist. Confirm whether one is wanted, since delete, duplicate and state change are otherwise reachable only through the editor.
A: context-action menu "can" exist. Confirm whether one is wanted, since delete, duplicate and state change are otherwise reachable only through the editor: yes.

20. **Gap — Empty states and narrow windows.** What do the four panels show with zero items, zero search results or no selection? What is the minimum window width and how does the 4-column layout collapse (§1.2 promises "responsive")?
A: Responsive, aauto calculated, but the user can resize using mouse.

21. **Gap — Drag-and-drop ambiguity.** The §12 table says TODO → TODO creates a relationship, while §12.1 says the user chooses the operation. Define the default, and a keyboard alternative, since HTML5 drag and drop is not keyboard accessible.
A: Drop the keyboard alternative.

22. **Gap — Reordering in sorted or virtual views.** `sortOrder` is per group, so reordering while a sort is active, or inside All Items/Opened/Done, is ambiguous. Disable reorder in those cases?
A: Reordering means, the user drag an item and move to other positinon on a view.

23. **Suggestion — Accessibility baseline.** Add ARIA roles, focus management for dialogs and the floating preview, and contrast checks for user-chosen colours to the Acceptance Criteria now instead of leaving it to Phase 7.
A: As you suggested.

**Search, import and export**

24. **Question — Search semantics.** Case and accent insensitive? Substring or prefix? All groups or the active group? How does it combine with the §15 filters, and where does the filter UI sit in §5?
A: The search accent insensitive. Prefix! Which group, shal be changeable, but default is the active group. Filter seats on the top of the windows. If data filtered, the searching is working on the filtered subset.

25. **Gap — Import merge rules.** Conflict policy for the same ID with different `modifiedAt`, group-name collisions, links to items missing from the file, and settings merging.
A: When import the item ID with fifferent modifiedAt, the newer is keept. When group-name collision is detected that means, the imported items shall be added to the collided old group. When link items are missing the link shall be dropped, by at the end of the import in a report shall be describe this. Generally: every collided item attributes shall be updated by the imported data.

26. **Gap — Import limits and pre-import backup.** Maximum file size, how the automatic backup is delivered (download or kept in storage), and behaviour if the import fails after the backup.
A: No file size max. The automatic backup is delivered: on storage), import fails after backup, the software shall be reloadthe backed up data.

27. **Suggestion — Export reminder.** Show a "last exported" date in the status bar (local only), since clearing browser data also wipes the storage.
A: As you suggested.

**Platform, security and process**

28. **Gap — Service worker role.** `service-worker.js` has only the toolbar button described. Confirm it holds no state and that it focuses the existing app tab if one is open.
A: As you suggested.

29. **Gap — Manifest specifics.** Permissions (`storage`, maybe `unlimitedStorage`), the CSP value, icon sizes and minimum Edge version are not stated. Are `tabs` or `activeTab` needed at all?
A: Make it more clean please.

30. **Gap — URL and colour handling.** Handling of scheme-less input (`example.com`), `rel="noopener noreferrer"` on opened links, and validating `color` values against a hex pattern on import so they cannot inject CSS.
A: Yes, can not incecrt CSS.

31. **Gap — Testing approach.** §16 lists HTML test pages but no runner or criteria. How are relationship invariants tested, and is there a ~1,000-item fixture for the §21 targets?
A: As you suggested.

32. **Gap — Acceptance criteria coverage.** No AC covers drag-and-drop cycle prevention, deleting a parent, group deletion, autosave, import validation failures, multi-tab behaviour or the §21 performance targets. AC-12 and AC-28 are too coarse to test.
A: MAke it more clean please.

33. **Gap — Terminology and sample IDs.** §2.1 and §26 say "Manager", while §16 and `CLAUDE.md` say "service"; §14.3 shows `StorageManager` but the module is `storage-service.js`. Examples use `todo-001` although IDs must come from `crypto.randomUUID()`. Pick one term.
A: StorageManager is choosen.

34. **Suggestion — Scope the first release.** Phases 1–5 already give a usable product. Consider making Phase 6 (drag-and-drop), adjustable tile sizes and the virtualised list optional for 1.0, and moving import/export earlier than Phase 7 to protect data while the schema is still changing.
A: No, try to implement at the first time.

*Cycle 1 result: 24 Gaps, 5 Questions, 5 Suggestions open. Waiting for owner answers before the next cycle.*
