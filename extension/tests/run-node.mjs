// Runs every suite in Node (no browser needed): node extension/tests/run-node.mjs
// Tests that need a DOM or the real extension are skipped here and run on the test pages in Edge
// (node tools/run-tests.mjs runs those headless).
import { runAll } from "./lib/harness.js";

for (const name of ["theme", "utils", "models", "relationship", "storage-adapter", "storage-manager", "settings-manager", "startup", "safe-mode", "undo-manager", "toast", "a11y", "fixture", "error-handler", "hint-strip"]) await import(`./suites/${name}.test.js`);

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
