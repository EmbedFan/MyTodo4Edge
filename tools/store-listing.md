# Store listing — My TODO List (Microsoft Edge Add-ons)

Development-only text for the Edge Add-ons submission (feature 7.6, AC-75). It is not shipped in the extension.
`node tools/check-store-listing.mjs` checks that the permissions and the privacy statement below match `extension/manifest.json`
and `extension/_locales/en/messages.json`. Fields marked **OWNER** can only be filled in by the owner of the store account.

## Basics

| Field | Value |
|---|---|
| Name | My TODO List |
| Version | 1.0.0 |
| Category | Productivity |
| Language | English |
| Short description (manifest `description`) | Local-first TODO manager with groups, subitems and links. |
| Minimum browser | Microsoft Edge 110 (`minimum_chrome_version` 110) — see the open item in checklist section 7.5 |
| Support contact / website | **OWNER** |
| Search terms | todo, tasks, notes, groups, subitems, offline, local |

## Single purpose

Manage TODO items locally in a browser tab.

## Permissions and their justification

The extension requests exactly these permissions (`manifest.json`):

| Permission | Justification shown to the reviewer |
|---|---|
| `storage` | Saves your TODOs in the browser. |
| `unlimitedStorage` | Lets large TODO collections and backups be stored without a size limit. |

No host permissions, no remote code, no data collection. The extension does not use `tabs`, `activeTab`, `downloads`, content
scripts or `externally_connectable`. Exporting a backup uses a normal file download from the extension's own page; importing uses
a file picker.

## Data usage (store questionnaire)

- Collects personal data: **No**.
- Sells or transfers user data to third parties: **No**.
- Uses or transfers user data for purposes unrelated to the single purpose: **No**.
- Uses remote code: **No** — all JavaScript ships inside the package; the content security policy is `script-src 'self'; object-src 'self'`.

## Privacy statement

This is the text of the privacy page of the extension (`app/privacy.html`, strings `privacy*` in `messages.json`); the store field
gets the same sentences.

- No data leaves your device. The extension never sends anything to any server.
- Nothing is collected: no analytics, no tracking, no accounts.
- Your items, groups and settings are stored only in this browser, on this device.
- Unsaved text is kept locally for up to 30 days so that it can be recovered after a conflict or a failed save.
- The extension asks only for local storage (and unlimited local storage). It has no access to websites.
- It loads no code from the internet; everything it runs ships inside the extension.
- If you remove the extension, its data is deleted. Export a backup first if you want to keep a copy.

Privacy policy URL: **OWNER** (the page is also inside the extension: Settings → About → Privacy).

## Long description

My TODO List keeps your TODO items in a browser tab, on your own device, with nothing sent anywhere and no account.

- **Groups:** every item belongs to a group (the default is Inbox). The views All Items, Opened, New and Done show items across groups. Names and colors of groups and views can be changed.
- **Subitems and links:** build a hierarchy of subitems (up to 10 levels) and link related items to each other. Done flows down from a parent to its subitems, and deleting a parent asks what should happen to its subitems.
- **Table and tiles:** look at the same items as a sortable table, a nested tree or as colored tiles; the choice is remembered per group.
- **Fast search and filters:** search titles, comments and links; filter by state, priority, color, group, links and subitems.
- **Editor with autosave:** priority, state, color, comments and any number of links per item; autosave with a delay you can set, plus an explicit Save.
- **Undo:** every basic operation can be undone.
- **Drag and drop:** move items to groups, reorder them, and make links or subitems by dropping an item on another one — with a clear reason when a drop is not allowed.
- **Keyboard and screen readers:** every list, tree and dialog can be used with the keyboard; changes are announced.
- **Backup and restore:** export all data to a file and import it again (merge or replace); the data is backed up automatically before an import, and the import report lists every repair.
- **Light and dark theme:** follows the system or can be set in Settings.
- **Built-in help:** a user guide inside the extension (press F1) with a contents list, and five example lists (a first-steps list, a project with subitems, a weekly plan, reading and shopping lists and a release checklist) that you can add to your own data with one click and take back with Undo.
- **Private and offline:** works without a network connection; no data leaves the device.

## Screenshots

3 to 5 screenshots, 1280 × 800, made from the 1,000-item fixture with `node tools/store-screenshots.mjs` into
`tools/store-screenshots/` (development only, not shipped):

1. `01-table-light.png` — table view with groups in the sidebar and the editor open (light theme).
2. `02-tiles-dark.png` — tile view (dark theme).
3. `03-tree-relationships.png` — nested tree with the related-items panel (light theme).
4. `04-settings-light.png` — Settings dialog.
5. `05-table-dark.png` — table view (dark theme).

## Icons

`extension/assets/icons/icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png` (from `assets/icons/icon.svg`, feature 1.1).

## Before submitting

- [ ] **OWNER:** support contact and privacy policy URL filled in.
- [ ] `node tools/check-store-listing.mjs` reports no mismatch.
- [ ] **OWNER:** the screenshots in `tools/store-screenshots/` show the synthetic test fixture (lorem-ipsum comments, titles such as "Level 10 of the deepest chain", a `192.168.…` link). Look at each one and, if you prefer, make them again from a small hand-made data set (import one with Settings → Data) before submitting.
- [ ] Edge 110 check of checklist section 7.5 done, or the minimum version raised to the oldest Edge that was tested.
- [ ] The package comes from `tools/package.mjs` (feature 7.7), not from the working folder.
