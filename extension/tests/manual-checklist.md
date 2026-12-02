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

## 2.1 Minimal item list and New TODO

**AC-01** — A new item appears in the default group with state Opened, the title "New TODO", `color = null`, equal `createdAt` and `modifiedAt`, and survives a reload.
1. Automated: suites `TodoManager` (AC-01) and `Item list`.
2. By hand: press "+ New TODO", reload the tab (F5).

Expected: the item is still in the list with title "New TODO", state Opened and priority None.

**AC-66** — After "+ New TODO" the item is selected, its title is selected in the editor, and the toast offers [Show in list].
1. Press "+ New TODO".
2. Type a new title straight away, without clicking.
3. Press Tab to the toast and activate "Show in list".

Expected: the editor opens, the whole title "New TODO" is selected and typing replaces it; the toast reads "Created in Inbox" with [Show in list]; the button moves the focus to the item in the list. (The filter-clearing case arrives with the filters of Phase 4; the unit test covers the hook.)

- [ ] The list and the editor can be operated with the keyboard only (Tab to a row, Enter or Space opens it).
- [ ] A screen reader announces "Created “New TODO” in Inbox".
- [ ] A title such as `<b>bold</b>` is shown as plain text in the list and the editor.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.3 URL list

**AC-08** — Any number of URLs can be added, edited and removed; refused schemes show the message.
1. Automated: suite `URL list`.
2. By hand: open an item, add `example.com` with the label "Docs", add the same address again, edit the first label, remove the second one. Try `javascript:alert(1)` and `data:text/html,hi`.

Expected: both entries appear, the edit and remove work, the refused addresses show "This kind of link is not allowed" and add nothing. The list is still there after a reload.

**AC-50** — `file:` links show Open and Copy path; Windows paths are converted; `javascript:` and `data:` are refused.
1. Add `C:\Windows\notepad.exe` and `\server\share\a.txt`.
2. Press "Copy path" on each and paste into a text field.
3. Press "Open" on the `C:` entry.

Expected: the stored address is `file:///C:/Windows/notepad.exe`, Copy path pastes `C:\Windows\notepad.exe` (and `\server\share\a.txt`), and after Open the hint about "Allow access to file URLs" appears; with that extension setting on, Edge opens the target.

- [ ] Open on a web link opens a new tab and the app tab keeps its state.
- [ ] Every button can be reached and used with the keyboard; the buttons say which link they belong to for a screen reader ("Remove the link Docs").
- [ ] A label such as `<b>x</b>` is shown as plain text.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.4 Color picker and default color

**AC-07 / AC-60** — A picked color is stored as hex and shown with readable text; "Use default color" sets `null`; a new item follows the theme palette.
1. Automated: suite `Color picker` (palette, storage rules, picker component, colored list row).
2. By hand: create an item, pick "Soft yellow", then "Blue", then type `#FFD700` in the hex field, then press "Use default color". Switch Windows between light and dark mode.

Expected: the list row takes the color with black or white text (whichever reads better), "Contrast n.n:1 ✓" shows under the picker, a reload keeps the color, "Use default color" returns the row to the plain theme look in both light and dark mode.

**AC-82** — The picker offers the 12 swatches, the Default swatch, a validated hex field and Custom; every swatch has a text name.
1. Open the picker; Tab into the swatch group and move with the arrow keys.
2. Press "Custom…" and choose a color in the Edge color dialog.
3. Type `#12` and leave the field, then `red`.

Expected: Default is first, 12 named swatches follow ("Soft red" … "Purple"), the arrow keys move and select, the chosen swatch shows a check mark, the native dialog opens and its choice is applied, the hex field shows "Enter a color like #FFCC00." for incomplete or wrong input and changes nothing.

- [ ] A screen reader reads each swatch by name and says which one is checked, and reads the contrast line when it changes.
- [ ] A custom color very close to the page background (for example `#FEFEFE` in light mode) shows the "may blend in" warning; the presets do not.
- [ ] In Windows high-contrast mode the checked swatch is still recognizable (check mark and outline).

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.5 Editor and autosave

**AC-33** — Edits are saved after the debounce interval, on switching items, and on Save. A failed write shows a "not saved" indicator.
1. Automated: suite `Editor` (autosaver with fake timers; editor in Edge) and `node tools/editor-check.mjs [screenshotDir]` (real Edge, throw-away profile).
2. By hand: create an item, change the title, wait without touching anything. Then change something and press Ctrl+S; change something and click another item; change something and switch to another tab or window for a moment.

Expected: the indicator reads "Unsaved changes — saves automatically in 4:59" and counts down; after the interval (default 5 minutes; change it in `settings.autosaveDebounceMs` once the settings dialog exists) it reads "All changes saved". Ctrl+S, switching items, hiding the tab and the Save button each save at once; Ctrl+S does not open Edge's "Save page as" dialog. Leaving a field alone does not save. After a failed write ("Could not save" banner) the indicator reads "Not saved" and the text stays in the fields; Retry or Save saves it.

**AC-69** — Export, import, restore, delete group, duplicate and undo save the open editor first.
1. Type in the title without saving and press Undo (button or Ctrl+Z outside a text field).
2. Clear the title completely and press Undo.

Expected: step 1 saves the edit first and then undoes exactly that edit, so the title is back to its earlier value; step 2 asks "Your changes cannot be saved" with [Fix the title] [Discard changes]. (Export, import, restore, delete group and duplicate call the same `flushForOperation()` when they are built in Phases 2 and 3.)

- [ ] Fields can be reached and used with the keyboard in a sensible order (title, state, priority, color, comments, links, Save).
- [ ] A screen reader announces "Unsaved changes", "All changes saved" and "Not saved" from the status bar field, not every second of the countdown.
- [ ] Comments keep their line breaks and show `<b>x</b>` as plain text.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.6 Delete with confirmation

**AC-03** — A confirmation dialog appears. After confirming, the item is removed and its id is scrubbed from every other item's `linkedItemIds`. Undo restores the item and those links.
1. Automated: suite `Delete` (manager, dialog, toast, focus) and `node tools/editor-check.mjs` (real Edge).
2. By hand: create three items, open the middle one and press Delete in the editor. Press Cancel, then Delete again and confirm. Press Undo in the toast.

Expected: the dialog "Delete this item?" opens with the focus on Cancel; Cancel changes nothing; after confirming the item disappears, the editor closes, the focus moves to the next item (the previous one if it was last, the list if none are left) and the toast "Deleted “…”" offers Undo for 8 seconds; Undo restores the item and puts the focus on it. (Links between items arrive in Phase 5; their scrubbing and restoring is covered by the Delete suite.)

- [ ] A screen reader announces "Deleted “…”" and, after Undo, "Undone: …".
- [ ] The dialog can be closed with Escape (same as Cancel) and traps the focus while open.
- [ ] Deleting an item that has subitems opens the choice dialog of feature 2.7 instead.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.7 Delete-parent dialog

**AC-31** — The user must choose detach, reparent or delete descendants. Delete descendants shows a confirmation with the item count and scrubs external links.
1. Automated: suite `Delete parent` (all three choices, depth limit, links, one-step undo, dialogs).
2. By hand: subitems cannot be created in the UI before Phase 5 (feature 5.1). Until then run the suite, or re-check this section once Phase 5 exists: create a parent with two subitems (one of them with a subitem), link one of them to an outside item, and delete the parent from the editor.

Expected: the dialog "“…” has subitems" offers Detach (default), Move (only when another item of the same group exists; the grandparent is preselected) and Delete the subitems too. Detach keeps the subitems as top-level items; Move puts them under the chosen item and explains a refused target (for example "The hierarchy can be at most 10 levels deep.") without closing; Delete the subitems too asks "Delete N items?" with the count and the note that links are removed, and Cancel there returns to the choice. After any choice the toast offers one Undo that restores items and links.

- [ ] The dialog is read by a screen reader with its name and description, the three choices as a radio group.
- [ ] Escape closes the dialog without deleting; the focus returns to the Delete button.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.8 Done cascade

**AC-39** — Marking a parent Done marks its descendants Done. Reopening the parent restores the cascaded descendants' earlier states. A cascaded child cannot be reopened while the parent is Done. A subitem added under a Done parent keeps its own state. Each cascade is one undo step.
**AC-05** — `doneAt` is set on entering Done and cleared on leaving (cascaded items included).
1. Automated: suite `Done cascade` (rules, markers, undo, editor selector, conflict while editing).
2. By hand, once subitems can be created (feature 5.1): make a parent with one New and one Opened subitem and a third that is already Done. Set the parent to Done, open a subitem, then go back to the parent and set it to Opened. Press Undo twice.

Expected: after Done all subitems are Done; in a cascaded subitem the State selector is disabled with the tooltip "Closed by its parent — reopen “…” first" and a "Go to “…”" link that selects the parent. Reopening the parent returns the subitems to New and Opened; the one that was Done by itself stays Done. Each Undo undoes exactly one of the two steps.

- [ ] A screen reader reads the reason for the disabled selector (described by the hint under it).
- [ ] The list shows the new states at once, also after an undo.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.9 Duplicate and Duplicate…

**AC-04 / AC-93 / AC-74** — The copy has a new id, state New, no links or subitems unless chosen, the same group, and sits directly after the original; "Duplicate…" offers the options and honors each; a 1,024-character title stays 1,024 characters.
1. Automated: suite `Duplicate` (rule, manager, flow, dialog) and `node tools/editor-check.mjs` (real Edge).
2. By hand: open an item with a priority, a color, a comment and a link, type something new in the comments without saving, and press Duplicate. Undo. Then press "Duplicate…", untick "Copy properties" and "Copy links (URLs)", and confirm.

Expected: your unsaved text is saved first; the copy "Copy of …" appears right below the original, is selected with its title highlighted, is New (no completion date) and has the same priority, color, comment and link; the toast "Duplicated as New" offers Undo, which removes only the copy. With the options off the copy has only the title and default values. (Relationship copying and "Duplicate subitems recursively" can be tried by hand once Phase 5 creates links and subitems; the suite covers them now.)

- [ ] The dialog is named by its title, the options can be reached with the keyboard, and "Duplicate subitems recursively" is disabled with a reason for an item without subitems.
- [ ] A screen reader announces "Duplicated as New".

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.10 Conflict handling between tabs

**AC-48** — A change or deletion of the open item in another tab shows the banner or toast described in plan 9.1, and no edit is lost silently.
1. Automated: suite `Conflicts` (editor with two tabs on one adapter, compare dialog, restore) and `node tools/conflict-check.mjs [screenshotDir]` (two real tabs, real `chrome.storage.onChanged`).
2. By hand: open the app in two tabs and open the same item in both. In tab B change the title and press Save. In tab A type a different title (do not save), then in tab B save another change; look at tab A. Try each choice on separate rounds: [Keep my version], [Load their version], [Compare] (pick Theirs for the title, Mine for the comments, Apply). Then type in tab A without saving and delete the item in tab B.

Expected: with no unsaved text in tab A the other tab's change just appears; with unsaved text the banner "This item was changed in another tab." appears with the three choices, the Save button is replaced by the same three choices, nothing is saved automatically, and the indicator reads "Changed in another tab — choose how to continue". Keep writes my version, Load shows theirs, Compare lists every field, marks those that differ with "(differs)" and applies the chosen mix. After the deletion the editor closes and the toast "This item was deleted in another tab" offers [Restore with my text], which brings the item back with my text at the end of its group (and says that links and hierarchy could not be restored when it had any).

- [ ] Operations (Undo, Duplicate, switching items) during an open conflict tell you to choose first and move the focus to the choices.
- [ ] The banner is announced by a screen reader (role alert) and all buttons can be used with the keyboard; the Compare dialog is named and its Mine/Theirs choices are radio groups per field.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.11 Recovery entries

**AC-58** — Unsaved text kept in a recovery entry is offered for restore at the next start.
**AC-90** — A recovery entry exists while a conflict banner is shown with edits, is removed when the edits are saved or discarded, and is offered at the next start otherwise.
1. Automated: suite `Recovery` (manager, editor timing, offers) and `node tools/conflict-check.mjs` (two real tabs, a real reload).
2. By hand: open the same item in two tabs, type in tab A (do not save), save a change in tab B so the conflict banner appears in tab A, type a little more in tab A, then close or reload tab A without choosing. Open the app again.

Expected: while the banner is shown the text is kept (first when the banner appears, then about a second after you stop typing); choosing [Keep my version], [Load their version] or [Compare → Apply] removes it. After the reload a banner reads "Recovered unsaved text for “…”" — with [Restore] [Discard] when the item is unchanged, otherwise it says the item was changed or deleted since and offers [Restore as a new item] [Copy text] [Discard] (never overwriting). Restore opens the item and shows a toast; Copy text keeps the offer open. Entries older than 30 days are not offered. At most 20 are kept; when one makes room the toast "The oldest recovered text for “…” was removed because at most 20 are kept." appears once.

- [ ] Block writing (for example fill the disk quota or disable storage in a test profile), type in the editor and switch to another tab: a recovery entry is written when the save failed and offered at the next start. (Hard to provoke on purpose; the suite covers it with a failing adapter.)
- [ ] The offers are announced to screen readers (status role) and every button can be reached with the keyboard.
- [ ] "Delete recovered texts" (Settings → Data, Phase 3) and Replace import call `RecoveryManager.clear()`; "Reset all settings" leaves entries alone.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.12 Browser tab title

**AC-86** — The tab title shows the open item or group and the "● " prefix while there are unsaved changes.
1. Automated: suite `Tab title` (pure title, live title with the editor) and `node tools/editor-check.mjs` (real Edge).
2. By hand: open the app in two tabs. In one tab open an item, type in the title field, wait, press Save; click another item; delete the open item. Look at the tab strip (and the Windows taskbar thumbnail) each time.

Expected: "Inbox — My TODO List" with nothing open; "<item title> — My TODO List" with an item open; "● <title> — My TODO List" while there are unsaved changes (the typed title shows at once; an empty title falls back to the saved one); the dot disappears after the save; a title longer than 60 characters is cut with an ellipsis; markup in a title is shown as text. Until the sidebar exists (Phase 3) the group name is the default group.

- [ ] Two tabs with different items open can be told apart in the tab strip.
- [ ] The tab title is announced by screen readers when the tab is switched to (browser behavior).

| Last run | Result | Tester |
|---|---|---|
| | | |

## 2.13 Undo for Phase 2 operations

**AC-42** — Every basic operation except import can be undone; history up to `undoLevels` (default 50), kept in storage, toast informs the user (Phase 2 operations).
**AC-70** — Every operation is undoable, announced to screen readers, and covered by an acceptance criterion (Phase 2 part).
1. Automated: suite `Phase 2 undo` (an operation matrix: every Phase 2 operation is undone exactly, one step each, with a name; history limit, storage and other tabs; the controls) and all earlier suites.
2. By hand: perform each operation of the table below once (create, edit, state, delete, duplicate, …), then press Undo (button, Ctrl+Z outside text fields, the toast, and the arrow menu with several steps).

Expected: the Undo button's tooltip names the action ("Undo: Delete “Write report”"), each operation is one step, the toast Undo works for 8 seconds and closes by itself when a newer change makes it stale, Ctrl+Z does nothing inside text fields and dialogs, the focus moves to the restored item, and a screen reader announces "Undone: …".

**AC-70 review of Phase 2** (undoable = one undo step; announced = text for screen readers; test = automated criterion; texts = in `messages.json`):

| Feature | Undoable | Announced | Criterion and test | Texts | Checklist |
|---|---|---|---|---|---|
| 2.1 Item list, New TODO | yes, "Create “…”" | live region "Created “…” in …" and the toast | AC-01, AC-66 | yes | 2.1 |
| 2.2 TodoManager basics | yes (one step per save) | status bar "All changes saved" | AC-01, 02, 05, 06 | yes | — (logic) |
| 2.3 URL list | yes, part of the save | "Copied to the clipboard.", "Link removed." and the save status | AC-08, AC-50 | yes | 2.3 |
| 2.4 Color picker | yes, part of the save | contrast line is a status region | AC-07, 60, 82 | yes | 2.4 |
| 2.5 Editor and autosave | yes, "Edit “…”"; a save with no change adds no step | status bar text changes | AC-33, AC-69 | yes | 2.5 |
| 2.6 Delete | yes, "Delete “…”" (item and links) | "Deleted “…”" and the toast | AC-03 | yes | 2.6 |
| 2.7 Delete-parent dialog | yes, one step for all three choices | "Deleted “…”" | AC-31 | yes | 2.7 |
| 2.8 Done cascade | yes, cascade and revert are one step each | "N subitems changed with it" | AC-39, AC-05 | yes | 2.8 |
| 2.9 Duplicate, Duplicate… | yes, "Duplicate “…”" | "Duplicated as New" and the toast | AC-04, 93, 74 | yes | 2.9 |
| 2.10 Conflicts | the resolution is a normal save or restore ("Restore “…”") | banner (alert), "Conflict resolved." | AC-48 | yes | 2.10 |
| 2.11 Recovery entries | not undoable by design (a safety copy, not a user change) | banners (status) | AC-58, AC-90 | yes | 2.11 |
| 2.12 Tab title | n/a (no data change) | browser announces the tab title | AC-86 | yes | 2.12 |

- [ ] Every row above was tried by hand with a screen reader and the status text was heard.
- [ ] After 50+ operations the oldest steps are gone and the menu says how many steps an older entry would undo.
- [ ] Lowering "Undo levels" (Phase 3 settings) asks before dropping steps.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.1 GroupManager

**AC-13 / AC-14 / AC-32 / AC-44 / AC-76** — Groups can be created with unique names, renamed, recolored, reordered and deleted with safe rules.
1. Automated: suite `GroupManager` (names, uniqueness ignoring case and accents, ordering, delete with target, undo).
2. By hand, once the sidebar exists (feature 3.2): create two groups, rename one to the name of the other in different letter case, move groups up and down, delete a group that has items and choose a target, cancel a delete.

Expected: new groups are "New group 1", "New group 2" (lowest free number); a duplicate, empty or 65-character name is refused with a message; the delete dialog asks for the target group and cancel changes nothing; the last group has no Delete; the moved items appear at the end of the target in their previous order; Undo brings the group and its items back.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.2 Sidebar

**AC-16** — The hamburger collapses the sidebar to a narrow strip and reopens it; the state survives a reload. (AC-13, AC-14 and AC-32 can now be run by hand too; see 3.1.)
1. Automated: suite `Sidebar` (views, counts, ARIA, keyboard, menu, rename, delete, colors) and `node tools/editor-check.mjs [screenshotDir]` (real Edge: add group, switch views, collapse and reload).
2. By hand: click the ☰ button; reload the tab; click it again. Click "+ Add Group" and type a name; create a second group; right-click a group (or Shift+F10 / the menu key) and try each entry; press F2 on a focused group; try to rename a group to the name of another in different case; delete a group with items and pick the target; cancel once.

Expected: the sidebar becomes a 44-pixel strip with only the ☰ button and returns with the same entries; the collapsed state is still there after a reload. The four views (All Items, Opened, New, Done) sit above the groups with counts, the tooltip reads "12 items (3 subitems)"; clicking an entry shows its items (the status bar and the tab title follow); a new group is selected with its name ready for editing; Enter saves, Escape cancels, a taken or empty name shows a message and keeps the field; Move Up/Down reorder; the last remaining group has no Delete; deleting asks for the target and Cancel changes nothing; the toast offers Undo.

- [ ] The tree is read by a screen reader as a navigation with a tree (entry name, count and tooltip), and arrow keys, Home/End, Enter/Space, F2 and the menu key work; there is one Tab stop in the tree.
- [ ] A virtual view menu offers only Rename view, Change Color and Reset to default.
- [ ] The Escape key closes the context menu and returns the focus to the entry.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.3 Move to group

**AC-17 / AC-47 / AC-77** — Changing the group moves the item and its subtree to the end of the target group and updates `modifiedAt`; a subitem alone cannot be moved; the toast offers [Show in group] and [Undo].
1. Automated: suite `Move to group` (rule, order, subtree, undo, editor field, toast, flush before the move).
2. By hand: open an item, change the Group field. Press "Show in group". Undo from the toast. Open a subitem (Phase 5, feature 5.1) and look at its Group field; move its parent. ("Move to Group" in the action menu and the drag version arrive with Phases 4 and 6.)

Expected: the item leaves its list and appears at the end of the target group's list; the toast reads "Moved 1 item to “…”" (or "N items" with a subtree) with [Show in group] [Undo]; Show in group switches the sidebar and selects the item; Undo moves it back; for a subitem the field is disabled and says "A subitem cannot be moved to another group on its own. Detach it from its parent first."; unsaved edits are saved first.

- [ ] A screen reader announces "Moved … to …" and the Group field keeps the focus after the move.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.4 Group colors and virtual view customization

**AC-15 / AC-43** — The group color persists after a reload and its text reaches 4.5:1; all four virtual views can be renamed and recolored, and each can be reset to its default.
1. Automated: suites `Group and view colors` (persistence, contrast of every preset and 2,000 random colors, names, resets, live sync) and `Sidebar` (the menus).
2. By hand: right-click a group → Change Color, pick a pastel, a strong color and a custom one; reload. Do the same for All Items, Opened, New and Done (Rename view, Change Color, Reset to default). Name a view like an existing group. Try an empty view name. Repeat in Settings → Views (feature 3.5).

Expected: the entry shows the color with black or white text that is clearly readable in light and dark mode; the color is still there after a reload and in a second tab; a view may carry the name of a group; an empty name restores the default name; Reset to default restores both name and color of that view only.

- [ ] Selected entries with a color are still recognizable (outline) and readable in Windows high-contrast mode.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.5 Settings dialog

**AC-52** — All settings in plan section 18 can be changed and reset; out-of-range values are refused inline.
1. Automated: suite `Settings dialog` (every section, ranges, reset, reset all, live sync) and `node tools/editor-check.mjs` (real Edge: open from the gear, save, refuse, Escape).
2. By hand: open the gear dialog. Change each setting (default view, default group, priority, color and state of new items, autosave seconds, undo steps, the four view names and colors, theme, tile size); type 4 and 3601 into the autosave field and 0 and 201 into the undo field; lower the undo steps below the number of stored steps; press each "Reset to default"; press "Reset all settings" and cancel once; open the dialog in a second tab and change a value there.

Expected: valid values are saved when you leave the field or press Enter (and announced "Setting saved."), invalid ones show the reason and are not saved; the autosave field is in seconds (default 300); lowering the undo steps below the stored count asks "Delete N older undo steps?"; Reset to default and Reset all settings (with confirmation) restore the defaults and leave items and groups alone; the other tab's change shows up in the open dialog without disturbing the field you are typing in; Escape closes and the focus returns to the gear. The new-item settings take effect for the next + New TODO.

- [ ] The dialog traps the Tab key, every field has a visible label, and errors are announced (role alert).
- [ ] Data and About sections appear after features 3.7 to 3.12.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.6 Theme override

**AC-53** — Light and dark themes follow the system setting and every text/background pair reaches 4.5:1.
1. Automated: suites `Theme` (every token pair in light and dark, forced dark = system dark) and `Theme override` (the setting is applied live; the real tokens of forced light and dark) and `node tools/editor-check.mjs` (real Edge).
2. By hand: Settings → Appearance → Theme: choose Dark, Light, System. Switch Windows between light and dark mode in each case. Open two tabs and change the theme in one.

Expected: System follows the Windows setting immediately; Light and Dark stay as chosen whatever Windows says; the change is applied at once in every open tab; default colors of items, groups and the priority/state pills switch with the theme and stay readable; a color you picked yourself is shown unchanged with automatic black or white text.

- [ ] Focus rings, borders, banners and dialogs are clearly visible in both themes (also in Windows high-contrast mode).
- [ ] After a reload the chosen theme is applied without a long flash of the other theme.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.7 Export

**AC-27 / AC-63** — Export downloads a file named with date and time that contains exactly the keys listed in plan 19.1 (and imports into an empty store without repairs: the round trip is tested with the import, feature 3.8).
1. Automated: suite `Export` (keys, file name, nothing excluded leaks, copy, meta record, flow) and `node tools/editor-check.mjs` (real Edge: the download link, its content and the recorded date).
2. By hand: type in the editor without saving, then Settings → Data → "Export a backup". Open the downloaded file in a text editor.

Expected: the unsaved text is saved first; Edge saves `my-todo-backup-YYYY-MM-DD-HHmm.json` (local date and time) in the downloads folder (Edge may ask or show its download bubble); the toast reads "Backup saved: <file name>"; the Data section shows "Last export: <date and time>"; the file is readable JSON with exactly `schemaVersion`, `appVersion`, `exportedAt`, `todos`, `groups` and `settings` (no undo history, recovery texts, layout state or backup copy).

- [ ] The Data section also says that the items live only in this browser and are deleted with the extension.
- [ ] A screen reader announces "Backup saved: …".

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.8 Import

**AC-28 / AC-35 / AC-36 / AC-37** — An exported file imported into an empty store gives identical data; invalid files are rejected without changes; bad values are repaired and reported; a failed import restores the backup; same-id items are overwritten, same-name groups merge, missing link targets are dropped.
1. Automated: suites `Import` (planning, sanitizing, merge/replace, backup, rollback, 3,000 items) and `Import flow` (dialogs) and `node tools/editor-check.mjs` (real Edge: export → Replace import → identical data → Restore).
2. By hand: Settings → Data → "Import a backup…". Try: a file that is not JSON (rename a .txt), a backup edited by hand (change a color to `red`, a title to 1,100 characters, a URL to `example.com`, remove an item that another item links to), your own export (Merge and Replace), and a file with `"schemaVersion": 99`.

Expected: a bad file gets the dialog "This file cannot be imported" with the reason and "Your data was not changed."; a good file shows the options (Merge default, "Import settings" off) with the live preview "12 new, 5 overwritten, 0 removed" and, when values will be repaired, how many; Replace asks again with the number of items that will be removed; after the import the toast gives the counts and the data matches the file (items with the same id overwritten, groups with the same name merged, links to missing items dropped); the repaired values and dropped links are listed in the result (feature 3.10). The data before the import stays in the backup slot until the next import.

- [ ] While importing 1,000+ items the page stays usable and the result appears in a reasonable time.
- [ ] The open editor's unsaved text is saved before the file chooser opens.
- [ ] Everything in the dialogs is announced and can be used with the keyboard.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.9 Restore before import

**AC-57 / AC-64** — After an import, "Restore" in Settings → Data returns the data to its state before the import in one atomic write; the safe-mode restore button works with the real backup.
1. Automated: suite `Restore` (diff, atomic restore, new backup, other tabs, safe-mode path, the Data row), `node tools/safe-mode-check.mjs` (real Edge safe mode with the restore function) and the Phase 1 safe-mode suites.
2. By hand: import a backup with Replace; change a few items; open Settings → Data: "Data before the last import (date, time): N items in M groups. [Restore] [Delete]". Press Restore and read the question; confirm; check the data and press Restore again (reverse it). Open a second tab before restoring and watch it. Delete the backup. To try safe mode: damage the stored data on purpose in a test profile (see `tools/safe-mode-check.mjs`) and press "Restore from the last backup".

Expected: the question names the date and says how many items were added, changed and deleted since the import; the restore replaces the data in one step, keeps the current data as the new backup (so a second Restore reverses it), clears the undo history and shows a toast; other open tabs show the restored data and "Data was restored in another tab."; Delete asks first and removes the backup slot; the safe-mode screen offers Restore only while a backup exists and it brings the data back.

- [ ] The question and the toast are announced; Cancel has the focus in the question.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.10 Import result dialog

**AC-35 (result dialog part)** — Every repair is notified to the user.
1. Automated: suite `Import result` (every report code has a sentence; the dialog) and `node tools/editor-check.mjs` (real Edge: the dialog after an import with broken values; screenshot).
2. By hand: import a backup you edited (bad color, over-long title, `example.org` as a link, a link to an item that does not exist, a parent in another group), with Merge.

Expected: a dialog "Import finished" with "N new, N overwritten, N removed", the number of groups added or merged, and a list "N repairs and notes" in plain sentences that name the item and show the original text of a changed title, link or color; "Nothing needed to be repaired." for a clean file; [Restore] (same as in Settings → Data) and [Close]. The list can be scrolled with the keyboard. Phase 7 (feature 7.1) adds the collapsible report with Copy and Save.

- [ ] The dialog is announced when it opens and the list is readable by a screen reader.
- [ ] A very long report (hundreds of repairs) stays responsive and says how many more there are.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 7.1 Import report dialog

**AC-51 (report part)** — The report lists repairs, dropped links, detached items and merged groups, and can be copied or saved.
1. Automated: suite `Import result` (sections, text of the report, Copy and Save in the dialog).
2. By hand: import a backup you edited (bad color, long title, `example.org` as a link, a link to a missing item, a parent in another group, a group with the name of an existing one), with Merge, then with Replace.

Expected: sections Added, Overwritten, Repaired, Links dropped, Items detached, Groups merged (only the ones that have entries), each with its count; Added and Overwritten list item titles and start collapsed; the others start open. Changed titles, links and colors show their original text. [Copy report] puts the whole report on the clipboard and [Save as text file] downloads `mytodo-import-report-YYYY-MM-DD.txt`; both announce what happened. [Restore] still works.

- [ ] Each section can be opened and closed with the keyboard (Enter or Space on its heading) and a screen reader reads its name and count.
- [ ] The copied and the saved text is complete, also with hundreds of entries (the dialog itself lists the first 300 per section and says how many more).

| Last run | Result | Tester |
|---|---|---|
| | | |

## 7.2 Performance pass

**AC-41** — The section 21 targets are met on the 1,000-item fixture.
1. Run `node tools/measure-ui.mjs` (real app in headless Edge, throw-away profile, 1,000 items, median of 7 runs; writes `tools/measure-ui-result.json`).
2. By hand: load the 1,000-item fixture, open the application, click items, switch groups, type in the search box, drag an item.

Result of 2026-11-25 (Edge 158, headless): open application 287 ms (target 1000); select item 63 ms (100); change group 50 ms (200); search 150 ms (200); a drag start with 20 drag-over steps 18 ms; 60 rows in the DOM (2,706 nodes). All targets met. Selecting an item no longer rebuilds the rows (only the selection marks change).

Not re-measured in this pass (aborted at the owner's request): the storage write of the whole `todos` key. The Phase 1 figure still stands: about 400 ms per saved edit at 1,000 items, which is non-blocking (the UI thread stays free).

- [ ] Dragging an item over the list feels smooth (no visible stutter).
- [ ] Typing in the search box feels immediate; the first search after opening can take up to about 300 ms.

| Last run | Result | Tester |
|---|---|---|
| 2026-11-25 | UI targets met (tools/measure-ui.mjs) | Claude |

## 7.3 Accessibility verification

**AC-34, AC-53, AC-56, AC-62** — ARIA roles and managed focus; contrast of at least 4.5:1 in both themes; every list, tree, tile grid and the sidebar operable with the keys of plan section 5; save status, toasts, search counts and errors announced.
1. Automated: `node tools/a11y-check.mjs` (real app, 1,000-item fixture, light and dark theme). It checks the computed contrast of every visible text (4.5:1, 3:1 for large text), that every control has an accessible name, unique ids, valid `aria-labelledby` / `aria-controls` / `aria-describedby` targets, 80 Tab stops without a trap or a lost focus indicator, and that the Settings dialog keeps Tab inside and gives the focus back on Escape. Writes `tools/a11y-check-result.json`.
2. By hand, keyboard only (no mouse): go through every feature with the keys of section 5: header, sidebar, filter bar, table, tiles, nested tree, editor, related panel, preview, action menu, every dialog. Drag and drop is excluded.
3. By hand, with Narrator (Win+Ctrl+Enter) or NVDA: the live regions and the focus rules below.

Result of 2026-11-25 for step 1 (Edge 158, headless): light and dark theme, 435 controls, 1,010 texts: no contrast finding, no unnamed control, no broken reference; one finding fixed: the related panel used the same element id twice when an item was in two sections (a subitem of the open item's group); the ids now contain the section. Keyboard: 80 Tab stops, no trap, a visible focus indicator on each; Settings: no focus leak, Escape closes it, the focus returns to the gear button.

Steps 2 and 3 need a person: they are not done by the tool.

- [ ] Keyboard only: every list, tree, tile grid and the sidebar can be operated; there is no keyboard trap; the focus is always visible (also in Windows high-contrast mode).
- [ ] After a delete the focus is on the next item (or the previous one, or the list); after an undo on the restored item; after a dialog closes on the control that opened it; after a search it stays in the search box.
- [ ] Screen reader: "All changes saved" / "Saving…" / "Not saved", toasts, "N results", drag results, "Updated in another tab" are announced once, politely; failed writes and conflicts are announced as alerts.
- [ ] Item colors chosen by the user and group / virtual-view colors keep readable text (the text color follows the background).
- [ ] The dialogs and the preview are announced with their name when they open.

| Last run | Result | Tester |
|---|---|---|
| 2026-11-25 | Step 1 (tools/a11y-check.mjs): no findings after the fix; steps 2 and 3 pending | Claude |

## 7.4 Full functional test and offline run

**AC-30** — With the network disabled, the whole manual checklist passes.
**AC-70** — Every operation of Phases 2–6 is undoable, announced to screen readers and covered by an acceptance criterion.
**AC-73** — This file has a section for every `[manual]` criterion.
1. Automated: `node tools/offline-check.mjs` (static scan of the shipped code for network APIs and remote origins; the real app with the network disabled: start, 1,000 items, New TODO, reload, no request outside the extension, no failed load). `node tools/ac-coverage.mjs` (AC-73: every AC-01..AC-94 has a test tag; every automated one is named in a suite; every `[manual]` one is named in a section here with a results table). `node tools/run-tests.mjs` and `node extension/tests/run-node.mjs` (all suites).
2. By hand: turn Wi-Fi off (or unplug the cable), load the extension, and go through every other section of this file; mark each result. Then turn the network on and check that nothing changed.

Expected: every section passes with no network; no request leaves the extension.

AC-70 audit (2026-11-25): the transactions that do not create an undo entry are exactly the system operations — first start, integrity check, export, the pre-import backup and the import itself (the one operation the plan excludes), delete of the backup, recovery entries, settings, and undo / clear undo history. Every operation on items, groups and relationships goes through a transaction with an undo entry, and the sections "Undo for Phase 2 / 3 / 5 operations" (2.13, 3.13, 5.7) and the other undo sections above have their own tests. Whether each is announced to a screen reader is part of the manual screen-reader run in 7.3.

Result of 2026-11-25: `tools/offline-check.mjs`: 115 shipped files, no network API and no remote origin, manifest without host permissions; offline run: app started, item created and kept after a reload, 216 requests, none outside the extension, none failed. `tools/ac-coverage.mjs`: all 94 criteria are in the table with a tag and every automated criterion is named in a suite; the manual criteria AC-59 (packaging, 7.7) and AC-75 (store text, 7.6) get their sections with those features.

- [ ] The offline run by hand: every section of this file passes with the network off.
- [ ] `node tools/ac-coverage.mjs` reports no gap (after 7.6 and 7.7).

| Last run | Result | Tester |
|---|---|---|
| 2026-11-25 | Automated parts pass; the by-hand run of the whole checklist is pending | Claude |

## 7.5 Edge compatibility test

**AC-71** — The table in plan section 2.2 has a result for each check (re-run on the minimum and the current Edge).
1. On each Edge version: run `node tools/compat-check.mjs <path-to-msedge.exe>` and compare the table in plan section 2.2 with `tools/compat-check-result.json`.
2. On each Edge version: run the core flows: `node tools/persistence-check.mjs`, `conflict-check.mjs`, `editor-check.mjs`, `first-start-check.mjs`, `safe-mode-check.mjs`, `error-check.mjs` (all take the Edge path from `MSEDGE` or the default), and the test pages (`node tools/run-tests.mjs`).
3. By hand on each version: create, edit, undo, groups, import / export, two tabs; then reload the extension in `edge://extensions` with the app open in a tab (AC-87: the banner "My TODO List was updated").

Expected: every row of the table has a result and a date for both versions; every tool prints PASS only.

Result of 2026-11-25 on **Edge 158.0.4370.33** (the current Edge on the test machine): all six compatibility checks give the same result as on 2026-11-24 (Manifest V3, `navigator.locks`, `Intl.PluralRules`, `crypto.randomUUID`, `:focus-visible`, `prefers-color-scheme`; tab lookup without the `tabs` permission; `file:` link blocked by default; locks serialise; anchor download wrote the file; `onChanged` fires in the writing tab). The plan table has the new date. Core flows: persistence-check (data survives closing and reopening Edge, two tabs, four concurrent writes), conflict-check (all three conflict choices, delete in another tab, recovery entries), editor-check, first-start-check, safe-mode-check and error-check all pass; the test pages pass (155 / 541 / 12 / 87). Five of these tools asserted old Phase 1–2 screens (a single list, a status bar that read only "0 items") and were brought up to date with the Epic 4 screens; no application behaviour changed for that.

**Not done: the minimum Edge 110.** No Edge 110 is installed on the test machine and none was downloaded. The table row stays as "not run on a real Edge 110"; the APIs it depends on are documented as available in Chromium 99 or earlier. It is an open item for the owner: install Edge 110 (or a build as near to it as is available), run steps 1–3, and fill in the table.

Also not done by tool (it cannot be run headless): the extension-update banner (AC-87) on either version.

- [ ] Edge 110 (minimum): the six checks and the core flows pass; the plan table is updated with the version and date.
- [ ] Current Edge by hand: create, edit, undo, groups, import / export, two tabs.
- [ ] Reload the extension with the app open in a tab: the banner appears, editing is disabled, Reload this tab works (both versions).

| Last run | Result | Tester |
|---|---|---|
| 2026-11-25 | Edge 158: tools and test pages pass; Edge 110: not run; by-hand steps pending | Claude |

## 7.6 Store text and screenshots

**AC-75** — `tools/store-listing.md` exists and matches the manifest permissions.
1. Automated: `node tools/check-store-listing.mjs` (the permissions table lists exactly `storage` and `unlimitedStorage` with the agreed justifications; name, version and short description equal the manifest; every privacy sentence of the privacy page is in the listing; 3 to 5 screenshots are named and exist; the icons exist). `node tools/store-screenshots.mjs` makes the screenshots (1280 × 800) from the 1,000-item fixture.
2. By hand: read `tools/store-listing.md` next to `app/privacy.html` (Settings → About → Privacy) and `manifest.json`; look at each screenshot in `tools/store-screenshots/`.

Expected: the listing says nothing the extension does not do (no host permissions, no remote code, no data collection, unsaved text kept locally for up to 30 days); the screenshots show table, tiles, tree with the related-items panel, settings, light and dark theme.

Result of 2026-11-25: `check-store-listing.mjs` reports no mismatch; five screenshots made (`01-table-light`, `02-tiles-dark`, `03-tree-relationships`, `04-settings-light`, `05-table-dark`).

Open for the owner: the support contact and the privacy policy URL (store account fields); the screenshots show the synthetic fixture (lorem-ipsum text), so look at them and replace them if they are not what you want to show.

- [ ] The long description matches what the extension does in the build that is submitted.
- [ ] Support contact and privacy policy URL are filled in on the store page.
- [ ] The screenshots were looked at and accepted (or replaced).

| Last run | Result | Tester |
|---|---|---|
| 2026-11-25 | Automated check passes; owner items open | Claude |

## 7.7 Packaging

**AC-59** — The packaged zip contains only the `extension/` content without `tests/`, and the privacy statement is present.
**AC-29** — A scan of `extension/` finds only files written for this project, and `manifest.json` lists no remote origins.
1. Run `node tools/package.mjs`. It checks the manifest (semantic version, only `storage` and `unlimitedStorage`, no host permissions, no remote origin in the CSP), the files (only js / html / css / json / png / svg, no third-party or minified files, no network API or remote resource), the privacy page, the locale and the icons, and `tools/store-listing.md` (via `tools/check-store-listing.mjs`); then it writes `dist/my-todo-list-<version>.zip` and reads it back.
2. Unzip the file into an empty folder with a different tool (Explorer or `Expand-Archive`) and compare: no `tests/` folder, `manifest.json` at the root, `app/privacy.html` present, the files equal to those of `extension/`.
3. Load the unzipped folder with **Load unpacked** in `edge://extensions` and open the application.
4. Look through the file list of the zip: every file is one written for this project.

Expected: the build prints the file count and the SHA-256; building twice gives the same SHA-256; a folder with a `jquery-*.js` file, a network call or an unknown file type is refused and no zip is written.

Result of 2026-11-25: build OK — 120 files, 234,075 bytes zipped, sha256 `c1e935c4e4105b659e0d4b3032deba9cc847c7fe6fe8994d6b4058ae45d14bf3`; built twice with the same SHA-256. Unzipped with .NET `ZipFile` (not my reader): the same 120 files as `extension/` minus `tests/`, every file byte-identical, no `tests/`, privacy page present. A copy of the extension with `lib/jquery-3.js` (containing a `fetch` call) and `tool.exe` was refused and no zip was written. The unzipped package loaded in real Edge passes `first-start-check.mjs` (`EXT_DIR` set to the unzipped folder). AC-29: the static scan (`tools/offline-check.mjs` and the checks of `package.mjs`) finds no network API, no remote origin, no host permission and only our own file types; that the 106 scripts were written for this project cannot be proven by a tool — it rests on the repository history (`git log`) and on there being no `node_modules`, library or minified file.

- [ ] Step 4 by hand: skim the file list of the zip and confirm every file is ours.
- [ ] Load the package on the minimum Edge (see 7.5) as well.

| Last run | Result | Tester |
|---|---|---|
| 2026-11-25 | Build, read-back, independent unzip, refusal of bad input and Edge load pass; step 4 by hand pending | Claude |

## 0.1 Help, user guide and example lists (FEAT-0001)

**AC-96** — The help page opens in a new tab of the extension from the Help button in the header, from F1 and from Settings → About; F1 is in the shortcuts cheat sheet.
**AC-98** — Every statement of the guide is true for the shipped version: someone follows the guide once, step by step, and each step works as written.
(AC-95 and AC-97 are automated: suite `Help`.)
1. Automated: suite `Help` (Node and the Edge test pages): the example lists are valid data and pass the import check without repairs, adding is one undo step that only adds, the launcher (F1 with and without modifier keys, the button), the Markdown / HTML guide / help page have the same headings and anchors and are exactly what `node tools/build-docs.mjs` makes (`--check` to verify), nothing from the internet and no inline script; `node tools/help-check.mjs` (real Edge: button and F1 open the help page, Add writes the example, the application tab shows it, one Undo removes it, adding twice gives "(2)"); `A11Y_PAGE=app/help.html node tools/a11y-check.mjs` (contrast in both themes, names, ids, headings, landmarks, Tab order).
2. By hand, AC-96: press the **?** button in the header; press F1 in the application (also while the cursor is in the title field); open Settings → About → "Open the help and the user guide"; look for F1 in the shortcuts list.
3. By hand, AC-98: open `docs/USERGUIDE.md` (or the help page) and do what it says, from "Open the application" to "When something goes wrong", on a profile with the 1,000-item fixture and on a new profile. At every step compare the button names and the messages with the text.
4. By hand, examples: on the help page add each of the five example lists; look at each in the application (sidebar group named "Example – …", items, subitems, links, colors, states); add one twice; press Undo; delete an example group.

Expected: the help page opens in a new tab each time and does not change the application tab; it has a contents list with working links, readable text in light and dark and with the Theme setting of the application, and works with the keyboard and a screen reader (headings, landmarks, the contents as navigation, the example buttons named "Add this example to my TODOs: <name>", the result announced); Add only adds (your items, groups and settings stay exactly as they were) and says "Added “Example – …” with N items. Open My TODO List to see it; Undo there takes it back."; the application shows the new group at once, also in a second tab; one Undo removes the whole example; the same example twice gives a second group named "… (2)"; before the application has ever been started the help page says "Open My TODO List once first, so that your data exists, and then add the example." and writes nothing; every step of the guide works as written (no wrong button name, no missing step).

Result of 2026-11-26 (Edge 158, headless): the Node and Edge suites pass; `help-check.mjs` passes all 11 checks; the help page audit finds nothing (771 texts, 49 headings, no skipped level). Every message of the application that the guide quotes exists word for word in `messages.json` (checked by script). The by-hand walkthrough of the guide (AC-98) has not been done.

- [ ] AC-98: the whole guide was followed by hand on a new profile and on the fixture; wrong or missing steps were fixed in `docs/USERGUIDE.md` and `node tools/build-docs.mjs` was run again.
- [ ] A screen reader reads the help page (headings, contents, tables of shortcuts, example buttons, the "Added …" result).
- [ ] The five examples were looked at in the application and are useful to a new user.
- [ ] After any change of the application's texts or behavior: `node tools/build-docs.mjs --check` and the guide are still right.

| Last run | Result | Tester |
|---|---|---|
| 2026-11-26 | Automated parts pass; the by-hand walkthrough is pending | Claude |

## 3.11 Export reminder

**AC-68** — The last-exported date turns amber after 30 days or 50 changes; clicking it exports; the reminder can be switched off.
1. Automated: suite `Export reminder` (the rule, the status bar control, the Settings switch) and `node tools/editor-check.mjs` (real Edge: the date after an export).
2. By hand: look at the right end of the status bar before and after an export. Make 50 changes (create or edit items) after an export and look again; click it. To see the 30-day case set the clock of a test profile forward or edit `meta.lastExportedAt` in storage. Switch "Remind me to export a backup" off in Settings → Data.

Expected: "Not exported yet" or "Last export: <date>" as a button; after 30 days or 50 changes it reads "⚠ Backup due · Last export: <date>" on an amber background with a tooltip that says why; clicking it exports at once (the toast "Backup saved: …") and the warning goes away; with the switch off the warning never appears, but the date stays and the click still exports. Other tabs update through the live sync.

- [ ] The warning is recognizable without color (the words and the ⚠ marker) and readable in light and dark themes.
- [ ] A screen reader reads the date and the reason in the button's name.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.12 About, diagnostics, shortcuts cheat sheet, privacy page

**AC-89** — Settings → About shows the version, counts and size; "Copy diagnostics" copies text that contains no titles, comments or URLs.
1. Automated: suite `About` (platform checks, diagnostics text, shortcut rows, the privacy page and the manifest promises as static checks; the sections with secrets in the data) and `node tools/editor-check.mjs` (real Edge: About values, the privacy page in a tab).
2. By hand: Settings → About: read the version and counts, open the privacy statement, press "Copy diagnostics" and paste it into a text editor. Scroll to "Keyboard shortcuts" and try a few of the keys.

Expected: version, number of items and groups and an approximate size of the stored data; the privacy page opens in a new tab inside the extension and says that no data leaves the device, nothing is collected, unsaved text is kept locally for up to 30 days, the extension has no access to websites and loads no code from the internet; the pasted diagnostics contain the version, the Edge version, the counts, the size, the date of the last export, the platform checks and the last errors — and no titles, comments, links or group names. The shortcuts listed all work as described.

- [ ] The privacy page and the cheat sheet read well in light and dark themes and with a screen reader (keys are marked as keys).
- [ ] After features of Phases 4 to 6 add keys (table, tiles, action menu, navigation), `core/shortcuts.js` lists them too.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 3.13 Undo for Phase 3 operations

**AC-42 (Phase 3 part)** — Every basic operation except import can be undone: create, rename, recolor, reorder and delete groups (delete restores the group and moves its items back), and moving items between groups.
**AC-70 (Phase 3 part)** — Every operation is undoable, announced to screen readers, and covered by an acceptance criterion.
1. Automated: suite `Phase 3 undo` (an operation matrix of 11 group and move operations, refusals add no step, not-undoable-by-design items, in-order undo across operations, and the screens that follow an undo) plus all earlier suites.
2. By hand: create, rename, recolor, move and delete groups (also the group that is the default group), move items between groups, then press Undo (button, the arrow menu, Ctrl+Z outside text fields, the toast).

Expected: the Undo tooltip names each action ("Undo: Delete group “Home”"); the sidebar, the editor's Group field and the Settings group list follow every undo; a deleted group returns with its items at their old places; settings changes, export, recovery entries and the backup slot are not undoable (settings have Reset buttons; an import clears the undo history and says so in the result dialog).

**AC-70 review of Phase 3** (undoable = one undo step; announced = text for screen readers; test = automated criterion; texts = in `messages.json`):

| Feature | Undoable | Announced | Criterion and test | Texts | Checklist |
|---|---|---|---|---|---|
| 3.1 GroupManager | yes, one step each: create, rename, recolor, move, delete (with items) | "Group “…” added", "Renamed to “…”", "Moved “…” up/down", "Color of “…” changed", the delete toast | AC-13, 14, 32, 44, 76 | yes | 3.1 |
| 3.2 Sidebar | uses 3.1; collapsing is layout state (not data) | tree with names and counts; actions announced | AC-16 (manual) | yes | 3.2 |
| 3.3 Move to group | yes, "Move “…” to “…”" | "Moved N items to “…”" and the toast with Undo | AC-17, 47, 77 | yes | 3.3 |
| 3.4 Colors, virtual views | group color yes; view names/colors are settings (Reset instead) | "Color of “…” changed", "Renamed to …" | AC-15, 43 | yes | 3.4 |
| 3.5 Settings dialog | no, by design (Reset to default / Reset all) | "Setting saved.", "… was reset to its default." | AC-52 | yes | 3.5 |
| 3.6 Theme override | no, by design (a setting) | the page changes; the select announces the change | AC-53 | yes | 3.6 |
| 3.7 Export | no (writes no data); records the date only | "Backup saved: …" | AC-27, 63 | yes | 3.7 |
| 3.8 Import | no, by design: backup + Restore instead; clears the history | "Importing…", the counts, the result dialog | AC-28, 35, 36, 37 | yes | 3.8 |
| 3.9 Restore | no, by design: reversible once through the new backup | the question and "Restored the data from before the import …" | AC-57, 64 | yes | 3.9 |
| 3.10 Result dialog | n/a (display) | modal dialog announced | AC-35 (manual) | yes | 3.10 |
| 3.11 Export reminder | n/a (display) | button name says date and reason | AC-68 (manual) | yes | 3.11 |
| 3.12 About, shortcuts, privacy | n/a (display) | "Diagnostics copied …" | AC-89 | yes | 3.12 |

- [ ] Every row above was tried by hand with a screen reader.
- [ ] After a group deletion that moved the default group, the Settings default group shows a group that exists (the setting itself is not undone).

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.1 Table view

**AC-18** — The table shows color, title, priority, state, modified and links, and sorts by each sortable column.
1. Automated: suite `Table` (sorting rules, rows, view layout, the table component: roles, header sort with aria-sort, sort control, resize, Columns menu, ellipsis) and `node tools/editor-check.mjs` (real Edge: the table in the running app).
2. By hand: create a handful of items with different titles (including accented ones and one with 1,000+ characters), priorities, states and colors. Click each column header twice; use the "Sort by" control (including Date created and Manual order); drag a column border and use the arrow keys on it; open "Columns" (and right-click the header), hide and show columns, "Reset this view's layout"; open All Items and Done.

Expected: columns color, title, priority, state, modified (browser locale), links (count); the sorted header shows ▲/▼ and is announced as ascending/descending; titles sort ignoring case and accents and in natural order (2 before 10); manual order is the default of a group, All Items/Opened/New/Done start with the newest change first and add a Group column; long titles end with an ellipsis and show the full text as a tooltip; widths and hidden columns are remembered per view after a reload; the title column cannot be hidden.

- [ ] A screen reader announces the table as a grid with its row count, column headers with their sort state, and each row.
- [ ] Dragging a column border works with the mouse and with the arrow keys on the border; the table scrolls sideways instead of breaking when it is narrow.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.2 Tile view

**AC-19** — Tiles show title, priority, state, a comment excerpt and the link and subitem counts, in the item color.
1. Automated: suite `Tiles` (excerpt, card content, counts, group label, listbox ARIA, two-dimensional keys, mode switch per view, size slider, focus after delete). The real-Edge tile step in `tools/editor-check.mjs` is written but has not been run.
2. By hand: switch a group to "Tiles" ("View as"); use items with comments, colors, links and subitems; arrow keys, Home/End, Enter; click a "N subitems, M done" count; in All Items click a group label; change the size with the slider and in Settings; switch another group to Tiles and back.

Expected: cards show the title (two lines), priority and state, up to three lines of comments, link count and "3 subitems, 1 done" (direct children), item color with black or white text; the count opens the list with that parent expanded; the group label switches group and selects the item; the slider shows only in tile mode; each view remembers its mode.

- [ ] A screen reader announces a list box of options and follows the active tile.
- [ ] Usable from 900 px with small, medium and large cards.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.3 Nested tree

**AC-84** — Counting rules: tiles and preview count direct children, the status bar counts subitems at every level, "Has subitems" means a direct child.
1. Automated: suites `Table` (counting rules, tree rows, expand/collapse, Right/Left keys) and `Tiles` (subitem count). The status bar, preview and filter parts are tested with 4.4, 4.5 and 4.8.
2. By hand: make a parent with two children, one of them with a child; expand and collapse with the toggle and with Right/Left; sort by title; switch to All Items; reload the tab.

Expected: children sit under their parent and sort among siblings; expanded state is kept per view after a reload; Right expands, Right again enters the first child, Left on a child goes to the parent, Left on an open parent collapses it; a tile shows "2 subitems" (not 3).

- [ ] A screen reader announces expanded/collapsed and the level of each row.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.4 Filters and search

**AC-46** — Search is accent-insensitive; the prefix checkbox switches between start of field and start of word; panel find controls search only their panel.
1. Automated: suite `Search` (search manager: accents, prefix modes, fields, candidates, index refresh, 1,000 items under 200 ms; filters; the filters-then-search pipeline incl. tree rows; find bar, banner, announcements). The related-items panel does not exist yet (Epic 5): its find control will reuse `SearchManager.search(query, { candidates })`.
2. By hand: type in the header search field; try "cafe" for "Café"; switch "Start of field" on and off; open State/Priority/Group/Color menus and the two switches; search with the scope "All groups" while a group is selected and use "Back to <group>"; search for text that only a subitem contains.

Expected: results follow while typing; accents and case are ignored; "milk" finds "Buy milk" only with start-of-word; filters narrow first and the search works on that result; a matching subitem shows under its greyed parent, which opens during the search; with filters only the closed parent shows "1 match inside"; the banner shows "Showing results from all groups for “text”." with a way back and the selected group never changes; Escape in the field clears it; the number of results is announced.

- [ ] A screen reader announces "N results" / "No results" a moment after typing stops, and the filter buttons' state and menus.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.5 Preview and left-click

**AC-20** — Left-clicking an item opens it in the editor and shows the other items of its group in the panel.
**AC-21** — Right-clicking opens the preview near the item, keeps the selection, and closes with Escape or [X].
**AC-80** — Preview and editor show the breadcrumb, group, state, Done date and the subitem list with counts.
1. Automated: suite `Preview` (breadcrumb rules, preview content and text safety, URL limit, subitem/link lists, close paths and focus return, placement inside the window, table and tile triggers). Not covered: the related-items panel of AC-20 (Epic 5) and the breadcrumb in the editor (feature 4.10).
2. By hand: left-click an item; right-click another one (table and tiles); press Space on a focused row; try an item with a long comment, 12 URLs, links and subitems (one Done); a Done item; right-click near the window edges; Shift+right-click (reserved for the action menu, 4.6); press Escape, [X], Close; click an item inside the preview; Edit and Duplicate.

Expected: left-click selects and opens the editor (the panel part waits for Epic 5); right-click shows a floating box near the pointer, the selection and the editor stay as they were; the box shows "Group › Parent › Item", state with icon, "Done" with date only for Done items, comments that scroll, URLs as links (first 5, "Show all (12)"), linked items and "3 subitems, 1 done" with state icons; it stays fully inside the window, closes with Escape or [X], and the focus returns to the item.

- [ ] A screen reader announces the preview as a dialog named after the item, reads the lists with state words, and the focus returns to the row after closing.
- [ ] Links open in a new tab; the page behind the preview stays usable.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.6 Action menu

**AC-45** — Shift + right-click on an item opens the action menu, including Move Up and Move Down.
**AC-55** — The action menu opens with Shift+right-click, the "⋯" button and the Menu key / Shift+F10.
1. Automated: suite `ActionMenu` (sibling reordering rules and undo, the menu in table and tiles, the three ways to open it, entries and their flows, state and group sub-menus, reorder rules).
2. By hand: in a group with manual order Shift+right-click an item, hover a row to see "⋯", focus a row and press the Menu key and Shift+F10; use every entry; try Move up/down on the first/last item and on a subitem; choose a sort column and open the menu again; search and open it; open the menu in All Items; press Escape.

Expected: entries Edit, Duplicate, Duplicate…, Change state…, Move to group…, Move up, Move down, Delete; Move up/down only reorder among siblings and can be undone; in All Items/Opened/New/Done they are not offered; with a sort column or search they are shown disabled with the tooltip "Switch the sort to Manual order to reorder" and an enabled "Use manual order" entry; a subitem's "Move to group…" is disabled with the reason; Escape closes the menu and the focus returns to the item; a plain right-click still opens the preview.

- [ ] A screen reader announces a menu with its items, the disabled reasons, and "Moved up" / "Moved down".
- [ ] The "⋯" button appears on hover and on keyboard focus of a row or tile.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.7 View preferences

**AC-78** — Expanding a node or resizing a column in one tab does not change another open tab; `uiState` entries of deleted groups and items are dropped on load.
1. Automated: suite `ViewPrefs` (two tabs, per-view layouts and reset, defaults, new group, pruning after deletes, panel widths and separators) plus the storage tests of 1.9 (`settings-manager.test.js`).
2. By hand: in two tabs open the same group; switch one to Tiles, expand a parent, resize a column and the editor/sidebar panels; reload both; delete a group that had a layout and an item that was expanded; reopen the page.

Expected: the other tab keeps its layout until it is reloaded; each view remembers its mode, sort, expanded parents and column widths; "Reset this view's layout" resets that view only; a new group starts in manual order; panel widths and the collapsed sidebar come back after a reload; nothing of deleted groups/items stays in storage.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.8 Empty states, minimum layout, status bar

**AC-54** — Each empty state in section 5 shows its message and action; below 900 px the panels collapse as described.
1. Automated: suite `EmptyStates` (counting rules, the three empty states and their buttons, the status bar texts incl. renamed view names, the layout at 1200, 850 and 700 px in a frame with the real style sheets).
2. By hand: open an empty group; type text that matches nothing; set a filter that matches nothing; select nothing and look at the editor area; resize the window to 1200, 850 and 700 px; drag the separators with the mouse; watch the status bar while searching, switching to Done and to All Items; rename the Opened view in Settings.

Expected: "No items yet…" with [+ New TODO] (starts a new item); "No results for “text”." with [Clear search]; "Nothing matches the filters." with [Clear filters]; the editor area says "Select an item to edit it."; below 900 px the related-items panel is gone, below about 760 px the sidebar is the narrow strip (☰ shows names again via the toggle only when wide); the status bar shows "42 items (8 subitems)", "Showing 12 of 42 items" while a find is active, and "12 Opened | 25 New | 5 Done" (with your names) only in a group or All Items; the last-export date stays on the right.

- [ ] A screen reader reads the empty-state message and its button, and the result count after a search.
- [ ] No horizontal scrolling at 900 px and wider.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.9 Keyboard navigation

**AC-56** — Every list, tree, tile grid and the sidebar can be operated with the keys in section 5, and focus returns to the opening item after a dialog or preview closes.
1. Automated: suite `Keyboard` (order of the areas, no positive tab index, one tab stop per list/grid/tree, ARIA patterns for treegrid, listbox, sidebar, preview, menu, Delete on item/tile/group, F2, Escape with focus return, subitem keys, cheat sheet).
2. By hand, with the mouse unplugged: Tab through header (search, New TODO, Undo, Settings), sidebar, workspace (toolbar, filters, list), editor; in each list use Up/Down, Home/End, Right/Left on a parent and a subitem, Enter, Space, Shift+F10 and Menu, Delete (answer the dialog); in tiles all four arrows; in the sidebar F2 and Delete; open a dialog, the preview and the menu and close each with Escape; check Ctrl+Z (not while typing), Ctrl+S in the editor; open Settings → About → Keyboard shortcuts.

Expected: one Tab stop per area list; every key above works; Delete and F2 always ask or edit visibly, never act silently; after Escape the focus is on the item that opened the preview, menu or dialog; the cheat sheet lists all keys. Open: Alt+Left / Alt+Right (4.10) and the item picker keys (Epic 5).

- [ ] A screen reader announces row level and expanded state, tile selection and menu items while moving with the keys.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 4.10 Open and reload, breadcrumb, Back/Forward

**AC-83** — After a reload or a bookmark the last view and item are shown; unknown ids in the address are ignored; the browser Back button works for followed links.
**AC-85** — A 10-level path and a 1,024-character title are shown cut with an ellipsis and a full tooltip, without breaking the layout.
**AC-79** — Back, Forward and Alt+Left / Alt+Right walk the visited items; deleted items are skipped.
1. Automated: suite `Navigation` (hash parsing and hostile values, resolving against the data, visit history rules, breadcrumb collapse, the address with a fake window: replace vs push, restore from address / last visit / nothing, Back/Forward buttons and keys, the breadcrumb component, layout of a 10-level path and a 1,024-character title with the real style sheets).
2. By hand: open an item in a group, reload (F5); copy the address into a new tab; edit the address to an unknown id; delete the last opened item and reload; open an item from a link (preview list, breadcrumb, "open parent") and press the browser's Back button; open several items, use ‹ › and Alt+Left / Alt+Right, delete one in between; build a 10-level subitem chain and a 1,024-character title and look at the preview, the editor, the lists and the tiles.

Expected: the same view and item come back after a reload and from a bookmark; a bad address changes nothing (the last or default view opens); ordinary clicks do not fill the browser's history, followed links do; Back/Forward visit the last 50 items and skip deleted ones; a deep path shows "Group › … › Parent › Item" with the full path in the tooltip and the hidden levels in the "…" menu; long titles end with an ellipsis and a tooltip in lists, tiles and the breadcrumb.

Open: the editor's title field is a single-line input (the full text is reachable by scrolling it), so "wrap in the editor" is not done.

- [ ] A screen reader announces the breadcrumb as "Location", the current part as current, and "Back to the previous item".

| Last run | Result | Tester |
|---|---|---|
| | | |

## 5.1 Parent-child operations

**AC-11** — Creating or attaching a subitem sets `parentId`, keeps the group, and shows the child in the tree and in the related-items panel.
**AC-12** — Setting an item as its own parent, or under any of its descendants, is rejected with a message, from the editor and from drag and drop.
**AC-40** — A hierarchy deeper than 10 levels is rejected from the editor, drag and drop, duplication and import.
1. Automated: suite `RelationshipManager` (set parent, attach, reparent, detach, create subitem, every refusal with its message and nothing written, depth counting the moved subtree, duplication and import repair, undo of each operation). The editor, picker, panel and drag and drop (features 5.3 to 5.5, 6.x) call this manager; their manual sections follow with them.
2. By hand (after 5.3): in the editor use "+ Create Subitem" and "+ Attach Existing TODO"; try to attach an item in another group, a parent under its own child, and an 11th level; Undo after each.

Expected: refusals show the sentence of the reason ("A parent and its subitems must be in the same group.", "The hierarchy can be at most 10 levels deep.", …) and change nothing; every success is one step in the Undo list.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 5.2 Links between items

**AC-09** — Linking A to B adds each id to the other's `linkedItemIds`, updates both `modifiedAt`, and both editors show the link.
**AC-10** — Removing the link removes both ids and updates both `modifiedAt`.
1. Automated: suite `RelationshipManager` (link and unlink on both sides, modifiedAt of both, refusals "cannot link to itself" and "already linked", links across groups, scrub on delete and its undo, one undo step with a label). The editor part ("both editors show the link") comes with 5.3.
2. By hand (after 5.3): link two items in different groups from one editor, open the other one; remove the link from the other side; Undo; delete a linked item and check the other item.

Expected: both editors list the link; removing it from either side removes it from both; undo restores both sides; the Undo menu names the step "Link “A” and “B”".

| Last run | Result | Tester |
|---|---|---|
| | | |

## 5.4 Item picker

**AC-81** — The picker lists at most 50 results, shows disallowed items disabled with a reason, and works with the keyboard only.
1. Automated: suite `ItemPicker` (list rules and the limit of 50, reasons per mode, search with accents, keyboard, ARIA combobox, the delete-parent dialog's move target).
2. By hand: open the delete-parent dialog on an item with subitems and choose "Move subitems"; later (5.3) use Add Link, Attach Existing TODO and the Parent field with 60+ items: type to narrow, use only the keyboard (Down opens, Up/Down, Enter, Escape), try an item in another group, an ancestor, an already linked item.

Expected: at most 50 rows and the hint "Keep typing to narrow the list"; items that cannot be chosen stay in the list with the reason text ("Itself", "Already linked", "In another group", "Would make a loop", "Too deep (10 levels)", "Already a subitem", "Already the parent"); Enter on one announces the reason and chooses nothing; Escape closes the list and keeps the focus in the field; the popup stays inside the editor.

- [ ] A screen reader announces the combobox, its expanded state, the active option with its reason, and the number of results.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 5.3 Editor sections: Subitems, Parent, Linked items

**AC-11** — Subitems, Parent and Linked items sections work from the editor.
**AC-09 (editor part)** — Both editors show a link.
1. Automated: suite `EditorRelations` (sections, counts and state icons, create / attach / detach subitem, set / change / detach parent, add / remove link, both editors updated, refusals announced assertively, follow undo).
2. By hand: open an item and use "+ Create Subitem", "+ Attach Existing TODO", "+ Set Parent" / "Change parent", "Detach", "+ Add Link"; click titles to open the related items; try an item in another group, an 11th level, a link to itself; press Undo after each step; use only the keyboard (Tab, Enter, Escape).

Expected: lists with state icons and "3 subitems, 1 done"; the group name next to each link; every change is announced and is one Undo step; refusals show the reason under the sections; Escape hides the open picker or form and the focus returns to its button; clicking a related item opens it (and its group).

- [ ] A screen reader announces each change ("Subitem “X” created", "Linked to “Y”", "Link to “Y” removed") and each refusal.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 5.5 Related-items panel

**AC-22** — The panel behaves as described in section 10 and AC-94, and selecting an item replaces the editor content without changing the active group.
**AC-94** — The panel shows the Subitems, Linked items and Items-in-group sections with counts; each can be collapsed.
1. Automated: suite `RelatedItems` (sections and counts, collapse and its storage, choosing an item without changing the group, the group-only find field, deleted items, keyboard and ARIA).
2. By hand: open an item with subitems and links; collapse and expand each section and reload; click a linked item in another group, then check the active group in the sidebar; type in "Find in <group>" (only the group's items match); delete an item in another tab and watch the panel; use Up/Down/Home/End/Enter, Space (preview) and Shift+F10 on a row; shrink the window below 900 px (the panel collapses).

Expected: counts in the headers, the open item highlighted in the group section, linked items show their group names, selecting replaces the editor and leaves the sidebar selection alone, each section scrolls on its own, one Tab stop for the whole panel.

- [ ] A screen reader announces three list boxes with their headings, the selected row, and the number of find results.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 5.6 Link following and view revalidation

**AC-79** — Following a link, parent or subitem opens the item and its group; deleted items are skipped in the history.
1. Automated: suite `Revalidation` (following across groups with the toast, a filter that hides the target, history skipping deleted items, two tabs: deleted active group, deleted selected item, a deleted group in the filter, a group deleted in this tab).
2. By hand (two tabs of the extension): click a link, the parent and a subitem in the editor (also in another group), then Back; set a filter, then follow a link to an item the filter hides; in tab 2 delete the group that tab 1 shows; delete the item that tab 1 has open; move the open item to another group in tab 2; make a change in tab 2 and watch the Undo toast of tab 1.

Expected: the item opens and the sidebar shows its group with the toast "Showing “<group>”"; a hiding filter is cleared with a note; tab 1 switches to the default group with "“<group>” was deleted in another tab", clears the selection ("Select an item to edit it"), removes the deleted group from the filter with a note, keeps a moved item selected and shows its new group in the panel; an old Undo toast closes; "Updated in another tab" is announced.

- [ ] A screen reader announces "Showing “<group>”", the cleared filter and the deleted-group messages.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 5.7 Undo for Phase 5 operations

**AC-42 (Phase 5 part)** — Every basic operation except import can be undone.
1. Automated: suite `Phase 5 undo` (nine operations: create subitem, attach, set parent, reparent, detach, add and remove link, move up/down, delete a parent with its subitems moved; exact restore of both sides, labels in the history, refusals leave no entry, several steps in reverse order, the toast of the editor sections).
2. By hand: perform each of those operations from the editor (and the action menu for Move up/down); after each press the toast's Undo, then use the header's Undo menu for a series of steps and Ctrl+Z outside text fields; try an old toast after a newer change.

Expected: every step is named in the Undo menu ("Link “A” and “B”", "Attach “X” as subitem", …); Undo restores parents, links, order and dates on every item involved; an old toast closes when a newer step exists; "Undone: …" is announced.

- [ ] A screen reader announces both the change and its undo.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 6.1 Drag-and-drop base

**AC-12 (drag and drop part)** — Cycle attempts are rejected with a message from drag and drop; no data changes.
1. Automated: suites `DropRules` (what each drop would do and every refusal, in Node) and `DragDrop` (the wrapper: semi-transparent source, highlighted valid targets, prohibited cursor and reason, a refused drop announced, outside drags ignored, zones). The managers behind the drops are tested in `RelationshipManager`.
2. By hand (mouse): drag an item over the sidebar, other items, the editor sections and the panel rows (the targets follow in 6.2 to 6.6); watch the dragged row, the highlight, the cursor and the small hint near the pointer; press Escape during a drag; drag a file or text from another window onto the page.

Expected: the dragged item is semi-transparent; a valid target is outlined and the hint names the operation; an invalid one shows the prohibited cursor and the reason; Escape cancels without changing anything; files and text from outside are ignored. There is no keyboard way to drag: everything is also in the editor and the action menu.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 6.2 Drop on a group

**AC-23** — Dragging an item onto a sidebar group moves it with its subtree; a subitem alone is refused with a message.
1. Automated: suite `DropGroup` (real sidebar, table, move flow and managers: move with the subtree, toast with Show in group and Undo, a lone subitem refused, virtual views / the item's own group / the collapsed strip refused with their reasons).
2. By hand: drag an item with subitems onto another group; press "Show in group" and "Undo" in the toast; drag a subitem onto a group; drag onto All Items / Opened / New / Done, onto the item's own group, and (with the sidebar collapsed, and in a narrow window) onto the strip.

Expected: the hint says "Move “X” to “Group”"; the moved item and all its subitems appear at the end of the target group in their previous order; one Undo brings them back; a subitem is refused with "Detach it first"; virtual views and the strip show the prohibited cursor with "Drop on a group to move the item".

- [ ] A screen reader announces the result of the move and, for a refused drop, the reason.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 6.3 Drop menu on items and panel rows

**AC-24** — Dropping on the middle of an item and choosing Link item creates the link on both sides.
**AC-25** — Dropping on the middle and choosing Make subitem sets the parent; cycles, other groups and depth above 10 are refused with the reason.
1. Automated: suite `DropMenu` (the hint, the menu at the drop point, Link item and Make subitem with Undo, reparenting, disabled choices with the reason for a cycle / another group / depth 10, the panel rows, Cancel / Escape, a drop on itself) and `DropRules` / `RelationshipManager` for the rules and operations.
2. By hand: drag an item onto the middle of another one and choose each entry; do the same onto a row of the right-hand panel; try an item onto its own subitem, onto an item of another group (a panel row), onto an item at the 10th level, onto itself; press Undo.

Expected: the hint reads "Drop “A” on “B”: make a subitem or link"; the menu offers "Make “A” a subitem of “B”", "Link “A” and “B”" and "Cancel"; unavailable choices are disabled with the reason; each choice is one Undo step and is announced.

- [ ] A screen reader announces the result ("Linked to “B”", "“A” is now a subitem") or the refusal reason.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 6.4 Editor drop zones

**AC-25 (editor part)** — Dropping on the Subitems zone sets the parent; refusals show the reason.
1. Automated: suite `DropEditor` (Subitems zone: immediate subitem with Undo and no menu; Linked items zone: link on both sides, also across groups; refusals for a cycle, the item itself, another group, already a subitem, already linked, 10 levels).
2. By hand: open an item, drag another one from the list onto the "Subitems" section and onto the "Linked items" section; try an ancestor, an item of another group, an already linked item, an item at the 10th level.

Expected: the section is highlighted and the hint reads "Make “X” a subitem of “Y”" or "Link “X” and “Y”"; the drop acts at once and is one Undo step; a refusal shows the prohibited cursor and the reason, and changes nothing.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 6.5 Reorder items by dragging

**AC-92** — Dropping in the children area of an expanded parent reorders and reparents at once; dropping on an item shows the menu.
1. Automated: suites `DropReorder` (edges with the insertion line, the children area, the menu on the item itself, no order without manual sort / search / filter / virtual view, refusals), `RelationshipManager` (midpoint positions, renumbering with step 1024 that keeps modifiedAt of the renumbered items, reorder + reparent at once, one undo step) and `DropRules`.
2. By hand: in a group with Manual order drag an item to the top and bottom edge of others (blue line), to the lower edge of an expanded parent and to the edge of one of its subitems, onto the middle of an item; repeat with a sort column active, during a search, with a filter and in All Items; drag many times between the same two items until the order is renumbered; Undo.

Expected: an edge drop reorders (no menu) and an expanded parent's lower edge makes the item its first child; the middle of an item always shows the menu; without a manual order the edges behave like the middle; renumbering is invisible and keeps the dates of the other items; one Undo per reorder.

- [ ] A screen reader announces "“X” moved" or the refusal reason.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 6.6 Reorder groups by dragging

**AC-23 (groups)** — Groups can be reordered by dragging in the sidebar.
1. Automated: suite `DropGroupOrder` (`GroupManager.reorder`: midpoint position, only the group is written, end / start, nothing for the same place, renumbering with step 1024, one undo step; in Edge the sidebar drags with the upper / lower half, virtual views not draggable and not targets).
2. By hand: drag a group onto the upper half and the lower half of another group; try All Items / Opened / New / Done as source and as target; drop a group on its own place; Undo; compare with Move Up / Move Down from the group menu.

Expected: a line shows where the group will go; the new order is kept after a reload; virtual views cannot be dragged and are refused as targets; one Undo per move; "Group “X” moved" is announced.

| Last run | Result | Tester |
|---|---|---|
| | | |

## 6.7 Invalid-drop reasons

**AC-12 (reasons)** — Drops that would create a cycle show the reason and change nothing.
**AC-25 (reasons)** — Refusals for other groups and depth above 10 show the reason.
1. Automated: suites `DropReasons` (all refusals of the feature each have their own sentence, every code of the relationship rules has one, every key is in messages.json), `DragDrop` (the prohibited cursor, the hint, the polite announcement) and the refusal tests of `DropGroup`, `DropMenu`, `DropEditor` and `DropReorder`.
2. By hand: try each refusal with the mouse - an item onto its own subitem, onto an item of another group, onto the 10th level, onto an already linked item, a subitem onto another group, onto a virtual view and onto the collapsed strip, a reorder in a view without manual order; end a drag over an invalid target without dropping.

Expected: the prohibited cursor and a short sentence near the pointer; nothing changes; the sentence is read out politely when the drop is refused or the drag ends over an invalid target.

- [ ] A screen reader announces the reason of every refusal once.

| Last run | Result | Tester |
|---|---|---|
| | | |

## Overview groups (FEAT-0076)

Use a throw-away profile with data of your own making.

| # | Check | Result |
|---|---|---|
| 1 | A group's menu -> Group properties: "Is Overview" is unchecked by default; it is refused for a group with TODOs and for the only normal group | |
| 2 | An overview has its icon and a count in the sidebar; "+ New TODO" is off while it is shown | |
| 3 | Editor -> Insert KEY block: only overview groups are listed; without one OK is off; the block is added at the end of the comment | |
| 4 | The overview shows header and text, oldest first, a matching child inside its parent; `<b>` in a comment stays text | |
| 5 | A click on a header opens the TODO in its own group, also a subitem under a collapsed parent | |
| 6 | Renaming an overview (F2 or menu) opens the dialog with the warning | |
| 7 | An overview is not offered by Move to group, the editor's Group field, the group filter or the default group setting; dropping a TODO on it is refused with a reason | |
| 8 | Deleting an overview asks once, changes no TODO and can be undone | |
| 9 | A second tab follows changes of blocks and of "Is Overview" | |
| 10 | Dark theme and a narrow window: the blocks stay readable | |
