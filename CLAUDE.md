# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository state

Phase 1 (Epic 1, TASK-0005 in IssueDeck project `todo-edge`) is implemented in `extension/`; the plan is still the source of truth for everything else:

- `AIPrompt/my-todo-list-system-plan.md` — the system plan (26 sections plus review Q&A). Treat it as the working copy and leave `AIPrompt/my-todo-list-system-plan-ori.md` untouched. `AIPrompt/breakdown-outline.md` is the feature breakdown (Epics 1–7).
- `extension/` — the shipped extension (manifest, `background/`, `app/`, `_locales/`, `assets/`, `tests/`). No third-party code.
- `tools/` — development-only scripts (Node, PowerShell), not shipped.

Phase 1 delivered: manifest/service worker, layout shell and theme, utilities and i18n, models and validation, pure relationship rules, `StorageManager` (transaction, lock, undo entries, revision guard), `SettingsManager`, startup (first start, migration, integrity check), safe-mode screen, `UndoManager` and header controls, toast/banner/live regions, dialog and ARIA helpers, fixture generator, error handler, hint strip. Phases 2–7 (items, groups, import/export, table/tiles, relationships UI, drag and drop, release) are not built yet.

## Commands

- Unit tests without a browser: `node extension/tests/run-node.mjs`
- The same suites plus the DOM tests in headless Edge (extension loaded): `node tools/run-tests.mjs`. By hand: load `extension/` unpacked, open `chrome-extension://<id>/tests/test-runner.html`. Test pages show a red TEST MODE label, use an in-memory storage adapter and block the real `chrome.storage.local`.
- Real-Edge checks in throw-away profiles (never your own profile): `tools/persistence-check.mjs`, `safe-mode-check.mjs`, `first-start-check.mjs`, `error-check.mjs`, `compat-check.mjs`, `measure-fixture.mjs`, `screenshot.mjs <outDir>`.
- Manual checks: `extension/tests/manual-checklist.md` (one section per feature, results table per section).
- Icons: `tools/make-icons.ps1` renders the PNGs from the same drawing as `assets/icons/icon.svg`.
- Phase 7 tooling (all in `tools/`, see `tools/README.md`): `package.mjs` (release zip into `dist/`, with checks), `ac-coverage.mjs` (AC-73), `check-store-listing.mjs` (AC-75), `offline-check.mjs` (AC-30), `a11y-check.mjs`, `measure-ui.mjs` (AC-41), `store-screenshots.mjs`. User guide and help (FEAT-0001): `docs/USERGUIDE.md` is the source; run `node tools/build-docs.mjs` after editing it (it writes `docs/USERGUIDE.html` and `extension/app/help.html`; the Help suite fails when they are stale), and `tools/help-check.mjs` for the real-Edge flow. The real-app checks seed the 1,000-item fixture and run in headless Edge with a throw-away profile; `node extension/tests/run-node.mjs` and the Edge test pages never load `app/main.js`, so run `tools/first-start-check.mjs` or `offline-check.mjs` after changing it.

Conventions in the code: components never touch storage; every change is one `StorageManager.transaction` (rules from `core/relationship-rules.js` work in place on `tx.workingTodos()` and report changed ids); all user-visible text is in `_locales/en/messages.json` and set as text; `core/chrome-adapter.js` is the only file that calls `chrome.storage`. A test (AC-72) enforces the last rule.

## Planned architecture (from the plan)

- **Hard constraints:** Manifest V3 extension, vanilla HTML/CSS/JS with native ES Modules, **no third-party libraries**, local-first and fully offline, no data sent to external servers.
- **UI:** opens in a dedicated browser tab, not a popup. Four areas: sidebar (groups), workspace (table or tile view), editor, and a related-items panel for the active group.
- **Storage:** `chrome.storage.local` only. Top-level keys: `schemaVersion`, `todos` (one key for all TODOs), `groups`, `settings`, `meta`, `backup`, `undoHistory`. Request `unlimitedStorage`. Every user action is one `StorageManager.transaction(mutatorFn)` (a `navigator.locks` read-modify-write using the `tx` object, one batched write; managers never call `chrome.storage` directly); a startup integrity check repairs relationship damage. Several tabs are allowed, kept in sync through `chrome.storage.onChanged`.
- **Layering:** components never mutate state directly. All changes go through managers in `app/managers/` (`todo-manager`, `group-manager`, `relationship-manager`, `storage-manager`, `search-manager`, `settings-manager`, `import-export-manager`, `undo-manager`). The plan uses the term "Manager", not "service". Components talk to each other through a native `EventTarget`/`CustomEvent` event bus using names like `todo:selected` and `group:updated`. The plan's module tree is in §16.

## Domain rules that span multiple modules

- **Groups:** each TODO belongs to exactly one *physical* group (default `Inbox`). "All Items", "Opened", "New" and "Done" are *virtual filtered views*, not storage groups. The name and color of all four virtual views are customizable (with reset), but their filters are not. Any group can be deleted while more than one exists; group names are unique ignoring case.
- **Parent/child:** a single `parentId` per TODO. Cycles and self-parenting are forbidden. Parent and descendants stay in the same group, and the depth limit is 10. Done cascades from parent to descendants and is reversible. Deleting a parent must not silently delete its children. The user chooses to detach, reparent, or delete descendants.
- **Links:** `linkedItemIds` is bidirectional, with no self-links and no duplicates. Adding or removing a link updates both items. Deleting an item scrubs it from every other item's links.
- **All relationship mutations, including those from drag-and-drop, must go through the central relationship manager** and be validated first (cycles, duplicates, existing relationships).
- **Priority** (0–4) and item **color** are independent properties. **State** is `new | opened | done`, and any transition is allowed.
- **Duplicating** a TODO gets a new UUID (`crypto.randomUUID()`), resets state to `new`, and does not copy links or subitems by default. Recursive duplication needs new IDs for every descendant.
- **Interactions:** left-click opens the editor. Right-click opens a floating read-only preview that does not change the selection; Shift+right-click opens the action menu. The editor autosaves with a debounce (default 5 minutes, configurable) plus an explicit Save button. All basic operations except import are undoable. The view mode (list/tiles) is remembered per group.

## Security requirements

- Render user text (titles, comments, URL labels) as text, never as HTML.
- Allow only well-formed `http`/`https`/`file` URLs. Colors are `null` (theme default) or must match `^#[0-9A-Fa-f]{6}$`. Development-only tooling is allowed but nothing third-party is shipped; the extension source goes in `extension/`, tools in `tools/`.
- Treat imported JSON as untrusted. Validate its structure, schema version, and references, and back up existing data before a replacing import.
- Request minimal extension permissions, ship no remote scripts, and use an MV3-compatible CSP.
