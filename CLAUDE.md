# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository state

This directory currently contains **no code**, only planning documents:

- `AIPrompt/my-todo-list-system-plan.md` — the system plan (26 sections plus review Q&A) for "My TODO List", a Microsoft Edge browser extension.
- `AIPrompt/my-todo-list-system-plan-ori.md` — the original copy of the plan. Treat `my-todo-list-system-plan.md` as the working copy and leave the `-ori` file untouched.

There is no build, lint, or test tooling yet. The plan's recommended next step is a detailed technical spec (data model, storage operations, relationship validation, UI component interfaces) before implementation. Phases are in plan §22; the recommended build order is in §26.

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
