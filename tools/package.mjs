// Development-only (not shipped): builds the release zip from extension/ without its tests/ folder (feature 7.7, AC-59, AC-29).
// Planning documents (AIPrompt/), tools/ and everything else outside extension/ stay out of the package.
// Checks first (any failure stops the build): the manifest (semantic version, only the permissions of tools/store-listing.md,
// no host permissions or remote origins), the files (only our own types, no third-party / minified / dependency files,
// no network API or remote resource in the code), privacy.html, the default locale and the icons are present, and
// tools/store-listing.md matches the manifest (tools/check-store-listing.mjs). Then the zip is written and read back:
// the entries are listed and checked again (no tests/, manifest.json at the root, the privacy page inside).
// The zip is reproducible: sorted entries, fixed timestamps, the same bytes for the same sources.
// Usage: node tools/package.mjs [outDir=dist]      Writes <outDir>/my-todo-list-<version>.zip and prints its SHA-256.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const extDir = process.env.EXT_DIR ? resolve(process.env.EXT_DIR) : join(root, "extension");
const outDir = resolve(process.argv[2] ?? join(root, "dist"));
const problems = [];
const fail = (text) => problems.push(text);

// ---- the files of the package: everything under extension/ except tests/ (any depth directly under the root)
const files = [];
(function walk(dir, rel) {
    for (const name of readdirSync(dir).sort()) {
        const path = join(dir, name);
        const entry = rel ? `${rel}/${name}` : name;
        if (statSync(path).isDirectory()) { if (!(rel === "" && name === "tests")) walk(path, entry); }
        else files.push({ path, entry });
    }
})(extDir, "");
files.sort((a, b) => (a.entry < b.entry ? -1 : 1));

// ---- checks
const manifest = JSON.parse(readFileSync(join(extDir, "manifest.json"), "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(manifest.version ?? "")) fail(`manifest version "${manifest.version}" is not a semantic version (x.y.z)`);
if (manifest.manifest_version !== 3) fail("manifest_version is not 3");
for (const key of ["host_permissions", "optional_host_permissions", "externally_connectable", "content_scripts", "web_accessible_resources"]) if (manifest[key]) fail(`manifest has ${key}`);
if ((manifest.permissions ?? []).some((p) => !["storage", "unlimitedStorage"].includes(p))) fail(`manifest permissions: ${(manifest.permissions ?? []).join(", ")}`);
if (/https?:/.test(JSON.stringify(manifest.content_security_policy ?? {}))) fail("the content security policy names a remote origin");
const have = new Set(files.map((f) => f.entry));
for (const required of ["manifest.json", "app/index.html", "app/privacy.html", "app/privacy.js", "app/help.html", "app/help.js", "app/styles/help.css", "_locales/en/messages.json", "background/service-worker.js", ...Object.values(manifest.icons ?? {})]) if (!have.has(required)) fail(`required file missing: ${required}`);
if (!files.some((f) => f.entry.startsWith("tests/")) === false) fail("tests/ is in the package list");
const allowed = /\.(js|html|css|json|png|svg)$/;
const suspicious = /(^|\/)(node_modules|package(-lock)?\.json|\.git[a-z]*)(\/|$)|\.min\.(js|css)$|\.map$|(^|\/)(jquery|lodash|react|vue|angular|bootstrap|moment)[.-]/i;
const apiPattern = /\b(fetch\s*\(|XMLHttpRequest|new WebSocket|sendBeacon|importScripts\s*\(|new EventSource)/;
const remotePattern = /(?:src|href)\s*=\s*["']https?:|url\(\s*["']?https?:|@import\s+["']?https?:|import\s[^;]*from\s+["']https?:/;
for (const f of files) {
    if (!allowed.test(f.entry)) fail(`file type not allowed: ${f.entry}`);
    if (suspicious.test(f.entry)) fail(`looks like third-party or build output: ${f.entry}`);
    if (/\.(js|html|css)$/.test(f.entry)) {
        const lines = readFileSync(f.path, "utf8").split(/\r?\n/);
        lines.forEach((line, i) => {
            if (f.entry.endsWith(".js") && apiPattern.test(line.replace(/^\s*\/\/.*$/, ""))) fail(`${f.entry}:${i + 1} network API`);
            if (remotePattern.test(line)) fail(`${f.entry}:${i + 1} remote resource`);
        });
        if (f.entry.endsWith(".js") && lines.some((l) => l.length > 2000)) fail(`${f.entry} has a very long line (minified code?)`);
    }
}
const listing = spawnSync(process.execPath, [join(root, "tools", "check-store-listing.mjs")], { encoding: "utf8" });
if (listing.status !== 0) fail(`tools/check-store-listing.mjs reports problems:\n${listing.stdout.trim().split("\n").filter((l) => l.startsWith("MISMATCH")).join("\n")}`);
if (problems.length) { console.log("PACKAGE NOT BUILT"); for (const p of problems) console.log("  -", p); process.exit(1); }

// ---- the zip (store / deflate, UTF-8 names, fixed time 2026-01-01 00:00, Unix-style attributes for files)
const DOS_TIME = 0;                                   // 00:00:00
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;  // 2026-01-01
const parts = [];
const central = [];
let offset = 0;
for (const f of files) {
    const data = readFileSync(f.path);
    const name = Buffer.from(f.entry, "utf8");
    const packed = deflateRawSync(data, { level: 9 });
    const useDeflate = packed.length < data.length;
    const body = useDeflate ? packed : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, name, body);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8); dir.writeUInt16LE(method, 10);
    dir.writeUInt16LE(DOS_TIME, 12); dir.writeUInt16LE(DOS_DATE, 14); dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(body.length, 20); dir.writeUInt32LE(data.length, 24); dir.writeUInt16LE(name.length, 28);
    dir.writeUInt16LE(0, 30); dir.writeUInt16LE(0, 32); dir.writeUInt16LE(0, 34); dir.writeUInt16LE(0, 36); dir.writeUInt32LE(0, 38); dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += local.length + name.length + body.length;
}
const centralSize = central.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...parts, ...central, end]);
mkdirSync(outDir, { recursive: true });
const zipPath = join(outDir, `my-todo-list-${manifest.version}.zip`);
writeFileSync(zipPath, zip);

// ---- read the zip back from the bytes on disk and check what is inside
const back = readFileSync(zipPath);
const eocd = back.length - 22;
if (back.readUInt32LE(eocd) !== 0x06054b50) fail("the zip has no end record");
const count = back.readUInt16LE(eocd + 10);
let pos = back.readUInt32LE(eocd + 16);
const entries = [];
for (let i = 0; i < count; i++) {
    if (back.readUInt32LE(pos) !== 0x02014b50) { fail("broken central directory"); break; }
    const method = back.readUInt16LE(pos + 10), crc = back.readUInt32LE(pos + 16), csize = back.readUInt32LE(pos + 20), size = back.readUInt32LE(pos + 24);
    const nlen = back.readUInt16LE(pos + 28), elen = back.readUInt16LE(pos + 30), clen = back.readUInt16LE(pos + 32), lpos = back.readUInt32LE(pos + 42);
    const name = back.toString("utf8", pos + 46, pos + 46 + nlen);
    const dataStart = lpos + 30 + back.readUInt16LE(lpos + 26) + back.readUInt16LE(lpos + 28);
    const raw = back.subarray(dataStart, dataStart + csize);
    const data = method === 8 ? inflateRawSync(raw) : raw;
    if (data.length !== size || crc32(data) !== crc) fail(`entry ${name} does not read back correctly`);
    entries.push({ name, size, data });
    pos += 46 + nlen + elen + clen;
}
const names = entries.map((e) => e.name);
if (names.some((n) => n === "tests" || n.startsWith("tests/"))) fail("the zip contains tests/");
if (names.some((n) => /^(AIPrompt|tools|\.git|\.claude)\//.test(n) || /^(CLAUDE\.md|LICENSE|\.mcp\.json)$/.test(n))) fail("the zip contains files from outside extension/");
if (names.includes("manifest.json") === false) fail("manifest.json is not at the root of the zip");
if (!names.includes("app/privacy.html")) fail("the privacy page is not in the zip");
if (names.length !== files.length) fail(`the zip has ${names.length} entries, expected ${files.length}`);
const zipManifest = JSON.parse(entries.find((e) => e.name === "manifest.json")?.data.toString("utf8") ?? "{}");
if (zipManifest.version !== manifest.version) fail("the manifest inside the zip differs");
if (problems.length) { console.log("PACKAGE CHECK FAILED"); for (const p of problems) console.log("  -", p); process.exit(1); }

const sha = createHash("sha256").update(back).digest("hex");
const total = entries.reduce((n, e) => n + e.size, 0);
console.log(`built ${zipPath}`);
console.log(`  version ${manifest.version}; ${entries.length} files, ${total} bytes unpacked, ${back.length} bytes zipped`);
console.log(`  permissions: ${(manifest.permissions ?? []).join(", ")}; no tests/, privacy page present, manifest at the root`);
console.log(`  sha256 ${sha}`);
