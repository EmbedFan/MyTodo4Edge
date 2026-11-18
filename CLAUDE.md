# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository state

This directory currently contains **no code**, only planning documents:

- `my-todo-list-system-plan.md` — the system plan (26 sections) for "My TODO List", a Microsoft Edge browser extension.
- `my-todo-list-system-plan-ori.md` — an identical copy (same line count, `diff` shows no differences) kept as the original. Treat `my-todo-list-system-plan.md` as the working copy and leave the `-ori` file untouched.

There is no build, lint, or test tooling yet. The plan's recommended next step is a detailed technical spec (data model, storage operations, relationship validation, UI component interfaces) before implementation. Phases are in plan §22; the recommended build order is in §26.

## Planned architecture (from the plan)

- **Hard constraints:** Manifest V3 extension, vanilla HTML/CSS/JS with native ES Modules, **no third-party libraries**, local-first and fully offline, no data sent to external servers.
- **UI:** opens in a dedicated browser tab, not a popup. Four areas: sidebar (groups), workspace (table or tile view), editor, and a related-items panel for the active group.
- **Storage:** `chrome.storage.local` only. Use separate keys per collection (todos, groups, settings) rather than one blob. Include `schemaVersion` for migrations. There are no multi-record transactions, so relationship changes need their own consistency and recovery handling. Only single-tab editing is supported initially.
- **Layering:** components never mutate state directly. All changes go through services (`todo-service`, `group-service`, `relationship-service`, `storage-service`, `search-service`, `settings-service`). Components talk to each other through a native `EventTarget`/`CustomEvent` event bus using names like `todo:selected` and `group:updated`. The plan's module tree is in §16.

## Domain rules that span multiple modules

- **Groups:** each TODO belongs to exactly one *physical* group (default `Inbox`). "All Items", "Opened", "New" and "Done" are *virtual filtered views*, not storage groups. Opened's display name and color are customizable, but its filter is not.
- **Parent/child:** a single `parentId` per TODO. Cycles and self-parenting are forbidden. Hierarchy may cross groups. Deleting a parent must not silently delete its children. The user chooses to detach, reparent, or delete descendants.
- **Links:** `linkedItemIds` is bidirectional, with no self-links and no duplicates. Adding or removing a link updates both items. Deleting an item scrubs it from every other item's links.
- **All relationship mutations, including those from drag-and-drop, must go through the central relationship service** and be validated first (cycles, duplicates, existing relationships).
- **Priority** (0–4) and item **color** are independent properties. **State** is `new | opened | done`, and any transition is allowed.
- **Duplicating** a TODO gets a new UUID (`crypto.randomUUID()`), resets state to `new`, and does not copy links or subitems by default. Recursive duplication needs new IDs for every descendant.
- **Interactions:** left-click opens the editor. Right-click opens a floating read-only preview that does not change the selection. The editor autosaves with a debounce plus an explicit Save button. The view mode (list/tiles) is remembered per group.

## Security requirements

- Render user text (titles, comments, URL labels) as text, never as HTML.
- Allow only `http`/`https` URLs.
- Treat imported JSON as untrusted. Validate its structure, schema version, and references, and back up existing data before a replacing import.
- Request minimal extension permissions, ship no remote scripts, and use an MV3-compatible CSP.
