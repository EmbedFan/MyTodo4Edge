// Diagnostics for problem reports (feature 3.12): version, browser, counts, approximate data size, the results of the platform
// checks of plan 2.2 (run live in this page) and the last errors. The text NEVER contains item titles, comments, URLs or group
// names: only numbers and technical names. Pure functions; the page passes in what it knows.

// The compatibility checks of plan 2.2 that can run inside the extension page. env: globalThis-like object (tests pass fakes).
export function collectCompat(env = globalThis) {
    const safe = (fn) => { try { return Boolean(fn()); } catch { return false; } };
    return [
        ["manifestV3", safe(() => env.chrome?.runtime?.getManifest?.().manifest_version === 3)],
        ["webLocks", safe(() => typeof env.navigator?.locks?.request === "function")],
        ["pluralRules", safe(() => new env.Intl.PluralRules("en").select(1) === "one")],
        ["randomUUID", safe(() => typeof env.crypto?.randomUUID === "function")],
        ["focusVisible", safe(() => env.CSS?.supports?.("selector(:focus-visible)"))],
        ["colorScheme", safe(() => typeof env.matchMedia === "function" && env.matchMedia("(prefers-color-scheme: dark)").media !== "not all")],
        ["storageLocal", safe(() => typeof env.chrome?.storage?.local?.get === "function")]
    ].map(([id, ok]) => ({ id, ok }));
}

// The Edge version out of the user agent ("Edg/158.0.4370.33"), or "unknown".
export function edgeVersion(userAgent = globalThis.navigator?.userAgent ?? "") {
    return /Edg\/[\d.]+/.exec(userAgent)?.[0] ?? "unknown";
}

// Approximate size of the stored data in bytes (what would be written as JSON), and a readable form of it.
export function approximateBytes(value) {
    try { return new Blob([JSON.stringify(value)]).size; } catch { return 0; }
}
export function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// info: { version, edge, todos, groups, bytes, compat: [{ id, ok }], errors: [{ at, kind, name, message, count, where }] , lastExportedAt }.
// Returns plain text. Error entries come from the error handler, which already removes quoted text and URLs from messages.
export function buildDiagnostics(info) {
    const lines = [
        "My TODO List diagnostics",
        `Version: ${info.version}`,
        `Browser: ${info.edge}`,
        `Items: ${info.todos}`,
        `Groups: ${info.groups}`,
        `Stored data: ${formatBytes(info.bytes)}`,
        `Last export: ${info.lastExportedAt ?? "never"}`,
        "Platform checks:",
        ...info.compat.map((c) => `  ${c.id}: ${c.ok ? "ok" : "MISSING"}`),
        `Errors (last ${info.errors.length}):`
    ];
    info.errors.forEach((e, i) => {
        lines.push(`${i + 1}. ${e.at} ${e.kind} ${e.name}: ${e.message}${e.count > 1 ? ` (x${e.count})` : ""}`);
        for (const frame of e.where ?? []) lines.push(`     at ${frame}`);
    });
    return lines.join("\n");
}
