# Feature Request — My TODO List

Generated from `AIPrompt/breakdown-outline.md` (built from `AIPrompt/my-todo-list-system-plan.md`, status: ready for breakdown).
Each entry is also an IssueDeck feature (same id); the IssueDeck item holds the full description, acceptance criteria, test page, dependencies and estimate. Each feature blocks its Epic task.

**Generation progress:** all 7 epics generated — 74 features (FEAT-0002 to FEAT-0075), 389 h in total (Epic 1: 72, Epic 2: 70, Epic 3: 63, Epic 4: 64, Epic 5: 40, Epic 6: 34, Epic 7: 46).

---

# Epic 1 — Extension Foundation (TASK-0005, Phase 1)

Deliverable: working Edge extension shell with safe storage. Estimate: 72 h.

## FEAT-0002: [1.1] Manifest, icons, service worker

A loadable Manifest V3 extension (plan 2.2): name, version 1.0.0, minimum Edge 110, `default_locale` en, permissions only `storage` and `unlimitedStorage`, icons 16/32/48/128 made from one SVG and a canvas export page, CSP `script-src 'self'`. The stateless service worker focuses the existing application tab on a toolbar click, or opens a new one. ACs: AC-29. Test: manual. Depends on: none. Estimate: 3 h.

---

## FEAT-0003: [1.2] Compatibility check (spike)

Run the six checks of plan 2.2 in Edge (minimum version 110, tab lookup without the `tabs` permission, `file:` links from an extension page, `navigator.locks`, anchor-download export, `storage.onChanged` in the writing tab) and record result, workaround and date in the table. Change the plan if a check fails. ACs: AC-71. Test: manual. Depends on: 1.1. Estimate: 4 h.

---

## FEAT-0004: [1.3] Layout shell and theme tokens

The empty application frame (sidebar, workspace, editor, related-items panel, header with search, "+ New TODO", Undo and gear, status bar) with light and dark CSS tokens following `prefers-color-scheme`, two default palettes, and the contrast helper (automatic text color for at least 4.5:1, warning below 1.5:1 against the page background). ACs: AC-34, AC-53. Test: manual. Depends on: 1.1. Estimate: 4 h.

---

## FEAT-0005: [1.4] Core utilities and i18n

Constants, event bus (EVENTS of plan 17), id, date and DOM utilities (text only, never HTML), `normalizeText` (NFD, remove marks, lower-case, trim, collapse spaces) as the single normalisation rule, the `chrome.i18n` helper with plural keys and `Intl` formatting, `messages.json` skeleton, and the missing-key test. ACs: AC-76. Test: todo-tests. Depends on: 1.1. Estimate: 3 h.

---

## FEAT-0006: [1.5] Data models and validation

TODO and group models and the field rules of plan 3.5: title 1–1024 with default and the single cut helper, plain-text comments, URL rules (http, https, `file:`; scheme-less gets `https://`; Windows and UNC paths converted; script schemes refused), `color` null or hex, group-name rules, gap-based `sortOrder` helpers. ACs: AC-74. Test: todo-tests. Depends on: 1.4. Estimate: 4 h.

---

## FEAT-0007: [1.6] Relationship rules

The pure module `core/relationship-rules.js`: parent validation (self, cycle, same group, depth 10 including subtree height), subtree walk, bidirectional link add/remove/scrub, Done cascade and revert with markers, detach/reparent/delete-descendants helpers, reason codes for messages; unit tests including random operation sequences. ACs: AC-91, AC-12, AC-40, AC-47. Test: relationship-tests. Depends on: 1.5. Estimate: 6 h.

---

## FEAT-0008: [1.7] Test infrastructure

Test runner with plain assertions, in-memory storage adapter with lock, `onChanged` emitter and `simulateDelay()` (two managers on one adapter simulate two tabs), refusal to run against real data with a banner and a TEST MODE label, and the manual-checklist skeleton. ACs: AC-61. Test: storage-tests. Depends on: 1.4. Estimate: 4 h.

---

## FEAT-0009: [1.8] StorageManager (transaction, lock, revision guard)

The one safe write path: `transaction(mutatorFn, {label})` with the `tx` object, cross-tab lock (`navigator.locks` or `meta.lock` fallback, 5 s timeout), validation through the rules, one batched `set` for data, `undoHistory` and `meta.revision`, cache updated after success, typed errors, own-write guard with writer id, `uiState` events ignored, and a test that finds no direct writes outside `tx`. ACs: AC-38, AC-49, AC-67, AC-72, AC-26. Test: storage-tests. Depends on: 1.5, 1.6, 1.7. Estimate: 8 h.

---

## FEAT-0010: [1.9] SettingsManager and uiState

Preferences with defaults and range validation, live sync, changed through `tx.setSetting`; layout state `uiState` with 1-second debounced merge-by-view-key writes, not synced, not undoable, pruned of unknown ids on load, silent failure; Reset and Reset all. ACs: AC-78, AC-52. Test: storage-tests. Depends on: 1.8. Estimate: 5 h.

---

## FEAT-0011: [1.10] Startup flow: first start, migration, integrity check

Ordered start: load, migration under the lock before the UI, integrity check (repairs one-sided links, dangling ids, cross-group pairs, cycles, depth violations, stale markers) only when the revision changed, first start with default group and defaults, quiet repair banner. Unreadable data goes to safe mode. ACs: AC-65, AC-64, AC-91. Test: storage-tests, relationship-tests. Depends on: 1.6, 1.8. Estimate: 6 h.

---

## FEAT-0012: [1.11] Safe-mode screen

Plain-words screen for unreadable or invalid data with three choices: restore from the last backup (shown only when one exists), export the raw data (own plain download of all keys), start empty (keeps a copy). Nothing is deleted without confirmation. ACs: AC-64. Test: storage-tests, manual. Depends on: 1.10. Estimate: 4 h.

---

## FEAT-0013: [1.12] Undo engine

Undo history as inverse patches in `undoHistory`, shared by tabs, one step per user action, step-N undo, truncation by `undoLevels` with confirmation, newest-step check for toast Undo buttons, cleared after import/restore, header Undo button and the Ctrl+Z rules. ACs: AC-42. Test: storage-tests. Depends on: 1.8. Estimate: 6 h.

---

## FEAT-0014: [1.13] Toast, banners and live regions

Toast (8 s, optional action), persistent banners, failed-write banner with Retry, saved/unsaved indicator, `aria-live` polite regions and `role="alert"` for errors and conflicts. ACs: AC-49, AC-62. Test: storage-tests, manual. Depends on: 1.3. Estimate: 4 h.

---

## FEAT-0015: [1.14] Accessibility baseline

Modal and non-modal dialog bases with focus trap and focus return, the focus rules of plan section 5, `:focus-visible` styles, and an ARIA role test helper for the pattern table of section 5. ACs: AC-34. Test: manual. Depends on: 1.3. Estimate: 3 h.

---

## FEAT-0016: [1.15] 1,000-item fixture generator

Deterministic generator of about 1,000 items with groups, hierarchy to depth 10, cross-group links, long comments, many URLs, null and hex colors, used for performance and integrity measurements. ACs: AC-41 (prerequisite). Test: manual. Depends on: 1.5. Estimate: 2 h.

---

## FEAT-0017: [1.16] Error handler and extension-update banner

Global `error` / `unhandledrejection` handler (no user data logged, banner "Something went wrong. Your data is safe.", last 20 errors kept in memory) and the extension-update banner with disabled editing and a `sessionStorage` recovery copy. ACs: AC-87, AC-88. Test: todo-tests, manual. Depends on: 1.13. Estimate: 4 h.

---

## FEAT-0018: [1.17] First-start hint strip

One-time hint strip "Create your first TODO …  [Got it]" (`settings.hintsDismissed`) and a minimal empty message; no sample data. ACs: AC-65. Test: todo-tests. Depends on: 1.10, 1.13. Estimate: 2 h.

---

# Epic 2 — Core TODO Management (TASK-0006, Phase 2)

Deliverable: functional TODO editor with a minimal item list. Estimate: 70 h.

## FEAT-0019: [2.1] Minimal item list and New TODO

Flat list of all items (title, state, priority) with click-to-edit, and "+ New TODO" that creates the item in the active view (default group in virtual views) with the default title and the configured state, selects it, opens the editor with the title selected and shows "Created in <group> — [Show in list]". ACs: AC-01, AC-66. Test: todo-tests, manual. Depends on: Epic 1. Estimate: 4 h.

---

## FEAT-0020: [2.2] TodoManager basics

Create and change items through `transaction`: title, comments, priority 0–4, color, state in any direction with `doneAt` set/cleared, `modifiedAt` rules, events on the bus. ACs: AC-01, AC-02, AC-05, AC-06. Test: todo-tests. Depends on: 1.8. Estimate: 6 h.

---

## FEAT-0021: [2.3] URL list

Editor URL section: any number of entries, optional label (host or file name when empty), validation (http, https, `file:`; scheme-less gets `https://`; Windows/UNC paths converted; script schemes refused), Open and Copy per URL, `file:` explanation, `rel="noopener noreferrer"`. ACs: AC-08, AC-50. Test: todo-tests, manual. Depends on: 2.2. Estimate: 5 h.

---

## FEAT-0022: [2.4] Color picker and default color

12 named swatches, Default swatch (`null`), validated hex field, Custom, live contrast result and blend warning; `color` is null or hex. ACs: AC-07, AC-60, AC-82. Test: todo-tests, manual. Depends on: 1.3, 2.2. Estimate: 5 h.

---

## FEAT-0023: [2.5] Editor and autosave

Editor panel with title, state, priority, color, comments, URLs; autosave with 5-minute default debounce, flush on item switch and tab hidden/blur/pagehide, Ctrl+S, saved/unsaved indicator with countdown, no write when nothing changed, flush before export/import/restore/delete group/duplicate/undo. ACs: AC-33, AC-69. Test: todo-tests. Depends on: 2.2, 1.13. Estimate: 8 h.

---

## FEAT-0024: [2.6] Delete with confirmation

Delete from the editor with a confirmation dialog, link scrubbing on both sides in one transaction, Undo toast, focus to the next item. ACs: AC-03. Test: todo-tests, relationship-tests. Depends on: 2.2, 1.6. Estimate: 4 h.

---

## FEAT-0025: [2.7] Delete-parent dialog

Detach, reparent (simple same-group select until the picker exists) or delete descendants (confirmation with counts, scrubs external links), using the relationship rules; one undo step. ACs: AC-31. Test: relationship-tests, manual. Depends on: 2.6, 1.6. Estimate: 6 h.

---

## FEAT-0026: [2.8] Done cascade

Parent Done marks not-yet-Done descendants Done with `closedByParentId` / `stateBeforeClose`; reopening reverts; cascaded child cannot be reopened (disabled selector with tooltip); subitems added under a Done parent keep their state; one undo step each. ACs: AC-39, AC-05. Test: relationship-tests. Depends on: 2.2, 1.6. Estimate: 6 h.

---

## FEAT-0027: [2.9] Duplicate and Duplicate…

Instant copy of the item alone (new id, state New, placed after the original, `duplicateTitle` cut to 1024, toast "Duplicated as New — [Undo]") and the "Duplicate…" dialog (copy properties/URLs/links, recursive subitems with remapped internal links, progress above 200 items). ACs: AC-04, AC-93, AC-74. Test: todo-tests. Depends on: 2.2. Estimate: 5 h.

---

## FEAT-0028: [2.10] Conflict handling between tabs

Banner "changed in another tab" with Keep mine / Load theirs / Compare (per-field Mine/Theirs), autosave paused meanwhile; deleted in another tab closes the editor and offers "Restore with my text". ACs: AC-48. Test: storage-tests. Depends on: 2.5, 1.8. Estimate: 8 h.

---

## FEAT-0029: [2.11] Recovery entries

`meta.recovery` entries (max 20, 30 days) written on conflict, while editing under a conflict banner and after a failed save; offered at the next start with Restore / Discard, "Restore as a new item" or "Copy text" when the item changed or was deleted. ACs: AC-58, AC-90. Test: storage-tests, todo-tests. Depends on: 2.10. Estimate: 5 h.

---

## FEAT-0030: [2.12] Browser tab title

`document.title` "<item> — My TODO List" or "<group> — My TODO List" with the "● " prefix while unsaved. ACs: AC-86. Test: manual. Depends on: 2.5. Estimate: 2 h.

---

## FEAT-0031: [2.13] Undo for Phase 2 operations

Undo for create, edit, state/priority/color, delete, delete-parent, cascade/revert and duplicate; header Undo button with tooltip, toast Undo, Ctrl+Z rules; phase rule checklist. ACs: AC-42, AC-70. Test: todo-tests, manual. Depends on: 1.12, 2.2–2.9. Estimate: 6 h.

---

# Epic 3 — Groups and Data Safety (TASK-0007, Phase 3)

Deliverable: fully functional group navigation with working backups. Estimate: 63 h.

## FEAT-0032: [3.1] GroupManager

Create ("New group n"), rename, recolor, reorder and delete groups; name rules (trimmed, max 64, unique ignoring case and accents); delete only while more than one group exists, with confirmation and a target group, default-group fallback. ACs: AC-13, AC-14, AC-32, AC-44, AC-76. Test: todo-tests, manual. Depends on: Epic 2. Estimate: 6 h.

---

## FEAT-0033: [3.2] Sidebar

Virtual views and groups with counts (subitems included, tooltip), collapse to a narrow strip, group and virtual-view context menus, F2 rename, `navigation`/`tree` ARIA. ACs: AC-16. Test: manual. Depends on: 3.1. Estimate: 6 h.

---

## FEAT-0034: [3.3] Move to group

Group field in the editor: parent moves with its subtree, a lone subitem is refused ("detach first"), moved items appended at the end in their previous order, toast with [Show in group] [Undo]. ACs: AC-17, AC-47, AC-77. Test: todo-tests, relationship-tests. Depends on: 3.1. Estimate: 5 h.

---

## FEAT-0035: [3.4] Group colors and virtual view customization

Group color with the color picker (null allowed), rename/recolor/reset of the four virtual views in `settings.virtualViews`. ACs: AC-15, AC-43. Test: manual. Depends on: 3.2, 2.4. Estimate: 4 h.

---

## FEAT-0036: [3.5] Settings dialog

Modal dialog with General, Editor, Undo, Views, Appearance, Data and About sections, ranges with inline errors, Reset to default, Reset all, live apply in all tabs. ACs: AC-52. Test: manual. Depends on: 1.9. Estimate: 8 h.

---

## FEAT-0037: [3.6] Theme override

System / Light / Dark setting applied immediately, 4.5:1 contrast kept in both themes. ACs: AC-53. Test: manual. Depends on: 3.5, 1.3. Estimate: 3 h.

---

## FEAT-0038: [3.7] Export

JSON file with exactly `schemaVersion`, `appVersion`, `exportedAt`, `todos`, `groups`, `settings`; named `my-todo-backup-YYYY-MM-DD-HHmm.json`; Blob download; toast; `meta.lastExportedAt`. ACs: AC-27, AC-63. Test: storage-tests. Depends on: 1.8. Estimate: 4 h.

---

## FEAT-0039: [3.8] Import (validate, preview, merge/replace, repair, backup)

Validated import with preview counts, merge or replace, one-slot pre-import backup, automatic atomic restore on failure, repair of invalid values with notification, group matching, settings opt-in, newer schema rejected, integrity check afterwards, report entries. ACs: AC-28, AC-35, AC-36, AC-37. Test: storage-tests. Depends on: 3.7, 3.1, 1.10. Estimate: 10 h.

---

## FEAT-0040: [3.9] Restore before import

"Data before the last import — [Restore] [Delete]" with a counted confirmation, atomic restore that keeps current data as the new backup, undo history cleared, other tabs notified, safe-mode restore wired. ACs: AC-57, AC-64. Test: storage-tests. Depends on: 3.8. Estimate: 4 h.

---

## FEAT-0041: [3.10] Import result dialog

Plain result dialog from the report entries: counts and a text list of repaired values, dropped links and detached items, with [Restore] and Close. ACs: AC-35. Test: manual. Depends on: 3.8. Estimate: 3 h.

---

## FEAT-0042: [3.11] Export reminder

Last-export date in the status bar turns amber after 30 days or 50 changes; click exports; switchable in Settings. ACs: AC-68. Test: manual. Depends on: 3.7. Estimate: 2 h.

---

## FEAT-0043: [3.12] About, diagnostics, shortcuts cheat sheet, privacy page

About section (version, counts, size, "Copy diagnostics" without titles/comments/URLs), keyboard shortcuts cheat sheet, `app/privacy.html`. ACs: AC-89. Test: manual. Depends on: 3.5, 1.16. Estimate: 5 h.

---

## FEAT-0044: [3.13] Undo for Phase 3 operations

Undo for group create/rename/recolor/reorder/delete and for moves between groups (import and settings are not undoable). ACs: AC-42. Test: todo-tests. Depends on: 3.1, 3.3. Estimate: 3 h.

---

# Epic 4 — Visualization (TASK-0008, Phase 4)

Deliverable: complete TODO workspace. Estimate: 64 h.

## FEAT-0045: [4.1] Table view

Sortable, resizable table (color, title, priority, state, modified, links; Group column in virtual views), manual order as the default sort of a group, virtual views by modified date, `treegrid` ARIA. ACs: AC-18. Test: manual. Depends on: Epic 3. Estimate: 8 h.

---

## FEAT-0046: [4.2] Tile view

Cards with indicators, comment excerpt, link and direct-subitem counts, group label in virtual views, size slider, `listbox` ARIA and 2D arrow keys. ACs: AC-19. Test: manual. Depends on: 4.1. Estimate: 6 h.

---

## FEAT-0047: [4.3] Nested tree

Expandable subitems under their parent, sort among siblings, greyed parent for matching children, "1 match inside" badge, counting rules (direct children vs all levels). ACs: AC-84. Test: todo-tests, manual. Depends on: 4.1. Estimate: 8 h.

---

## FEAT-0048: [4.4] Filters and search

Filter bar (state, priority, group, color incl. Default, has links, has subitems) and accent-insensitive prefix search with start-of-field/word checkbox and scope "Active view"/"All groups" with banner; panel find controls. ACs: AC-46. Test: todo-tests. Depends on: 4.1. Estimate: 8 h.

---

## FEAT-0049: [4.5] Preview and left-click

Left click opens the editor; right click or Space opens the floating preview (breadcrumb, group, state, Done date, subitems, URLs, hint line) without changing the selection. ACs: AC-20, AC-21, AC-80. Test: manual. Depends on: 4.1. Estimate: 6 h.

---

## FEAT-0050: [4.6] Action menu

Menu via Shift+right-click, "⋯" button and Menu key / Shift+F10 with Edit, Duplicate, Duplicate…, Change State, Move to Group, Move Up/Down (hidden or disabled with a "Use manual order" tooltip), Delete. ACs: AC-45, AC-55. Test: manual. Depends on: 4.1. Estimate: 6 h.

---

## FEAT-0051: [4.7] View preferences

Per-view mode, sort, expanded items and column layout in `uiState.views`, reset of one view's layout, panel widths and sidebar state, pruning of deleted groups and items. ACs: AC-78. Test: storage-tests, manual. Depends on: 1.9, 4.1. Estimate: 4 h.

---

## FEAT-0052: [4.8] Empty states, minimum layout, status bar

Empty-state messages with actions, 900 px minimum layout with collapse order, status bar counts ("Showing 12 of 42 items", per-state counts with renamed views). ACs: AC-54. Test: manual. Depends on: 4.1. Estimate: 4 h.

---

## FEAT-0053: [4.9] Keyboard navigation

Tab stops per area, roving focus keys (arrows, Home/End, Enter, Space, Shift+F10, Delete, F2, Escape), shortcut rules, ARIA patterns checked with the helper, cheat-sheet content. ACs: AC-56. Test: manual. Depends on: 4.1, 4.2. Estimate: 8 h.

---

## FEAT-0054: [4.10] Open and reload, breadcrumb, Back/Forward

Restore last view and item (`uiState.last`) and a validated address hash, breadcrumb with "…" for deep paths, ellipsis and tooltips for long titles, Back/Forward over the last 50 visited items (Alt+Left/Right). ACs: AC-83, AC-85, AC-79. Test: manual. Depends on: 4.5. Estimate: 6 h.

---

# Epic 5 — Relationships (TASK-0009, Phase 5)

Deliverable: relationship-aware TODO manager. Estimate: 40 h.

## FEAT-0055: [5.1] Parent-child operations

RelationshipManager operations: set/detach parent, create subitem, attach, reparent, with refusal messages for self, cycle, other group and depth above 10; one transaction and one undo step each. ACs: AC-11, AC-12, AC-40. Test: relationship-tests. Depends on: Epic 4, 1.6. Estimate: 8 h.

---

## FEAT-0056: [5.2] Links between items

Add/remove bidirectional links in one transaction (both `modifiedAt`), no self-link or duplicates, links across groups. ACs: AC-09, AC-10. Test: relationship-tests. Depends on: 5.1. Estimate: 5 h.

---

## FEAT-0057: [5.3] Editor sections: Subitems, Parent, Linked items

Editor sections to create/attach subitems (list with state icons and counts), show and detach the parent, add/remove linked items (with group names). ACs: AC-11. Test: manual. Depends on: 5.1, 5.2. Estimate: 6 h.

---

## FEAT-0058: [5.4] Item picker

Popover combobox with search, at most 50 results with title/group/state, disabled options with reasons, keyboard operation; used for links, subitems, parent and reparent. ACs: AC-81. Test: manual. Depends on: 5.1. Estimate: 6 h.

---

## FEAT-0059: [5.5] Related-items panel

Right-hand panel with collapsible Subitems, Linked items and Items-in-group sections with counts, within-group search, highlighted selection, selection that does not change the active group. ACs: AC-22, AC-94. Test: manual. Depends on: 5.3. Estimate: 6 h.

---

## FEAT-0060: [5.6] Link following and view revalidation

Following a link/parent/subitem opens the item and switches to its group; revalidation of the screen after changes from other tabs (deleted active group, deleted selection, moved item, stale toast Undo). ACs: AC-79. Test: manual, storage-tests. Depends on: 5.5, 4.10. Estimate: 5 h.

---

## FEAT-0061: [5.7] Undo for Phase 5 operations

Undo for set parent, detach, create subitem, attach, reparent, link add and remove, restoring both sides. ACs: AC-42. Test: relationship-tests. Depends on: 5.1, 5.2. Estimate: 4 h.

---

# Epic 6 — Drag and Drop (TASK-0010, Phase 6)

Deliverable: complete drag-and-drop functionality. Estimate: 34 h.

## FEAT-0062: [6.1] Drag-and-drop base

Native drag-and-drop wrapper with feedback (semi-transparent drag, highlighted valid targets, prohibited cursor) and validation through the managers before a drop completes; mouse only. ACs: AC-12. Test: manual. Depends on: Epic 5. Estimate: 6 h.

---

## FEAT-0063: [6.2] Drop on a group

Dropping an item on a sidebar group moves it with its subtree (lone subitem refused); virtual views and the collapsed strip refuse the drop. ACs: AC-23. Test: manual. Depends on: 6.1, 3.3. Estimate: 4 h.

---

## FEAT-0064: [6.3] Drop menu on items and panel rows

Dropping on the middle of an item or a panel row opens "Make subitem / Link item / Cancel", with invalid choices disabled and explained. ACs: AC-24, AC-25. Test: manual, relationship-tests. Depends on: 6.1, 5.1, 5.2. Estimate: 6 h.

---

## FEAT-0065: [6.4] Editor drop zones

The Subitems and Linked items sections of the editor act as immediate drop zones. ACs: AC-25. Test: manual. Depends on: 6.1, 5.3. Estimate: 4 h.

---

## FEAT-0066: [6.5] Reorder items by dragging

Edge drops reorder in a physical group with manual order (otherwise disabled); the children area of an expanded parent reorders and reparents at once; gap-based sortOrder with midpoint and renumbering. ACs: AC-92. Test: manual, todo-tests. Depends on: 6.1, 4.3. Estimate: 8 h.

---

## FEAT-0067: [6.6] Reorder groups by dragging

Drag groups within the sidebar to change their order through the group manager. ACs: AC-23. Test: manual. Depends on: 6.1, 3.1. Estimate: 3 h.

---

## FEAT-0068: [6.7] Invalid-drop reasons

Prohibited cursor and a tooltip with the reason for every refused drop (cycle, depth, other group, already linked, lone subitem, virtual view target, reorder not allowed). ACs: AC-12, AC-25. Test: manual. Depends on: 6.1. Estimate: 3 h.

---

# Epic 7 — Reliability and Release (TASK-0011, Phase 7)

Deliverable: version 1.0 release candidate. Estimate: 46 h.

## FEAT-0069: [7.1] Import report dialog

Collapsible report (Added, Overwritten, Repaired, Links dropped, Items detached, Groups merged) with original texts, Copy, Save as text file and Restore. ACs: AC-51. Test: manual. Depends on: 3.10. Estimate: 6 h.

---

## FEAT-0070: [7.2] Performance pass

Measure and tune the section 21 targets on the 1,000-item fixture: open, select, change group, search, save, drag, large lists (virtualization if needed), integrity check, undo patch cost. ACs: AC-41. Test: manual (fixture). Depends on: Epic 6. Estimate: 8 h.

---

## FEAT-0071: [7.3] Accessibility verification

Keyboard-only and screen-reader runs, contrast of every pair in both themes, ARIA helper results for every component, fixes. ACs: AC-34, AC-53, AC-56, AC-62. Test: manual. Depends on: Epic 6. Estimate: 8 h.

---

## FEAT-0072: [7.4] Full functional test and offline run

Complete the manual checklist for every `[manual]` criterion, run all test pages and the offline run, verify the phase rule for Phases 2–6. ACs: AC-30, AC-70, AC-73. Test: manual. Depends on: 7.2, 7.3. Estimate: 10 h.

---

## FEAT-0073: [7.5] Edge compatibility test

Re-run the compatibility table on Edge 110 and the current Edge, run the core checklist on both, test an extension update with open tabs. ACs: AC-71. Test: manual. Depends on: 7.4. Estimate: 4 h.

---

## FEAT-0074: [7.6] Store text and screenshots

`tools/store-listing.md` (single purpose, permission justifications, no data collection), privacy statement text, descriptions and 3–5 screenshots. ACs: AC-75. Test: manual. Depends on: 7.4. Estimate: 6 h.

---

## FEAT-0075: [7.7] Packaging

Packaging script producing the zip from `extension/` without `tests/`, with checks (version, permissions match the store text, no third-party files, `privacy.html` and `_locales` present). ACs: AC-59, AC-29. Test: manual. Depends on: 7.4. Estimate: 4 h.
