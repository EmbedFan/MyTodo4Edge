# tools/ — development scripts (not shipped)

Everything here is development-only. Nothing in this folder is part of the extension package. Scripts that start Edge use a
throw-away profile (never your own) and the Edge at `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`
(set `MSEDGE` to use another one). They need Node 22 or newer.

## Load the extension for development and testing

`edge://extensions` → Developer mode → **Load unpacked** → select the `extension/` folder (not the repository root).

## Release package (feature 7.7)

```
node tools/package.mjs            # checks, then writes dist/my-todo-list-<version>.zip and prints its SHA-256
node tools/package.mjs <outDir>   # another output folder
```

The zip is built from `extension/` without `tests/`; `AIPrompt/`, `tools/` and everything else stay out. The build stops when the
manifest (version, permissions, remote origins), the files (only our own file types, no third-party or minified files, no network
API or remote resource), the privacy page, the locale or the icons are wrong, or when `tools/store-listing.md` does not match the
manifest. The zip is reproducible (same sources give the same bytes) and is read back and checked after it is written.
`dist/` is ignored by git. To try the package: unzip it into an empty folder and load that folder unpacked.

## Checks

| Command | What it checks |
|---|---|
| `node extension/tests/run-node.mjs` | the unit suites that need no browser |
| `node tools/run-tests.mjs [page ...]` | all test pages (or the named ones) in headless Edge with the extension loaded |
| `node tools/build-docs.mjs [--check]` | writes `docs/USERGUIDE.html` and the help page `extension/app/help.html` from `docs/USERGUIDE.md`; `--check` only verifies that they are up to date (FEAT-0001) |
| `node tools/help-check.mjs [screenshotDir]` | real Edge: the Help button and F1, adding an example, live sync, Undo (FEAT-0001) |
| `node tools/ac-coverage.mjs` | AC-73: every AC-01..AC-94 has a test tag, a suite that names it, and (manual ones) a checklist section |
| `node tools/check-store-listing.mjs` | AC-75: `store-listing.md` matches the manifest, the privacy page and the screenshots |
| `node tools/offline-check.mjs` | AC-30 / AC-29: no network API or remote origin; the app works with the network disabled |
| `node tools/a11y-check.mjs` | AC-34 / 53 / 56: contrast, names, ids, ARIA references, Tab order and dialog focus in both themes; `A11Y_PAGE=app/help.html` audits the help page |
| `node tools/measure-ui.mjs` | AC-41: open, select, change group, search and drag times on the 1,000-item fixture |
| `node tools/measure-fixture.mjs` | cost of the safe write path on the 1,000-item fixture |
| `node tools/compat-check.mjs [msedge.exe]` | the six compatibility checks of plan 2.2 (run it on each Edge version) |
| `persistence-check`, `conflict-check`, `editor-check`, `first-start-check`, `safe-mode-check`, `error-check` (`.mjs`) | real-Edge checks of the core flows |

`EXT_DIR=<folder>` makes `first-start-check.mjs` and `package.mjs` use another extension folder (for example the unzipped package).

## Other

- `node tools/store-screenshots.mjs` — the store screenshots (1280 × 800) into `tools/store-screenshots/`.
- `tools/store-listing.md` — the text for the Edge Add-ons submission.
- `tools/make-icons.ps1` — renders the icon PNGs from the same drawing as `assets/icons/icon.svg`.
- `tools/*-result.json` — the last results of the measuring and checking scripts.
- Manual checks: `extension/tests/manual-checklist.md`.
