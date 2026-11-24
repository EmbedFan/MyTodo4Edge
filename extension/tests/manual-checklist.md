# Manual checklist

Run before each release and after each phase, for the criteria that phase delivers. One section per
`[manual]` acceptance criterion (AC) with the steps (under two minutes each), the expected result, and a
results table. Sections are grouped by the feature that adds them.

## Automated tests

- Node, no browser: `node extension/tests/run-node.mjs`
- Edge, headless, extension loaded: `node tools/run-tests.mjs`
- By hand: load `extension/` unpacked, then open `chrome-extension://<id>/tests/test-runner.html`
  (or `todo-tests.html`, `relationship-tests.html`, `storage-tests.html`). Every test page shows the red
  **TEST MODE** label and uses an in-memory storage adapter; real storage is blocked on these pages.

Result table used by every section below:

| Last run | Result | Tester |
|---|---|---|
| (date) | pass / fail | (name) |

## 1.1 Manifest, icons, service worker

**AC-29** — A scan of `extension/` finds only files written for this project, and `manifest.json` lists no remote origins.
1. Search `extension/` for `http://` and `https://`. Allowed hits: the SVG namespace in `assets/icons/icon.svg`, the `https://` prefix logic and its comment in `app/utils/validation.js`, and example URLs inside `tests/` (test data). Nothing under `app/`, `background/` or `manifest.json` may load or contact a remote origin. (Last scan 2026-11-24: clean.)
2. Check that `manifest.json` has no `host_permissions` and only the `storage` and `unlimitedStorage` permissions.

Expected: no remote origins, no third-party files.

Further steps:
- [ ] Load `extension/` unpacked in Edge: no errors on `edge://extensions`.
- [ ] The toolbar button opens the application tab.
- [ ] A second click focuses the existing tab instead of opening a new one (also from another window).
- [ ] The icon is readable at 16 px on a light and on a dark toolbar.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.2 Compatibility check

**AC-71** — The table in plan section 2.2 has a result for each check before Phase 2 starts.
1. Run `node tools/compat-check.mjs` (launches Edge, writes `tools/compat-check-result.json`).
2. Compare the table in plan section 2.2 with the result file.

Expected: every row has a result and a date.

Further steps:
- [ ] Open `edge://extensions`, keep "Allow access to file URLs" off, and confirm that a `file:` link from the extension does not open (expected: blocked).
- [ ] Repeat the six checks by hand on the oldest Edge available, if one is at hand.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.3 Layout shell and theme tokens

**AC-53** — Light and dark themes follow the system setting and every text/background pair reaches 4.5:1.
1. Open the application with the system theme set to light, then to dark (`node tools/screenshot.mjs <outDir>` saves both).
2. Read the header, sidebar, workspace and status bar in each theme.

Expected: everything is readable; the automated test `Theme: AC-53` passes.

**AC-34** (contrast part) — Text on any user-chosen color, group color, virtual-view color and priority indicator reaches 4.5:1.
1. Priority and state pills: check the five priority pills and three state pills in both themes (colors arrive with the table in 4.1).
2. User colors: pick colors in the color picker (2.4) and check the live contrast label.

Expected: 4.5:1 or better; the automated test `Theme: AC-34` passes.

Further steps:
- [ ] Drag each separator with the mouse; the area resizes and stops at its limits.
- [ ] Focus a separator with Tab and resize it with Left/Right.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.4 Core utilities and i18n

**AC-76** — `normalizeText` gives the same result for "Árvíztűrő" and "arvizturo".
1. Run the automated suite (`Utilities: AC-76: normalizeText`).
2. When search exists (Phase 4): search "arvizturo" and find an item titled "Árvíztűrő".

Expected: equal results.

Further steps:
- [ ] The application shows its texts, not raw keys such as `[headerSearch]`.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.8 StorageManager

**AC-26** — After closing and reopening Edge, items, groups and settings are unchanged.
1. Automated: `node tools/persistence-check.mjs` writes data through the real storage in a throw-away Edge profile, closes Edge, starts it again and reads the data back.
2. By hand: load the extension, create data (from Phase 2 on), close all Edge windows, start Edge, open the app.

Expected: items, groups and settings are the same.

Further steps:
- [ ] Open the app in two tabs; a change in one appears in the other within one second without a reload (AC-38, AC-67; automated in `persistence-check.mjs` and `storage-tests.html`).
- [ ] While one tab saves, switch the other to a different group; neither loses data.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.9 SettingsManager and uiState

**AC-52** — All settings in plan section 18 can be changed and reset; out-of-range values are refused inline (manager part; the dialog arrives in 3.5).
1. Automated: suite `SettingsManager` (ranges 5 s–60 min and 1–200, refusal writes nothing, reset one / reset all keeps data).
2. When the Settings dialog exists (3.5): change every setting, reset each, type an out-of-range value in the autosave and undo fields.

Expected: valid values apply at once in every open tab; invalid values show the message and a Reset link; nothing is written.

**AC-78** — Layout changes in one tab do not change another open tab; layout entries of deleted groups and items are dropped on load.
1. Automated: suite `SettingsManager` (uiState tests).
2. By hand (from Phase 4): expand a node and resize a column in tab A; tab B must not change. Delete a group, reload: its layout is gone.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.10 Startup flow: first start, migration, integrity check

**AC-65** — The first start creates the default group and settings, shows the empty state and the one-time hint strip, and creates no sample data.
1. Automated: suite `Startup` and `node tools/persistence-check.mjs` (real storage, throw-away profile).
2. By hand: remove the extension, load it again, open the app.

Expected: the workspace says "No items yet..." and the status bar "0 items"; the hint strip appears once (feature 1.17); no items exist.

**AC-64** (migration part) — Migration runs before the UI renders.
1. Automated: suites `Startup` (old-version fixture, failing migration, newer data).
2. By hand (when a migration exists): install the new version over old data, open the app.

Expected: the "Updating your data..." screen only if it takes more than half a second; then the app opens with the migrated data.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.11 Safe-mode screen

**AC-64** — Unreadable or invalid data opens the safe-mode screen with the choices; nothing is deleted without confirmation.
1. Automated: suite `Safe mode` (actions and screen) and `node tools/safe-mode-check.mjs [screenshotDir]` (real Edge, throw-away profile, with screenshots).
2. By hand: in the extension's service-worker console or the app page console run
   `chrome.storage.local.set({ todos: { x: 1 } })`, reload the app tab.

Expected: the screen "Your data could not be opened" with "Export the raw data" and "Start with empty data (keeps a copy)" ("Restore from the last backup" only when a backup exists); opening it changes nothing; "Start with empty data" asks first, Cancel has the focus, and after confirming the app opens empty while the old data is kept in `backup`.

- [ ] Light and dark theme are readable; focus ring visible; Tab stays inside the dialog.
- [ ] A screen reader announces the title and the explanation when the dialog opens.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.12 Undo engine

**AC-42** (engine part) — Every basic operation except import can be undone. The history holds up to `undoLevels` entries (default 50), is kept in storage, and a toast informs the user.
1. Automated: suite `Undo` (create / edit / delete / links / hierarchy / Done cascade / group delete are single steps and come back exactly; step-N undo; two tabs; failed write; refused restore) and the DOM tests of the header controls.
2. By hand (from Phase 2 on): do an action, press the header Undo button or Ctrl+Z (focus outside a text field); open the arrow next to Undo and choose an older step.

Expected: the tooltip names the action ("Undo: delete 'Write report'"); an older step says "Also undoes N newer steps" and undoes exactly those; Ctrl+Z inside the editor's text fields still undoes typing, not the item; closing and reopening Edge keeps the history.

- [ ] A screen reader announces "Undone: ..." after an undo (live region arrives with 1.13/1.14).
- [ ] The menu can be used with Down/Up/Home/End, Enter and Esc.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.13 Toast, banners and live regions

**AC-49** (UI part) — A failed write shows the "Could not save" banner, leaves the data unchanged, and the edited or dragged element returns to its old place.
1. Automated: suite `Notifications` (`AC-49` test: failed write -> banner with Retry/Dismiss, data unchanged, Retry saves, status bar "Not saved" / "All changes saved").
2. By hand (from Phase 2 on): make a write fail (for example fill the disk quota in a profile, or stop the extension from the service-worker console) and save an item.

Expected: a persistent banner "Could not save — your change was not applied. [Retry] [Dismiss]", the status bar says "Not saved", the editor shows the old values; Retry applies the change and closes the banner.

**AC-62** (announcement part) — Save status, toasts, search counts and errors are announced, and focus moves as described in plan section 5.
1. Turn on a screen reader (Narrator: Win+Ctrl+Enter; NVDA).
2. Do an action with a toast, press Undo, cause a failed write, change data in a second tab.

Expected: toasts and the save status are read politely ("Undone: ...", "All changes saved", "Updated in another tab"); the failed-write banner is read at once (alert); a toast does not disappear while the pointer or keyboard focus is on it.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.14 Accessibility baseline

**AC-34** (baseline part) — Dialogs and the preview have ARIA roles and managed focus; status messages are announced and focus moves as described in plan section 5.
1. Automated: suite `Accessibility` (modal / non-modal dialog bases, confirm dialog, focus rules, the ARIA role helper with fixtures for every pattern, roles of the existing components and of `index.html`).
2. By hand, with the keyboard: open a dialog (Settings from 3.5, delete confirmation from 2.6), press Tab repeatedly, then Escape; open the preview (4.5) with right-click or Space, press Escape.

Expected: Tab cycles inside a modal dialog and never reaches the page behind; Escape closes it and the focus is back on the control that opened it; a preview does not block the page; the focus ring is visible in light, dark and Windows high-contrast mode.

- [ ] After deleting an item the focus is on the next one (or the previous one, or the list).
- [ ] After an undo the focus is on the restored item.
- [ ] After a search the focus stays in the search box and "N results" is announced.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.15 1,000-item fixture generator

**AC-41** (prerequisite; measured again in Phase 7) — The plan's section 21 targets are met on the 1,000-item fixture.
1. Automated: suite `Fixture` (deterministic, valid by the integrity routine, depth 10, links across groups, long comments, many URLs, all states and priorities).
2. Measure: `node tools/measure-fixture.mjs` (real Edge storage, throw-away profile). Results are in plan section 21.1 and `tools/measure-fixture-result.json`.
3. By hand later: load the fixture into the app (`node extension/tests/fixtures/generate-fixture.js --stored --out fixture.json`; import it in Phase 3) and check opening, selecting, group change and search.

Expected (Phase 7): open < 1 s, select < 100 ms, change group < 200 ms, search < 200 ms, smooth drag and drop. Known risk from the early measurement: a save writes the whole `todos` key (about 0.4 s at 2.1 MB).

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.16 Error handler and extension-update banner

**AC-88** — An uncaught error shows the "Something went wrong" banner, writes no data, sends nothing, and appears in the diagnostics list.
1. Automated: suite `Error handler` (banner, 20-entry list, sanitised messages/stacks without user text, no storage write, no network call, Copy details) and `node tools/error-check.mjs` (real Edge: banner, stored data unchanged, app still usable).
2. By hand: in the app tab's DevTools console run `setTimeout(() => { throw new Error("test") })`, then press Copy details and paste.

Expected: the banner "Something went wrong. Your data is safe. [Reload] [Copy details] [Dismiss]"; the pasted text lists version, browser and the error without any titles, comments or URLs; stored data is unchanged; the Network tab shows no request.

**AC-87** — After the extension is updated or reloaded, an open tab shows the "updated" banner, editing is disabled, and unsaved text is offered after the reload.
1. Open the app in a tab. In `edge://extensions` reload the extension (or install a newer version over it).
2. Switch to the open app tab.

Expected: the banner "My TODO List was updated. [Reload this tab]" (it cannot be dismissed), the header and work area no longer react, and after Reload this tab the app opens normally. When the editor exists (Phase 2): type in the editor without saving before the reload; after the reload the unsaved text is offered (sessionStorage copy).

Note: headless automation cannot reproduce this (Edge closes the extension's own tabs on `chrome.runtime.reload()`); the logic is covered by the stub tests and by real-DOM tests of the banner and the inert state.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 1.17 First-start hint strip

**AC-65** — The first start creates the default group and settings, shows the empty state and the one-time hint strip, and creates no sample data.
1. Automated: suite `Hint strip` and `node tools/first-start-check.mjs [screenshotDir]` (real Edge, throw-away profile, light/dark screenshots).
2. By hand: remove the extension and load it again (or use a new Edge profile), open the app.

Expected: the empty message "No items yet..." and the strip "Create your first TODO. Right-click an item to preview it; Shift+right-click or ⋯ for actions. [Got it]". Reloading keeps the strip until "Got it" is pressed; after that it never returns. Settings → Reset all settings (from 3.5) brings it back.

- [ ] The strip can be operated with the keyboard only (Tab to "Got it", Enter or Space).
- [ ] A screen reader reads the strip text when the page opens (status region).

| Last run | Result | Tester |
|---|---|---|
| | | |
