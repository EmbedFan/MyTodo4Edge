// Schema migration (plan 14.4, "Startup and migration"). Every increase of the schema version ships a
// migration function here and a test that loads an old-version fixture (tests/suites/startup.test.js shows how).
//
// A migration is a pure function from the stored data of version N to the stored data of version N+1:
//   MIGRATIONS[N] = (stored) => stored          stored = { schemaVersion, todos, groups, settings, ... }
// StorageManager.rawTransaction runs the whole chain under the cross-tab lock and writes the result in one set.

export const CURRENT_SCHEMA_VERSION = 2;

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Only well-formed groups are touched: damaged data stays as it is, for the structure check to find.
const addIsOverview = (groups) => (!isPlainObject(groups) ? groups
    : Object.fromEntries(Object.entries(groups).map(([id, group]) => [id, isPlainObject(group) ? { ...group, isOverview: group.isOverview === true } : group])));

// { [fromVersion]: (stored) => stored }.
export const MIGRATIONS = Object.freeze({
    // 1 -> 2: groups get isOverview (overview groups).
    1: (stored) => ({ ...stored, groups: addIsOverview(stored.groups) })
});

export class MigrationError extends Error {
    // code: "newer" (data written by a newer version), "missing" (data without a version), "failed" (a migration threw)
    constructor(code, message, { cause } = {}) {
        super(message, { cause });
        this.name = "MigrationError";
        this.code = code;
    }
}

// What has to happen for data of this version: { needed, from, to, steps }.
// Throws MigrationError for data that cannot be migrated.
export function planMigration(version, { current = CURRENT_SCHEMA_VERSION, migrations = MIGRATIONS } = {}) {
    if (!Number.isInteger(version) || version < 1) throw new MigrationError("missing", `Unusable schema version: ${String(version)}`);
    if (version > current) throw new MigrationError("newer", `The data was written by a newer version (schema ${version}, this version knows ${current})`);
    const steps = [];
    for (let v = version; v < current; v++) {
        if (typeof migrations[v] !== "function") throw new MigrationError("failed", `No migration from schema ${v} to ${v + 1}`);
        steps.push(v);
    }
    return { needed: steps.length > 0, from: version, to: current, steps };
}

// Runs the chain on a copy of the stored data. Returns { stored, from, to, migrated }.
export function migrateStored(stored, options = {}) {
    const { current = CURRENT_SCHEMA_VERSION, migrations = MIGRATIONS } = options;
    const plan = planMigration(stored.schemaVersion, options);
    let data = structuredClone(stored);
    for (const from of plan.steps) {
        try {
            data = migrations[from](data);
        } catch (cause) {
            throw new MigrationError("failed", `Migration from schema ${from} failed`, { cause });
        }
        if (data === null || typeof data !== "object") throw new MigrationError("failed", `Migration from schema ${from} returned no data`);
        data.schemaVersion = from + 1;
    }
    return { stored: data, from: plan.from, to: current, migrated: plan.needed };
}
