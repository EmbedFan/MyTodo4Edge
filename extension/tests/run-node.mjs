// Runs every suite in Node (no browser needed): node extension/tests/run-node.mjs
// Tests that need a DOM or the real extension are skipped here and run on the test pages in Edge
// (node tools/run-tests.mjs runs those headless).
import { runAll } from "./lib/harness.js";

for (const name of ["theme", "utils", "models", "relationship", "storage-adapter", "storage-manager", "settings-manager", "startup", "safe-mode", "undo-manager", "toast", "a11y", "fixture", "error-handler", "hint-strip", "todo-manager", "item-list", "url-list", "color-picker", "editor", "delete", "delete-parent", "done-cascade", "duplicate", "conflict", "recovery", "tab-title", "phase2-undo", "group-manager", "sidebar", "move", "view-colors", "settings-dialog", "theme-override", "export", "import", "import-flow", "restore", "import-result", "export-reminder", "about", "phase3-undo", "table", "tiles", "search", "preview", "action-menu", "view-prefs", "empty-states", "keyboard", "navigation", "relationship-manager", "item-picker", "editor-relations", "related-items", "revalidation", "phase5-undo", "drop-rules", "drag-drop", "drop-group", "drop-menu", "drop-editor", "drop-reorder", "drop-group-order", "drop-reasons", "help", "overview"]) await import(`./suites/${name}.test.js`);

const results = await runAll();
let failed = 0;
for (const r of results) {
    const mark = r.status === "pass" ? "PASS" : r.status === "skip" ? "SKIP" : "FAIL";
    console.log(`${mark}  ${r.name}${r.status === "skip" ? ` (${r.reason})` : ""}`);
    if (r.status === "fail") { failed++; console.log(`      ${r.error.split("\n").slice(0, 6).join("\n      ")}`); }
}
const skipped = results.filter((r) => r.status === "skip").length;
console.log(`\n${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped`);
process.exit(failed === 0 ? 0 : 1);
