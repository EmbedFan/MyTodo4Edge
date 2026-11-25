// Development-only: AC-75. Checks tools/store-listing.md against extension/manifest.json and the privacy strings of
// extension/_locales/en/messages.json: the permissions table lists exactly the manifest permissions (with the justification
// texts of the plan), name / version / short description match, the privacy statement has every privacy sentence of the
// extension, and no permission is claimed that the manifest does not have.
// Usage: node tools/check-store-listing.mjs      Exit code 1 on any mismatch.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const listingPath = join(root, "tools", "store-listing.md");
const problems = [];
if (!existsSync(listingPath)) { console.log("FAIL  tools/store-listing.md does not exist"); process.exit(1); }
const listing = readFileSync(listingPath, "utf8");
const manifest = JSON.parse(readFileSync(join(root, "extension", "manifest.json"), "utf8"));
const messages = JSON.parse(readFileSync(join(root, "extension", "_locales", "en", "messages.json"), "utf8"));
const msg = (key) => messages[key]?.message ?? `[missing ${key}]`;
const resolveMsg = (text) => text.replace(/^__MSG_(\w+)__$/, (_, key) => msg(key));

// permissions table: rows "| `name` | justification |" under "## Permissions and their justification"
const section = (title) => (listing.split(/^## /m).find((s) => s.startsWith(title)) ?? "");
const permSection = section("Permissions and their justification");
const listed = [...permSection.matchAll(/^\| `([a-zA-Z]+)` \| ([^|]+) \|$/gm)].map((m) => ({ name: m[1], text: m[2].trim() }));
const manifestPermissions = manifest.permissions ?? [];
const expectedText = { storage: "Saves your TODOs in the browser.", unlimitedStorage: "Lets large TODO collections and backups be stored without a size limit." };
for (const p of manifestPermissions) {
    const row = listed.find((l) => l.name === p);
    if (!row) problems.push(`permission "${p}" is in the manifest but not in the listing`);
    else if (expectedText[p] && row.text !== expectedText[p]) problems.push(`justification of "${p}" differs from the agreed text`);
    else if (!expectedText[p]) problems.push(`permission "${p}" has no agreed justification text`);
}
for (const l of listed) if (!manifestPermissions.includes(l.name)) problems.push(`the listing claims permission "${l.name}" that the manifest does not have`);
for (const key of ["host_permissions", "optional_permissions", "optional_host_permissions", "content_scripts", "externally_connectable"]) if (manifest[key]) problems.push(`manifest has ${key}, but the listing says there are none`);
if (!/No host permissions, no remote code, no data collection/.test(permSection)) problems.push('the sentence "No host permissions, no remote code, no data collection" is missing');
if (!/Manage TODO items locally in a browser tab/.test(section("Single purpose"))) problems.push("the single purpose sentence is missing");

// basics
const basics = section("Basics");
const field = (name) => basics.match(new RegExp(`^\\| ${name}[^|]*\\| ([^|]+) \\|$`, "m"))?.[1].trim();
if (field("Name") !== resolveMsg(manifest.name)) problems.push(`name "${field("Name")}" differs from the manifest "${resolveMsg(manifest.name)}"`);
if (field("Version") !== manifest.version) problems.push(`version "${field("Version")}" differs from the manifest "${manifest.version}"`);
if (field("Short description") !== resolveMsg(manifest.description)) problems.push(`short description differs from the manifest: "${field("Short description")}"`);
if (!new RegExp(`Edge ${manifest.minimum_chrome_version}\\b`).test(basics)) problems.push(`minimum browser: the listing does not say Edge ${manifest.minimum_chrome_version}`);
if (resolveMsg(manifest.description).length > 132) problems.push("the short description is longer than 132 characters");

// privacy: every statement of the privacy page is in the listing
const privacy = section("Privacy statement");
for (const key of Object.keys(messages).filter((k) => /^privacy/.test(k) && !["privacyTitle", "privacyIntro", "privacyBack"].includes(k))) {
    if (!privacy.includes(msg(key))) problems.push(`privacy sentence "${key}" is not in the listing: ${msg(key)}`);
}
for (const claim of ["No data leaves your device", "30 days"]) if (!privacy.includes(claim)) problems.push(`privacy statement lacks "${claim}"`);

// screenshots: 3-5 named, and (when made) present
const shots = [...section("Screenshots").matchAll(/`(\d\d-[a-z-]+\.png)`/g)].map((m) => m[1]);
if (shots.length < 3 || shots.length > 5) problems.push(`the listing names ${shots.length} screenshots (3 to 5 are needed)`);
const shotsDir = join(root, "tools", "store-screenshots");
const missingShots = shots.filter((s) => !existsSync(join(shotsDir, s)));
if (missingShots.length) problems.push(`screenshots not made yet: ${missingShots.join(", ")} (run node tools/store-screenshots.mjs)`);
// icons
for (const size of Object.keys(manifest.icons ?? {})) if (!existsSync(join(root, "extension", manifest.icons[size]))) problems.push(`icon ${size} is missing: ${manifest.icons[size]}`);

console.log(`permissions in the manifest: ${manifestPermissions.join(", ")}; listed: ${listed.map((l) => l.name).join(", ")}; screenshots named: ${shots.length}`);
for (const p of problems) console.log("MISMATCH", p);
console.log(problems.length === 0 ? "RESULT: the listing matches the manifest and the privacy page" : `RESULT: ${problems.length} problem(s)`);
process.exit(problems.length === 0 ? 0 : 1);
