// Shared script of the test pages. The page lists its suites in data-suites (comma separated,
// relative to tests/suites/). Real storage is blocked before any suite loads.
import { blockRealStorage, renderReport, runAll } from "./lib/harness.js";

const script = document.querySelector("script[data-suites]");
const blocked = blockRealStorage();

for (const name of script.dataset.suites.split(",").map((s) => s.trim()).filter(Boolean)) {
    await import(`./suites/${name}`);
}

const results = await runAll();
if (!blocked) results.unshift({ name: "Page: real chrome.storage.local could not be blocked", status: "fail", error: "blockRealStorage() failed", message: "blockRealStorage() failed", ms: 0 });
renderReport(results);
