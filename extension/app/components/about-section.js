// The "About" and "Keyboard shortcuts" sections of the Settings dialog (feature 3.12): version, privacy statement, counts, the
// approximate size of the data, "Copy diagnostics" (no titles, comments or URLs) and the shortcuts cheat sheet.
import { approximateBytes, buildDiagnostics, collectCompat, edgeVersion, formatBytes } from "../core/diagnostics.js";
import { SHORTCUT_GROUPS } from "../core/shortcuts.js";
import { h } from "../utils/dom-utils.js";
import { t } from "../utils/i18n.js";

// storage: StorageManager; errors: the error handler (getErrors); version(): the extension version; clipboard / env: tests replace them.
export function createAboutSections({ storage, errors, version = () => globalThis.chrome?.runtime?.getManifest?.().version ?? "unknown", clipboard = globalThis.navigator?.clipboard, env = globalThis }) {
    const collect = () => ({
        version: version(), edge: edgeVersion(env.navigator?.userAgent), todos: Object.keys(storage.getAllTodos()).length, groups: Object.keys(storage.getGroups()).length,
        bytes: approximateBytes({ schemaVersion: storage.getSchemaVersion(), todos: storage.getAllTodos(), groups: storage.getGroups(), settings: storage.getSettings(), meta: storage.getMeta(), backup: storage.getBackup(), undoHistory: storage.getUndoHistory() }),
        compat: collectCompat(env), errors: errors?.getErrors?.() ?? [], lastExportedAt: storage.getMeta().lastExportedAt ?? null
    });

    const about = {
        id: "about",
        title: t("settingsSectionAbout"),
        build({ announce }) {
            const info = collect();
            const copy = h("button", { type: "button", class: "settings-copy-diagnostics", onclick: async () => {
                try { await clipboard.writeText(buildDiagnostics(collect())); announce(t("diagnosticsCopied")); } catch { announce(t("diagnosticsCopyFailed"), { assertive: true }); }
            } }, t("diagnosticsCopy"));
            return [
                h("dl", { class: "settings-about" },
                    h("dt", {}, t("aboutVersion")), h("dd", { class: "about-version" }, info.version),
                    h("dt", {}, t("aboutItems")), h("dd", { class: "about-items" }, String(info.todos)),
                    h("dt", {}, t("aboutGroups")), h("dd", { class: "about-groups" }, String(info.groups)),
                    h("dt", {}, t("aboutSize")), h("dd", { class: "about-size" }, formatBytes(info.bytes))),
                h("p", {}, h("a", { class: "about-privacy", href: "privacy.html", target: "_blank", rel: "noopener noreferrer" }, t("aboutPrivacyLink")),
                    " · ", h("a", { class: "about-help", href: "help.html", target: "_blank", rel: "noopener noreferrer" }, t("aboutHelpLink"))),
                h("p", { class: "settings-hint" }, t("diagnosticsHint")),
                copy
            ];
        }
    };

    const shortcuts = {
        id: "shortcuts",
        title: t("settingsSectionShortcuts"),
        build() {
            return SHORTCUT_GROUPS.map((group) => h("div", { class: "shortcut-group" },
                h("h4", {}, t(group.title)),
                h("dl", { class: "shortcut-list" }, group.rows.flatMap((row) => [
                    h("dt", {}, row.keys.map((key, i) => [i > 0 ? " " : null, h("kbd", {}, key)])),
                    h("dd", {}, t(row.action))
                ]))));
        }
    };
    return [about, shortcuts];
}
