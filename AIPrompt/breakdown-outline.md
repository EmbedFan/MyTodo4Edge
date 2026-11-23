# Breakdown Outline — My TODO List

**Source:** `my-todo-list-system-plan.md` (status: ready for breakdown, review cycle 19, 2026-11-23).
**Purpose:** the single input for the FeatureRequest and task breakdown in IssueDeck. One epic per phase of section 22; the build order is section 26.

**How to read it:**

- **ID** — `<phase>.<number>`, for example `2.6`.
- **ACs** — the acceptance criteria (section 23) the task satisfies, partly or fully.
- **Test** — `todo-tests`, `relationship-tests`, `storage-tests` (pages in `extension/tests/`), or `manual` (a section of `manual-checklist.md`).
- **Depends on** — tasks that must be finished first. "E1" means "all of epic 1".
- Each task is meant to fit one working session. Split a task if it grows.
- **Definition of done for every task (AC-70):** the operation is undoable, announced to screen readers, covered by its criterion and test, its texts are in `messages.json`, and the manual checklist section exists.
- **Not tasks, but open items:** the six compatibility checks in plan section 2.2 are answered by task 1.2, not by more review.

---

## Epic 1 — Extension Foundation (Phase 1)

Deliverable: working Edge extension shell with safe storage.

| ID | Task | Delivers | ACs | Test | Depends on |
|---|---|---|---|---|---|
| 1.1 | Manifest, icons, service worker | Manifest V3 baseline (2.2), toolbar button that focuses or opens the app tab, icon set from the SVG | AC-29 | manual | — |
| 1.2 | Compatibility check (spike) | The six checks of 2.2 run in Edge and the results table filled in; plan changed if a check fails | AC-71 | manual | 1.1 |
| 1.3 | Layout shell and theme tokens | Four areas, header, status bar placeholder, light and dark CSS tokens, contrast helper | AC-34, AC-53 | manual | 1.1 |
| 1.4 | Core utilities and i18n | Constants, event bus, id/date utils, `normalizeText`, `chrome.i18n` helper, first `messages.json`, missing-key test | AC-76 | todo-tests | 1.1 |
| 1.5 | Data models and validation | Todo and group models, field rules (3.5), color/URL/title validation, title cut helper | AC-74 | todo-tests | 1.4 |
| 1.6 | Relationship rules | `core/relationship-rules.js`: parent/cycle/same-group/depth validation, subtree walk, link add/remove/scrub, Done cascade and revert, with unit tests | AC-91, AC-12, AC-40, AC-47 | relationship-tests | 1.5 |
| 1.7 | Test infrastructure | Test runner, in-memory adapter with lock, `onChanged` emitter and `simulateDelay()`, TEST MODE guard | AC-61 | storage-tests | 1.4 |
| 1.8 | StorageManager | `transaction` with `tx`, cross-tab lock (`navigator.locks` and the `meta.lock` fallback), revision and writer guard, cache, typed errors, undo patch recording | AC-38, AC-49, AC-67, AC-72, AC-26 | storage-tests | 1.5, 1.7 |
| 1.9 | SettingsManager and uiState | Stored `settings` and `uiState`, defaults, range validation, live sync, `setUiState` merge and prune | AC-78, AC-52 | storage-tests | 1.8 |
| 1.10 | Startup flow | Initialization, first start (default group, defaults), migration framework, integrity check with `checkedRevision` | AC-65, AC-64, AC-91 | storage-tests | 1.6, 1.8 |
| 1.11 | Safe-mode screen | Safe mode with its own raw export, restore only when a backup exists, start-empty with a kept copy | AC-64 | storage-tests, manual | 1.10 |
| 1.12 | Undo engine | History in `undoHistory`, patches from `tx`, truncation, step-N undo, shared by tabs | AC-42 | storage-tests | 1.8 |
| 1.13 | Toast, banners, live regions | Toast and banner component, failed-write banner, saved/unsaved indicator, `aria-live` regions | AC-49, AC-62 | manual | 1.3 |
| 1.14 | Accessibility baseline | ARIA role test helper, focus-return helper, focus rules of section 5 | AC-34 | manual | 1.3 |
| 1.15 | Fixture generator | 1,000-item fixture with groups, hierarchy and links | AC-41 | manual | 1.5 |
| 1.16 | Error handler and update banner | Global error handler with the last-20 list, extension-update banner with `sessionStorage` copy | AC-87, AC-88 | todo-tests, manual | 1.13 |
| 1.17 | First-start hint strip | Hint strip, minimal empty message | AC-65 | todo-tests | 1.10, 1.13 |

## Epic 2 — Core TODO Management (Phase 2)

Deliverable: functional TODO editor with a minimal item list.

| ID | Task | Delivers | ACs | Test | Depends on |
|---|---|---|---|---|---|
| 2.1 | Minimal item list and New TODO | Flat list (title, state, priority), click opens the editor, "+ New TODO" with selected title and toast | AC-01, AC-66 | todo-tests, manual | E1 |
| 2.2 | TodoManager basics | Create, edit, state, priority, comments through `tx`, `doneAt`, `modifiedAt` rules | AC-01, AC-02, AC-05, AC-06 | todo-tests | 1.8 |
| 2.3 | URL list | URL editor with validation, scheme-less input, Windows paths, `file:` Open and Copy path, refused schemes | AC-08, AC-50 | todo-tests, manual | 2.2 |
| 2.4 | Color picker | 12 swatches, Default, hex field, Custom, contrast display, `null` handling | AC-07, AC-60, AC-82 | todo-tests, manual | 1.3, 2.2 |
| 2.5 | Editor and autosave | Editor panel, debounce, flush rules, Ctrl+S, saved/unsaved indicator, flush before operations | AC-33, AC-69 | todo-tests | 2.2, 1.13 |
| 2.6 | Delete with confirmation | Delete dialog, link scrubbing, toast with Undo | AC-03 | todo-tests | 2.2, 1.6 |
| 2.7 | Delete-parent dialog | Detach, reparent (simple select), delete descendants with counts | AC-31 | relationship-tests, manual | 2.6 |
| 2.8 | Done cascade | Cascade and revert, markers, disabled Done selector with tooltip | AC-39, AC-05 | relationship-tests | 2.2, 1.6 |
| 2.9 | Duplicate | Instant copy, "Duplicate…" dialog, placement, `duplicateTitle`, toast | AC-04, AC-93, AC-74 | todo-tests | 2.2 |
| 2.10 | Conflict handling | Banner, compare view, deleted-in-another-tab flow | AC-48 | storage-tests | 2.5, 1.8 |
| 2.11 | Recovery entries | Write timing, offer at start, expiry, cap, restore as new item | AC-58, AC-90 | storage-tests | 2.10 |
| 2.12 | Tab title | `document.title` with unsaved prefix | AC-86 | manual | 2.5 |
| 2.13 | Undo for Phase 2 | Header Undo button with tooltip, toast Undo, undo of every operation above | AC-42, AC-70 | todo-tests | 1.12, 2.2–2.9 |

## Epic 3 — Groups and Data Safety (Phase 3)

Deliverable: fully functional group navigation with working backups.

| ID | Task | Delivers | ACs | Test | Depends on |
|---|---|---|---|---|---|
| 3.1 | GroupManager | Create, rename, delete (target group), reorder, name rules, default group | AC-13, AC-14, AC-32, AC-44, AC-76 | todo-tests | E2 |
| 3.2 | Sidebar | Groups, virtual views, counts, collapse, menus | AC-16 | manual | 3.1 |
| 3.3 | Move to group | Group field, subtree rule, rejection of a lone subitem, position rule, toast | AC-17, AC-47, AC-77 | todo-tests | 3.1 |
| 3.4 | Colors and virtual views | Group and virtual-view color, rename, reset | AC-15, AC-43 | manual | 3.2 |
| 3.5 | Settings dialog | All sections, ranges, inline errors, reset all | AC-52 | manual | 1.9 |
| 3.6 | Theme override | System / Light / Dark | AC-53 | manual | 3.5 |
| 3.7 | Export | File contents, name with time, toast, `lastExportedAt` | AC-27, AC-63 | storage-tests | 1.8 |
| 3.8 | Import | Validation, preview, merge or replace, repair, group matching, backup, automatic restore | AC-28, AC-35, AC-36, AC-37 | storage-tests | 3.7, 3.1, 1.10 |
| 3.9 | Restore before import | Restore button and confirmation, safe-mode wiring | AC-57, AC-64 | storage-tests | 3.8 |
| 3.10 | Import result dialog | Plain result dialog from report entries | AC-35 | manual | 3.8 |
| 3.11 | Export reminder | Amber date, "Export now", switch | AC-68 | manual | 3.7 |
| 3.12 | About, shortcuts, privacy | About section with "Copy diagnostics", shortcuts cheat sheet, `privacy.html` | AC-89 | manual | 3.5, 1.16 |
| 3.13 | Undo for Phase 3 | Undo of group operations and moves | AC-42 | todo-tests | 3.1, 3.3 |

## Epic 4 — Visualization (Phase 4)

Deliverable: complete TODO workspace.

| ID | Task | Delivers | ACs | Test | Depends on |
|---|---|---|---|---|---|
| 4.1 | Table view | Columns, sorting incl. manual order, resizing, visibility, Group column in virtual views | AC-18 | manual | E3 |
| 4.2 | Tile view | Cards with counts and group label, size slider | AC-19 | manual | 4.1 |
| 4.3 | Nested tree | Expand/collapse, greyed parent, match badge, counting rules | AC-84 | todo-tests, manual | 4.1 |
| 4.4 | Filters and search | Filter bar, `normalizeText` search, scope, prefix checkbox, banner | AC-46 | todo-tests | 4.1 |
| 4.5 | Preview and left-click | Editor opening, preview with relationship information | AC-20, AC-21, AC-80 | manual | 4.1 |
| 4.6 | Action menu | "⋯" button, Shift+right-click, Menu key, Move Up and Down with disabled tooltips | AC-45, AC-55 | manual | 4.1 |
| 4.7 | View preferences | Mode, sort, expanded, columns in `uiState.views`, reset layout | AC-78 | storage-tests | 1.9, 4.1 |
| 4.8 | Empty states and layout | Empty states, 900 px minimum layout, status bar counts | AC-54 | manual | 4.1 |
| 4.9 | Keyboard navigation | Roving focus, `treegrid` / `listbox` roles, key map of section 5 | AC-56 | manual | 4.1, 4.2 |
| 4.10 | Open, reload, history | Last view, address hash, breadcrumb, Back/Forward, long titles | AC-83, AC-85, AC-79 | manual | 4.5 |

## Epic 5 — Relationships (Phase 5)

Deliverable: relationship-aware TODO manager.

| ID | Task | Delivers | ACs | Test | Depends on |
|---|---|---|---|---|---|
| 5.1 | Parent-child operations | Set and detach parent, create subitem, attach, validation messages | AC-11, AC-12, AC-40 | relationship-tests | E4, 1.6 |
| 5.2 | Links | Add and remove links on both sides, `modifiedAt` | AC-09, AC-10 | relationship-tests | 5.1 |
| 5.3 | Editor sections | Subitems, Parent and Linked items sections | AC-11 | manual | 5.1, 5.2 |
| 5.4 | Item picker | Popover, 50 results, disabled reasons, combobox roles | AC-81 | manual | 5.1 |
| 5.5 | Related-items panel | Three sections, counts, selection | AC-22, AC-94 | manual | 5.3 |
| 5.6 | Link following | Cross-group navigation, view revalidation after sync | AC-79 | manual, storage-tests | 5.5, 4.10 |
| 5.7 | Undo for Phase 5 | Undo of relationship operations | AC-42 | relationship-tests | 5.1, 5.2 |

## Epic 6 — Drag and Drop (Phase 6)

Deliverable: complete drag-and-drop functionality.

| ID | Task | Delivers | ACs | Test | Depends on |
|---|---|---|---|---|---|
| 6.1 | Drag-drop base | Drag state, feedback, validation through the rules | AC-12 | manual | E5 |
| 6.2 | Drop on group | Move to group, refusal on virtual views and the collapsed strip | AC-23 | manual | 6.1 |
| 6.3 | Drop menu | Make subitem / Link item / Cancel on items and panel rows | AC-24, AC-25 | manual, relationship-tests | 6.1 |
| 6.4 | Editor drop zones | Subitems and Linked items zones | AC-25 | manual | 6.1 |
| 6.5 | Reorder | Edges, children area (reorder and reparent at once), manual order only | AC-92 | manual | 6.1 |
| 6.6 | Reorder groups | Sidebar drag order | AC-23 | manual | 6.1 |
| 6.7 | Invalid-drop reasons | Prohibited cursor and tooltips | AC-12, AC-25 | manual | 6.1 |

## Epic 7 — Reliability and Release (Phase 7)

Deliverable: version 1.0 release candidate.

| ID | Task | Delivers | ACs | Test | Depends on |
|---|---|---|---|---|---|
| 7.1 | Import report | Collapsible report with Copy and Save | AC-51 | manual | 3.10 |
| 7.2 | Performance pass | Section 21 targets on the fixture, integrity-check timing, undo patch cost | AC-41 | manual | E6 |
| 7.3 | Accessibility verification | Keyboard, screen reader, contrast in both themes | AC-34, AC-53, AC-56, AC-62 | manual | E6 |
| 7.4 | Full functional test | Manual checklist complete, offline run | AC-30, AC-70, AC-73 | manual | 7.2, 7.3 |
| 7.5 | Edge compatibility test | Re-run of the compatibility table on the minimum and the current Edge | AC-71 | manual | 7.4 |
| 7.6 | Store text and screenshots | `tools/store-listing.md`, privacy statement, 3–5 screenshots | AC-75 | manual | 7.4 |
| 7.7 | Packaging | Packaging script, zip content check (no `tests/`), no third-party files | AC-59, AC-29 | manual | 7.4 |

---

## Coverage check

Every acceptance criterion AC-01 to AC-94 appears in at least one task above. Criteria that depend on several tasks are listed in each of them; a criterion is finished when all its tasks pass their tests.
