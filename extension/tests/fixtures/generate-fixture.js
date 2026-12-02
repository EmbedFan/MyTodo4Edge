// Generates a realistic, deterministic data set of about 1,000 items (plan 21.1) in the shape of the stored data
// ({ schemaVersion, todos, groups, settings }), so performance and integrity can be checked from the start.
//
//   import { generateFixture, fixtureToStored, describeFixture } from "./generate-fixture.js";
//   const fixture = generateFixture({ seed: 1, items: 1000 });                  // same seed -> the same data, byte for byte
//   const adapter = new MemoryStorageAdapter(fixtureToStored(fixture));          // load it into a test adapter
//
// From the command line (Node): node extension/tests/fixtures/generate-fixture.js [--seed 1] [--items 1000] [--out file.json] [--stored]
//
// Contents: several groups; hierarchy up to depth 10 (parents and children in the same group); links between items,
// many across groups; long comments (up to 20,000 characters); many URLs per item (http, https, file, UNC); item colors
// null and hex; all states and priorities, with consistent Done cascades; one title of exactly 1,024 characters;
// Hungarian letters in titles. Every record passes validateTodo and the relationship rules.
import { defaultSettings } from "../../app/managers/settings-manager.js";
import { addLink, setState } from "../../app/core/relationship-rules.js";
import { normalizeUrlInput } from "../../app/utils/validation.js";

const BASE_TIME = Date.parse("2026-01-01T00:00:00.000Z");
const DAY = 86400000;

function mulberry32(seed) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const GROUP_NAMES = ["Inbox", "Development", "Personal", "Research", "Home", "Finance", "Reading list", "Árvíztűrő projektek", "Travel", "Health"];
const COLORS = ["#f8d7da", "#fde7c8", "#fff3b0", "#d4edda", "#cfeaf4", "#d6dcf5", "#e8d5f2", "#e2e2e2", "#FFF3CD", "#0f6cbd", "#b3261e", "#2e7d32"];
const VERBS = ["Write", "Review", "Fix", "Plan", "Read", "Call", "Order", "Prepare", "Update", "Check", "Clean", "Draft", "Test", "Book", "Send", "Sort", "Refactor", "Document"];
const NOUNS = ["report", "invoice", "storage manager", "tax form", "meeting notes", "backup", "birthday gift", "release checklist", "contract", "travel plan",
    "árvíztűrő tükörfúrógép", "kitchen", "garden", "budget", "email draft", "library card", "unit tests", "login page", "photo album", "workshop slides", "új lakás", "ünnepi vacsora"];
const WORDS = ["lorem", "ipsum", "dolor", "sit", "amet", "consectetur", "adipiscing", "elit", "sed", "do", "eiusmod", "tempor", "incididunt", "ut", "labore", "magna", "aliqua",
    "kérem", "köszönöm", "szépen", "tűrő", "fúró", "ősz", "öröm", "újra", "érdekes"];
const HOSTS = ["example.com", "docs.example.org", "intranet.local", "github.com", "news.ycombinator.com", "en.wikipedia.org", "localhost:8080", "192.168.0.10:3000"];

export function generateFixture({ seed = 1, items = 1000, groups: groupCount = 8 } = {}) {
    const rnd = mulberry32(seed);
    const int = (min, max) => min + Math.floor(rnd() * (max - min + 1));
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const hex = (n) => Array.from({ length: n }, () => int(0, 15).toString(16)).join("");
    const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${pick(["8", "9", "a", "b"])}${hex(3)}-${hex(12)}`;
    const iso = (ms) => new Date(ms).toISOString();

    // ---- groups
    const groups = {};
    const groupList = [];
    for (let i = 0; i < Math.min(groupCount, GROUP_NAMES.length); i++) {
        const stamp = iso(BASE_TIME + i * 1000);
        const group = { id: uuid(), name: GROUP_NAMES[i], color: i % 3 === 0 ? null : COLORS[i % COLORS.length], createdAt: stamp, modifiedAt: stamp, sortOrder: (i + 1) * 1024, isOverview: false };
        groups[group.id] = group;
        groupList.push(group);
    }

    // ---- items and hierarchy
    const todos = {};
    const order = [];                         // ids in creation order
    const depth = new Map();
    const byGroup = new Map(groupList.map((g) => [g.id, []]));
    const text = {
        title() {
            const base = `${pick(VERBS)} ${pick(NOUNS)}`;
            return rnd() < 0.15 ? `${base} ${pick(WORDS)} ${pick(WORDS)}` : base;
        },
        comment() {
            const roll = rnd();
            if (roll < 0.4) return "";
            const target = roll < 0.8 ? int(50, 600) : roll < 0.95 ? int(600, 5000) : int(8000, 20000);
            let out = "";
            while (out.length < target) out += `${pick(WORDS)}${rnd() < 0.12 ? ".\n" : rnd() < 0.2 ? ", " : " "}`;
            return out.slice(0, target);
        }
    };
    const url = () => {
        const roll = rnd();
        let input;
        if (roll < 0.08) input = `C:\\Users\\demo\\Documents\\notes ${int(1, 99)}.txt`;
        else if (roll < 0.12) input = `\\\\fileserver\\share\\project\\file${int(1, 99)}.docx`;
        else input = `${rnd() < 0.7 ? "https" : "http"}://${pick(HOSTS)}/${pick(WORDS)}/${int(1, 9999)}${rnd() < 0.3 ? `?q=${pick(WORDS)}` : ""}`;
        const result = normalizeUrlInput(input);
        return { id: uuid(), label: rnd() < 0.5 ? `${pick(WORDS)} ${pick(WORDS)}` : "", url: result.url };
    };

    function addItem({ groupId, parentId = null, title = null }) {
        const created = BASE_TIME + Math.floor(rnd() * 300 * DAY);
        const urlCount = (() => { const r = rnd(); return r < 0.6 ? 0 : r < 0.9 ? int(1, 5) : r < 0.98 ? int(6, 15) : int(16, 40); })();
        const todo = {
            id: uuid(), title: title ?? text.title(), createdAt: iso(created), modifiedAt: iso(created + Math.floor(rnd() * 20 * DAY)),
            doneAt: null, closedByParentId: null, stateBeforeClose: null, comments: text.comment(),
            priority: pick([0, 0, 1, 1, 2, 2, 2, 3, 3, 4]), color: rnd() < 0.5 ? null : pick(COLORS),
            urls: Array.from({ length: urlCount }, url), linkedItemIds: [], parentId, groupId,
            state: pick(["new", "new", "new", "opened", "opened", "done"]), sortOrder: 0
        };
        if (todo.state === "done") todo.doneAt = todo.modifiedAt;
        todos[todo.id] = todo;
        order.push(todo.id);
        depth.set(todo.id, parentId === null ? 1 : depth.get(parentId) + 1);
        byGroup.get(groupId).push(todo.id);
        return todo;
    }

    // one chain of exactly 10 levels, so the depth limit is part of every fixture
    let parentId = null;
    for (let level = 1; level <= 10 && order.length < items; level++) parentId = addItem({ groupId: groupList[0].id, parentId, title: `Level ${level} of the deepest chain` }).id;
    // one title of exactly 1,024 characters
    if (order.length < items) addItem({ groupId: groupList[1 % groupList.length].id, title: `${"Hosszú cím árvíztűrő ".repeat(60)}`.slice(0, 1024) });
    while (order.length < items) {
        const group = pick([...groupList, groupList[0], groupList[1 % groupList.length], groupList[2 % groupList.length]]);
        const candidates = byGroup.get(group.id).filter((id) => depth.get(id) < 10);
        const asRoot = candidates.length === 0 || rnd() < 0.35;
        addItem({ groupId: group.id, parentId: asRoot ? null : pick(candidates) });
    }

    // ---- sibling order (gap-based: 1024, 2048, ...; roots are ordered per group)
    const siblings = new Map();
    for (const id of order) {
        const key = `${todos[id].parentId ?? `root:${todos[id].groupId}`}`;
        if (!siblings.has(key)) siblings.set(key, []);
        siblings.get(key).push(id);
    }
    for (const list of siblings.values()) list.forEach((id, i) => { todos[id].sortOrder = (i + 1) * 1024 * int(1, 2) + i; });

    // ---- Done cascades: parents that are Done close their open descendants with consistent markers
    const hasChildren = new Set(order.map((id) => todos[id].parentId).filter(Boolean));
    for (const id of order) {
        if (hasChildren.has(id) && todos[id].state !== "done" && rnd() < 0.08) setState(todos, id, "done", iso(BASE_TIME + 320 * DAY + Math.floor(rnd() * 20 * DAY)));
    }

    // ---- links, many across groups
    const ids = [...order];
    for (let n = 0; n < Math.floor(items * 1.4); n++) {
        const a = pick(ids);
        let b = pick(ids);
        if (rnd() < 0.6) for (let tries = 0; tries < 5 && todos[b].groupId === todos[a].groupId; tries++) b = pick(ids);
        if (a !== b) addLink(todos, a, b);
    }

    const settings = { ...defaultSettings(), defaultGroupId: groupList[0].id };
    return { schemaVersion: 2, todos, groups, settings };
}

// The same data as it sits in storage (adds meta, an empty undo history and an empty uiState), for MemoryStorageAdapter.
export function fixtureToStored(fixture, { revision = 1 } = {}) {
    return structuredClone({
        schemaVersion: fixture.schemaVersion, todos: fixture.todos, groups: fixture.groups, settings: fixture.settings,
        meta: { lastExportedAt: null, recovery: [], revision, writerId: null, checkedRevision: revision }, undoHistory: [], uiState: {}
    });
}

// Numbers about a fixture, for tests and for the measuring tool.
export function describeFixture(fixture) {
    const todos = Object.values(fixture.todos);
    const depthOf = (todo) => { let d = 1; let cur = todo; while (cur.parentId !== null) { cur = fixture.todos[cur.parentId]; d++; } return d; };
    const count = (fn) => todos.filter(fn).length;
    const states = {};
    const priorities = {};
    for (const t of todos) { states[t.state] = (states[t.state] ?? 0) + 1; priorities[t.priority] = (priorities[t.priority] ?? 0) + 1; }
    return {
        items: todos.length, groups: Object.keys(fixture.groups).length, roots: count((t) => t.parentId === null),
        maxDepth: Math.max(...todos.map(depthOf)),
        links: todos.reduce((n, t) => n + t.linkedItemIds.length, 0) / 2,
        crossGroupLinks: todos.reduce((n, t) => n + t.linkedItemIds.filter((id) => fixture.todos[id].groupId !== t.groupId).length, 0) / 2,
        urls: todos.reduce((n, t) => n + t.urls.length, 0), maxUrls: Math.max(...todos.map((t) => t.urls.length)),
        longestComment: Math.max(...todos.map((t) => t.comments.length)), longestTitle: Math.max(...todos.map((t) => Array.from(t.title).length)),
        cascaded: count((t) => t.closedByParentId !== null), states, priorities,
        coloredItems: count((t) => t.color !== null), uncoloredItems: count((t) => t.color === null),
        bytes: new TextEncoder().encode(JSON.stringify({ todos: fixture.todos, groups: fixture.groups, settings: fixture.settings })).length
    };
}

// ---- command line
if (typeof process !== "undefined" && process.argv?.[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll("\\", "/")}`).href) {
    const args = process.argv.slice(2);
    const value = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
    const fixture = generateFixture({ seed: Number(value("seed", 1)), items: Number(value("items", 1000)) });
    const data = args.includes("--stored") ? fixtureToStored(fixture) : fixture;
    const out = value("out", null);
    const json = JSON.stringify(data);
    if (out) { (await import("node:fs")).writeFileSync(out, json); console.log(`wrote ${out}: ${json.length} bytes`, describeFixture(fixture)); }
    else console.log(json);
}
